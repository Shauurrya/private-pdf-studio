import { PDFDocument, type PDFImage, type PDFPage, degrees } from 'pdf-lib';
import type { FormValues, PageId, PdfMetadata, SourceId, WorkingPage } from '@/types/document';
import type { AssetId, EditorObject, WatermarkSettings } from '@/types/objects';
import type { ExportOptions, ExportProgress } from '@/types/editor';
import type { Rotation, Size } from '@/types/geometry';
import type { PdfPageGeometry } from '@/lib/coordinates';
import { type CancellationToken, yieldToMain } from '@/lib/utils/async';
import { PdfStudioError, asStudioError } from '@/lib/utils/errors';
import { withPdfExtension } from '@/lib/utils/files';
import { type AssetResolver, type DrawContext, createImageCache, drawObject } from './draw';
import { applyFormValues, flattenForm } from './forms';
import { getSourceBytes, requireSource } from './loader';
import { applyMetadata } from './metadata';
import { type PageRedactionPlan, buildExpectations, paintRedactions, planRedactions, verifyRedaction, type VerificationReport } from './redaction';
import { rasterizePage } from './renderer';
import { applyWatermark, watermarkAppliesTo } from './watermark';

/**
 * The export pipeline.
 *
 *   Validate -> load sources -> assemble pages -> rasterise where required
 *   -> draw watermark -> draw objects -> apply forms -> apply metadata
 *   -> serialise -> verify redactions -> Blob
 *
 * Two structural decisions are worth knowing about.
 *
 * 1. IN-PLACE VS ASSEMBLE.
 *    When the document came from a single file, the source PDF is edited in
 *    place and saved. When several files are involved (a merge), pages are
 *    copied into a fresh document.
 *
 *    This matters because pdf-lib's `copyPages` moves a page's content and its
 *    widget annotations but NOT the catalog's /AcroForm dictionary. Copying a
 *    form document therefore yields fields that render but are no longer
 *    fillable, and outlines and named destinations are lost too. Editing in
 *    place keeps all of it. The assemble path is used only when there is no
 *    alternative, and it then force-flattens any form so the values the user
 *    typed are at least painted onto the page rather than silently dropped -
 *    reported back as a warning rather than done quietly.
 *
 * 2. THE ORIGINAL IS NEVER MUTATED.
 *    `getSourceBytes` returns a fresh copy out of the pdf.js worker on every
 *    call, so the document the user has open is untouched by an export. Failing
 *    halfway through leaves them exactly where they were.
 */

export interface ExportRequest {
  readonly pages: readonly WorkingPage[];
  readonly objects: readonly EditorObject[];
  readonly metadata: PdfMetadata | null;
  readonly watermark: WatermarkSettings | null;
  readonly formValues: FormValues | null;
  readonly options: ExportOptions;
  readonly resolveAsset: AssetResolver;
  readonly token?: CancellationToken;
  readonly onProgress?: (progress: ExportProgress) => void;
}

export interface ExportResult {
  readonly blob: Blob;
  readonly fileName: string;
  readonly byteLength: number;
  readonly pageCount: number;
  /** Non-fatal things the user should know about the file they just made. */
  readonly warnings: readonly string[];
  readonly verification: VerificationReport | null;
  readonly durationMs: number;
}

interface PreparedPage {
  readonly page: PDFPage;
  readonly geom: PdfPageGeometry;
  /** Page size in PAGE space (points, post-/Rotate, pre-user-rotation). */
  readonly baseSize: Size;
  readonly working: WorkingPage;
}

export async function exportPdf(request: ExportRequest): Promise<ExportResult> {
  const started = Date.now();
  const { options, token, onProgress } = request;
  const warnings: string[] = [];

  const report = (stage: ExportProgress['stage'], progress: number, message: string, extra?: { currentPage?: number; totalPages?: number }) => {
    onProgress?.({ stage, progress, message, ...extra });
  };

  // ---- 1. Validate -------------------------------------------------------
  report('validating', 0.01, 'Checking document');

  const selected =
    options.pageIndices.length > 0
      ? options.pageIndices
          .filter((i) => i >= 0 && i < request.pages.length)
          .map((i) => request.pages[i] as WorkingPage)
      : [...request.pages];

  if (selected.length === 0) {
    throw new PdfStudioError('NO_PAGES', { detail: 'The export selection is empty' });
  }

  const selectedIds = new Set(selected.map((p) => p.id));
  const objects = request.objects.filter((o) => selectedIds.has(o.pageId));
  const plans = options.applyRedactions
    ? planRedactions(selected.map((p) => p.id), objects)
    : new Map<PageId, PageRedactionPlan>();

  const sourceIds = new Set<SourceId>();
  for (const page of selected) if (page.sourceId) sourceIds.add(page.sourceId);

  // ---- 2. Load sources ---------------------------------------------------
  report('loading-sources', 0.05, 'Loading source documents');

  const sourceDocs = new Map<SourceId, PDFDocument | null>();
  const encryptedSources = new Set<SourceId>();

  for (const sourceId of sourceIds) {
    token?.throwIfCancelled();
    const bytes = await getSourceBytes(sourceId);
    try {
      sourceDocs.set(
        sourceId,
        await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false }),
      );
    } catch (err) {
      // pdf-lib cannot decrypt. pdf.js already has the document open and
      // decrypted, so those pages are exported by rasterising them instead of
      // by copying their content streams. Lossy, but it works, and the user is
      // told exactly what happened.
      const name = requireSource(sourceId).meta.name;
      if (isEncryptionError(err)) {
        encryptedSources.add(sourceId);
        sourceDocs.set(sourceId, null);
        warnings.push(
          `"${name}" is password protected. Its pages were exported as images, because encrypted content cannot be re-written in the browser. Text in those pages is no longer selectable.`,
        );
      } else {
        throw asStudioError(err, 'CORRUPT_PDF');
      }
    }
  }

  // ---- 2b. Forms, written into the source before any page is copied ------
  //
  // Ordering is critical here. `copyPages` carries a page's *content*, so form
  // values must already be in the source document by the time a page is copied
  // out of it. Doing this after assembly would produce an output whose fields
  // are blank however carefully they were filled.
  const formDocs = [...sourceDocs.values()].filter(
    (doc): doc is PDFDocument => doc !== null && hasAnyFormField(doc),
  );

  if (request.formValues && Object.keys(request.formValues).length > 0 && formDocs.length > 0) {
    report('applying-forms', 0.08, 'Filling form fields');
    let failures = 0;
    for (const doc of formDocs) {
      failures += applyFormValues(doc, request.formValues).failures.length;
    }
    if (failures > 0) {
      warnings.push(
        `${failures} form field${failures === 1 ? '' : 's'} could not be written and were left unchanged.`,
      );
    }
  }

  const needsRaster = (page: WorkingPage): boolean => {
    if (page.blank) return false;
    if (page.sourceId && encryptedSources.has(page.sourceId)) return true;
    return plans.get(page.id)?.rasterize === true;
  };

  // ---- 3. Choose a strategy and assemble ---------------------------------
  const distinctSources = [...sourceIds];
  const singleSourceId = distinctSources.length === 1 ? (distinctSources[0] as SourceId) : null;
  const hasBlank = selected.some((p) => p.blank !== null);
  const anyRaster = selected.some(needsRaster);

  const canEditInPlace =
    singleSourceId !== null &&
    !encryptedSources.has(singleSourceId) &&
    !hasBlank &&
    !anyRaster &&
    isIdentityOrder(selected, singleSourceId);

  // Flattening happens on the *source* document too, and for the same reason as
  // filling: an assembled output has no /AcroForm of its own, so there would be
  // nothing left to flatten once its pages had been copied.
  if (formDocs.length > 0 && (options.flattenForms || !canEditInPlace)) {
    let failed = false;
    for (const doc of formDocs) {
      if (!flattenForm(doc).ok) failed = true;
    }
    if (failed) {
      warnings.push('The form could not be flattened; its fields remain interactive.');
    } else if (!options.flattenForms) {
      warnings.push(
        'Form fields were flattened because pages were combined from more than one document, or a page had to be rasterised. The values are visible but no longer editable.',
      );
    }
  }

  report('assembling-pages', 0.12, 'Assembling pages');

  let out: PDFDocument;
  let prepared: PreparedPage[];

  if (canEditInPlace && singleSourceId) {
    const doc = sourceDocs.get(singleSourceId);
    if (!doc) throw new PdfStudioError('EXPORT_FAILED', { detail: 'Source document unavailable' });
    out = doc;
    prepared = prepareInPlace(doc, selected);
  } else {
    out = await PDFDocument.create();
    prepared = await assemblePages({
      out,
      selected,
      sourceDocs,
      plans,
      needsRaster,
      options,
      warnings,
      ...(token ? { token } : {}),
      onPageProgress: (done, total) =>
        report('assembling-pages', 0.12 + 0.38 * (done / total), `Preparing page ${done} of ${total}`, {
          currentPage: done,
          totalPages: total,
        }),
    });
  }

  // ---- 4. Watermark and objects -----------------------------------------
  // (Forms were handled in step 2b, before any page was copied.)
  const imageCache = createImageCache();
  const objectsByPage = groupByPage(objects);

  for (let i = 0; i < prepared.length; i++) {
    token?.throwIfCancelled();
    const item = prepared[i] as PreparedPage;

    if (options.applyWatermark && request.watermark && watermarkAppliesTo(request.watermark, i)) {
      report('applying-watermark', 0.6 + 0.2 * (i / prepared.length), `Watermarking page ${i + 1}`);
      await applyWatermark(
        {
          doc: out,
          page: item.page,
          geom: item.geom,
          baseSize: item.baseSize,
          resolveAsset: request.resolveAsset,
          imageCache,
        },
        request.watermark,
      );
    }

    const pageObjects = objectsByPage.get(item.working.id);
    if (pageObjects && pageObjects.length > 0) {
      report('drawing-objects', 0.6 + 0.2 * (i / prepared.length), `Drawing page ${i + 1} of ${prepared.length}`, {
        currentPage: i + 1,
        totalPages: prepared.length,
      });

      const ctx: DrawContext = {
        doc: out,
        page: item.page,
        geom: item.geom,
        resolveAsset: request.resolveAsset,
        imageCache,
      };

      // Painter's order: the object list is already in z-order.
      for (const obj of pageObjects) {
        if (!options.applyRedactions && obj.kind === 'redaction') continue;
        // A 'remove' redaction has already been burned into the raster. Drawing
        // the box again is harmless and guarantees coverage even if the raster
        // step was skipped, so it is left in deliberately.
        await drawObject(ctx, obj);
      }
    }

    if (i % 4 === 3) await yieldToMain();
  }

  // ---- 5. Metadata -------------------------------------------------------
  report('applying-metadata', 0.84, 'Writing document properties');
  applyMetadata(out, {
    values: options.metadataOverride ?? toMetadataValues(request.metadata),
    remove: options.removeMetadata,
    stampProducer: !options.removeMetadata,
  });

  // ---- 6. Serialise ------------------------------------------------------
  report('serializing', 0.88, 'Generating PDF');
  let bytes: Uint8Array;
  try {
    bytes = await out.save({
      useObjectStreams: true,
      // Yielding every few hundred objects keeps a 500-page save from freezing
      // the tab for several seconds.
      objectsPerTick: 200,
      updateFieldAppearances: !options.flattenForms,
    });
  } catch (err) {
    throw asStudioError(err, 'EXPORT_FAILED');
  }

  // ---- 7. Verify redactions ---------------------------------------------
  let verification: VerificationReport | null = null;
  if (options.applyRedactions && plans.size > 0) {
    const expectations = buildExpectations(plans, selected.map((p) => p.id));
    if (expectations.length > 0) {
      report('serializing', 0.95, 'Verifying redactions');
      try {
        verification = await verifyRedaction(bytes, expectations, token);
        if (verification && !verification.allRemovalsClean) {
          warnings.push(
            'A permanent redaction could not be verified as removed. Do not distribute this file; re-check the redacted regions.',
          );
        }
      } catch {
        warnings.push('Redactions were applied but could not be automatically verified.');
      }
    }
  }

  report('done', 1, 'Export complete');

  const fileName = withPdfExtension(options.fileName || 'document.pdf');
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });

  return {
    blob,
    fileName,
    byteLength: bytes.byteLength,
    pageCount: prepared.length,
    warnings,
    verification,
    durationMs: Date.now() - started,
  };
}

// ---------------------------------------------------------------------------
// In-place strategy
// ---------------------------------------------------------------------------

/** True when `selected` is exactly the source's pages, in their original order. */
function isIdentityOrder(selected: readonly WorkingPage[], sourceId: SourceId): boolean {
  const source = requireSource(sourceId);
  if (selected.length !== source.meta.pageCount) return false;
  return selected.every((p, i) => p.sourceId === sourceId && p.sourceIndex === i);
}

function prepareInPlace(doc: PDFDocument, selected: readonly WorkingPage[]): PreparedPage[] {
  const pages = doc.getPages();
  return selected.map((working, i) => {
    const page = pages[i];
    if (!page) throw new PdfStudioError('EXPORT_FAILED', { detail: `Missing page ${i}` });

    const mediaBox = page.getSize();
    const intrinsic = normalizeAngle(page.getRotation().angle);
    // The user's rotation is written as /Rotate on top of the intrinsic value,
    // which rotates the original content and everything drawn onto it together.
    page.setRotation(degrees(normalizeAngle(intrinsic + working.rotation)));

    return {
      page,
      geom: { mediaBox, intrinsicRotation: intrinsic },
      baseSize: working.baseSize,
      working,
    };
  });
}

// ---------------------------------------------------------------------------
// Assemble strategy
// ---------------------------------------------------------------------------

interface AssembleArgs {
  readonly out: PDFDocument;
  readonly selected: readonly WorkingPage[];
  readonly sourceDocs: Map<SourceId, PDFDocument | null>;
  readonly plans: Map<PageId, PageRedactionPlan>;
  readonly needsRaster: (page: WorkingPage) => boolean;
  readonly options: ExportOptions;
  readonly warnings: string[];
  readonly token?: CancellationToken;
  readonly onPageProgress: (done: number, total: number) => void;
}

async function assemblePages(args: AssembleArgs): Promise<PreparedPage[]> {
  const { out, selected, sourceDocs, plans, needsRaster, options, token, onPageProgress } = args;
  const prepared: PreparedPage[] = [];

  for (let i = 0; i < selected.length; i++) {
    token?.throwIfCancelled();
    const working = selected[i] as WorkingPage;
    onPageProgress(i + 1, selected.length);

    // --- a blank page the user inserted --------------------------------
    if (working.blank) {
      const page = out.addPage([working.blank.widthPt, working.blank.heightPt]);
      page.setRotation(degrees(working.rotation));
      prepared.push({
        page,
        geom: { mediaBox: { width: working.blank.widthPt, height: working.blank.heightPt }, intrinsicRotation: 0 },
        baseSize: { width: working.blank.widthPt, height: working.blank.heightPt },
        working,
      });
      await yieldToMain();
      continue;
    }

    if (!working.sourceId) continue;

    // --- a page that must be rasterised ---------------------------------
    if (needsRaster(working)) {
      const page = await rasterizeInto(out, working, plans.get(working.id) ?? null, options, token);
      prepared.push(page);
      await yieldToMain();
      continue;
    }

    // --- an ordinary copied page ---------------------------------------
    const srcDoc = sourceDocs.get(working.sourceId);
    if (!srcDoc) continue;

    const [copied] = await out.copyPages(srcDoc, [working.sourceIndex]);
    if (!copied) continue;
    out.addPage(copied);

    const mediaBox = copied.getSize();
    const intrinsic = normalizeAngle(copied.getRotation().angle);
    copied.setRotation(degrees(normalizeAngle(intrinsic + working.rotation)));

    prepared.push({
      page: copied,
      geom: { mediaBox, intrinsicRotation: intrinsic },
      baseSize: working.baseSize,
      working,
    });

    if (i % 8 === 7) await yieldToMain();
  }

  if (prepared.length === 0) {
    throw new PdfStudioError('NO_PAGES', { detail: 'No pages could be assembled' });
  }
  return prepared;
}

/**
 * Renders a source page through pdf.js and writes it into the output as a
 * single image, with any 'remove' redactions painted onto the bitmap before it
 * is encoded.
 *
 * The page is rasterised at user rotation 0 so the bitmap is exactly PAGE
 * space; the user's rotation is then applied as /Rotate on the new page. That
 * keeps the geometry for anything drawn on top identical to every other page.
 */
async function rasterizeInto(
  out: PDFDocument,
  working: WorkingPage,
  plan: PageRedactionPlan | null,
  options: ExportOptions,
  token?: CancellationToken,
): Promise<PreparedPage> {
  if (!working.sourceId) throw new PdfStudioError('EXPORT_FAILED', { detail: 'Blank page cannot be rasterised' });
  const source = requireSource(working.sourceId);

  const regions = plan?.removeRegions ?? [];

  const raster = await rasterizePage({
    doc: source.doc,
    pageNumber: working.sourceIndex + 1,
    userRotation: 0,
    dpi: options.rasterDpi,
    quality: options.rasterQuality,
    ...(token ? { token } : {}),
    onAfterRender: (ctx, info) => {
      if (regions.length > 0) paintRedactions(ctx, regions, info.pxPerPoint);
    },
  });

  const image =
    raster.mimeType === 'image/jpeg'
      ? await out.embedJpg(raster.bytes)
      : await out.embedPng(raster.bytes);

  const width = working.baseSize.width;
  const height = working.baseSize.height;
  const page = out.addPage([width, height]);
  page.drawImage(image, { x: 0, y: 0, width, height });
  page.setRotation(degrees(working.rotation));

  return {
    page,
    // The bitmap already encodes the intrinsic rotation, so the new page has
    // none of its own.
    geom: { mediaBox: { width, height }, intrinsicRotation: 0 },
    baseSize: working.baseSize,
    working,
  };
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function groupByPage(objects: readonly EditorObject[]): Map<PageId, EditorObject[]> {
  const map = new Map<PageId, EditorObject[]>();
  for (const obj of objects) {
    const list = map.get(obj.pageId);
    if (list) list.push(obj);
    else map.set(obj.pageId, [obj]);
  }
  return map;
}

function normalizeAngle(angle: number): Rotation {
  const wrapped = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  return wrapped as Rotation;
}

function isEncryptionError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : String(err);
  return name === 'EncryptedPDFError' || /encrypt/i.test(message);
}

function hasAnyFormField(doc: PDFDocument): boolean {
  try {
    return doc.getForm().getFields().length > 0;
  } catch {
    return false;
  }
}

function toMetadataValues(meta: PdfMetadata | null) {
  if (!meta) return null;
  return {
    title: meta.title,
    author: meta.author,
    subject: meta.subject,
    keywords: meta.keywords,
    creator: meta.creator,
    producer: meta.producer,
  };
}

/** Convenience wrapper used by the batch tool, which only needs the bytes. */
export async function exportToBytes(request: ExportRequest): Promise<Uint8Array> {
  const result = await exportPdf(request);
  return new Uint8Array(await result.blob.arrayBuffer());
}

export type { AssetId, PDFImage };
