import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PDFTextField } from 'pdf-lib';
import type { PageId, SourceId, WorkingPage } from '@/types/document';
import type { EditorObject } from '@/types/objects';
import { defaultExportOptions } from '@/types/editor';
import {
  loadForAssert,
  makeFormPdf,
  makePdf,
  makeSecretPdf,
  makeTinyPng,
  textIsRecoverable,
} from '@/test/fixtures';
import { PdfStudioError } from '@/lib/utils/errors';

/**
 * Export pipeline tests.
 *
 * The loader is mocked so the pipeline can be exercised without pdf.js, which
 * needs a worker jsdom cannot provide. Everything downstream of the loader -
 * page assembly, drawing, forms, metadata, serialisation - is the real code
 * operating on real PDF bytes.
 *
 * WHAT IS NOT COVERED HERE, AND WHY: permanent redaction rasterises through a
 * canvas, and jsdom's canvas returns no 2D context. Rather than stub a fake
 * context (which would let a broken rasteriser pass), the tests below assert the
 * property that actually matters in that situation - that a failed
 * rasterisation FAILS THE EXPORT rather than silently degrading to a cover
 * redaction that leaves the text in the file. The rasterisation itself is
 * verified in a browser via the benchmark page.
 */

const sources = new Map<SourceId, { bytes: Uint8Array; name: string; pageCount: number }>();

vi.mock('./loader', () => ({
  getSourceBytes: async (id: SourceId) => {
    const entry = sources.get(id);
    if (!entry) throw new Error(`unknown source ${id}`);
    // A fresh copy each call, exactly like the real loader, so a mutation by
    // pdf-lib cannot corrupt the fixture between tests.
    return entry.bytes.slice();
  },
  requireSource: (id: SourceId) => {
    const entry = sources.get(id);
    if (!entry) throw new Error(`unknown source ${id}`);
    return {
      meta: { id, name: entry.name, pageCount: entry.pageCount },
      doc: {},
    };
  },
}));

const { exportPdf } = await import('./exporter');
const { buildExpectations, describeVerification, paintRedactions, planRedactions } = await import(
  './redaction'
);

let counter = 0;
function registerSource(bytes: Uint8Array, name: string, pageCount: number): SourceId {
  const id = `src-${++counter}` as SourceId;
  sources.set(id, { bytes, name, pageCount });
  return id;
}

function workingPages(sourceId: SourceId, count: number, size = { width: 595.28, height: 841.89 }): WorkingPage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `page-${sourceId}-${i}` as PageId,
    sourceId,
    sourceIndex: i,
    rotation: 0,
    baseSize: size,
    blank: null,
  }));
}

const noAssets = async () => null;

function baseRequest(pages: WorkingPage[], objects: EditorObject[] = []) {
  return {
    pages,
    objects,
    metadata: null,
    watermark: null,
    formValues: null,
    options: defaultExportOptions('out.pdf'),
    resolveAsset: noAssets,
  };
}

beforeEach(() => {
  sources.clear();
});

describe('export: page assembly', () => {
  it('produces a valid PDF with every page', async () => {
    const bytes = await makePdf({ pageCount: 5 });
    const sourceId = registerSource(bytes, 'doc.pdf', 5);

    const result = await exportPdf(baseRequest(workingPages(sourceId, 5)));

    expect(result.pageCount).toBe(5);
    expect(result.blob.type).toBe('application/pdf');
    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getPageCount()).toBe(5);
  });

  it('honours page deletion', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 5 }), 'doc.pdf', 5);
    const pages = workingPages(sourceId, 5).filter((_, i) => i !== 1 && i !== 3);

    const result = await exportPdf(baseRequest(pages));
    expect(result.pageCount).toBe(3);
  });

  it('honours page reordering', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 3, text: 'Page {n}' }), 'doc.pdf', 3);
    const pages = workingPages(sourceId, 3);
    const reordered = [pages[2]!, pages[0]!, pages[1]!];

    const result = await exportPdf(baseRequest(reordered));
    expect(result.pageCount).toBe(3);
    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getPageCount()).toBe(3);
  });

  it('writes user rotation onto the exported page', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 2 }), 'doc.pdf', 2);
    const pages = workingPages(sourceId, 2);
    pages[0] = { ...pages[0]!, rotation: 90 };
    pages[1] = { ...pages[1]!, rotation: 270 };

    const result = await exportPdf(baseRequest(pages));
    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([90, 270]);
  });

  it('adds the intrinsic rotation to the user rotation', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 1, rotations: [90] }), 'doc.pdf', 1);
    const pages = workingPages(sourceId, 1);
    pages[0] = { ...pages[0]!, rotation: 90 };

    const result = await exportPdf(baseRequest(pages));
    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getPages()[0]?.getRotation().angle).toBe(180);
  });

  it('merges pages from several sources', async () => {
    const a = registerSource(await makePdf({ pageCount: 2 }), 'a.pdf', 2);
    const b = registerSource(await makePdf({ pageCount: 3 }), 'b.pdf', 3);

    const result = await exportPdf(baseRequest([...workingPages(a, 2), ...workingPages(b, 3)]));
    expect(result.pageCount).toBe(5);
  });

  it('inserts a blank page at the requested size', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 1 }), 'doc.pdf', 1);
    const pages: WorkingPage[] = [
      ...workingPages(sourceId, 1),
      {
        id: 'blank-1' as PageId,
        sourceId: null,
        sourceIndex: -1,
        rotation: 0,
        baseSize: { width: 612, height: 792 },
        blank: { preset: 'letter', widthPt: 612, heightPt: 792, background: '#ffffff' },
      },
    ];

    const result = await exportPdf(baseRequest(pages));
    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPages()[1]?.getSize().width).toBeCloseTo(612, 1);
  });

  it('preserves mixed page sizes through a merge', async () => {
    const a = registerSource(await makePdf({ pageCount: 1, size: [595.28, 841.89] }), 'a.pdf', 1);
    const b = registerSource(await makePdf({ pageCount: 1, size: [841.89, 595.28] }), 'b.pdf', 1);

    const result = await exportPdf(
      baseRequest([
        ...workingPages(a, 1, { width: 595.28, height: 841.89 }),
        ...workingPages(b, 1, { width: 841.89, height: 595.28 }),
      ]),
    );

    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    const sizes = doc.getPages().map((p) => p.getSize());
    expect(sizes[0]!.height).toBeGreaterThan(sizes[0]!.width);
    expect(sizes[1]!.width).toBeGreaterThan(sizes[1]!.height);
  });

  it('exports only the selected pages', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 10 }), 'doc.pdf', 10);
    const request = baseRequest(workingPages(sourceId, 10));

    const result = await exportPdf({
      ...request,
      options: { ...request.options, pageIndices: [0, 2, 4] },
    });
    expect(result.pageCount).toBe(3);
  });

  it('refuses to export an empty selection', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 3 }), 'doc.pdf', 3);
    await expect(exportPdf(baseRequest([]))).rejects.toBeInstanceOf(PdfStudioError);
    // A selection that filters down to nothing is the same failure.
    const request = baseRequest(workingPages(sourceId, 3));
    await expect(
      exportPdf({ ...request, options: { ...request.options, pageIndices: [99] } }),
    ).rejects.toBeInstanceOf(PdfStudioError);
  });

  it('never mutates the source bytes', async () => {
    const original = await makePdf({ pageCount: 2 });
    const snapshot = original.slice();
    const sourceId = registerSource(original, 'doc.pdf', 2);

    await exportPdf(baseRequest(workingPages(sourceId, 2)));

    expect(Array.from(sources.get(sourceId)!.bytes)).toEqual(Array.from(snapshot));
  });
});

describe('export: objects', () => {
  function textObject(pageId: PageId, text: string): EditorObject {
    return {
      id: 'obj-text' as EditorObject['id'],
      pageId,
      kind: 'text',
      rect: { x: 50, y: 100, width: 300, height: 60 },
      rotation: 0,
      opacity: 1,
      locked: false,
      createdAt: 0,
      text,
      fontFamily: 'helvetica',
      fontSize: 14,
      bold: false,
      italic: false,
      underline: false,
      align: 'left',
      color: '#000000',
      lineHeight: 1.2,
      backgroundColor: null,
      padding: 4,
      autoHeight: true,
    };
  }

  it('writes drawn text into the exported page', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 1 }), 'doc.pdf', 1);
    const pages = workingPages(sourceId, 1);
    const page = pages[0]!;

    const withText = await exportPdf(baseRequest(pages, [textObject(page.id, 'ANNOTATION TEXT')]));
    const without = await exportPdf(baseRequest(pages));

    // The drawn text adds a content stream and a font, so the file must grow.
    expect(withText.byteLength).toBeGreaterThan(without.byteLength);
  });

  it('draws a rotated object without failing', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 1 }), 'doc.pdf', 1);
    const pages = workingPages(sourceId, 1);
    const rotated = { ...textObject(pages[0]!.id, 'Rotated'), rotation: 37 } as EditorObject;

    const result = await exportPdf(baseRequest(pages, [rotated]));
    expect(result.pageCount).toBe(1);
  });

  it('draws onto a page that carries an intrinsic rotation', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 1, rotations: [270] }), 'doc.pdf', 1);
    const pages = workingPages(sourceId, 1, { width: 841.89, height: 595.28 });
    const result = await exportPdf(baseRequest(pages, [textObject(pages[0]!.id, 'On rotated page')]));
    expect(result.pageCount).toBe(1);
  });

  it('embeds an image object', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 1 }), 'doc.pdf', 1);
    const pages = workingPages(sourceId, 1);
    const png = makeTinyPng();

    const image: EditorObject = {
      id: 'obj-img' as EditorObject['id'],
      pageId: pages[0]!.id,
      kind: 'image',
      rect: { x: 40, y: 40, width: 120, height: 120 },
      rotation: 0,
      opacity: 1,
      locked: false,
      createdAt: 0,
      assetId: 'asset-1' as never,
      naturalWidth: 1,
      naturalHeight: 1,
      crop: null,
    };

    const result = await exportPdf({
      ...baseRequest(pages, [image]),
      resolveAsset: async () => ({ bytes: png, mimeType: 'image/png' as const }),
    });

    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getPageCount()).toBe(1);
    expect(result.byteLength).toBeGreaterThan(0);
  });

  it('skips an object whose asset has gone missing rather than failing the export', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 1 }), 'doc.pdf', 1);
    const pages = workingPages(sourceId, 1);
    const image: EditorObject = {
      id: 'obj-img' as EditorObject['id'],
      pageId: pages[0]!.id,
      kind: 'image',
      rect: { x: 40, y: 40, width: 120, height: 120 },
      rotation: 0,
      opacity: 1,
      locked: false,
      createdAt: 0,
      assetId: 'gone' as never,
      naturalWidth: 10,
      naturalHeight: 10,
      crop: null,
    };

    const result = await exportPdf(baseRequest(pages, [image]));
    expect(result.pageCount).toBe(1);
  });

  it('ignores objects belonging to pages that were not exported', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 3 }), 'doc.pdf', 3);
    const pages = workingPages(sourceId, 3);
    const orphan = textObject('page-does-not-exist' as PageId, 'Orphan');

    const result = await exportPdf(baseRequest(pages, [orphan]));
    expect(result.pageCount).toBe(3);
  });
});

describe('export: metadata', () => {
  it('applies metadata overrides', async () => {
    const sourceId = registerSource(await makePdf({ pageCount: 1 }), 'doc.pdf', 1);
    const request = baseRequest(workingPages(sourceId, 1));

    const result = await exportPdf({
      ...request,
      options: {
        ...request.options,
        metadataOverride: { title: 'Overridden', author: 'Tester' },
      },
    });

    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getTitle()).toBe('Overridden');
    expect(doc.getAuthor()).toBe('Tester');
  });

  it('removes metadata when asked', async () => {
    const sourceId = registerSource(
      await makePdf({ pageCount: 1, title: 'Sensitive', author: 'Someone' }),
      'doc.pdf',
      1,
    );
    const request = baseRequest(workingPages(sourceId, 1));

    const result = await exportPdf({
      ...request,
      options: { ...request.options, removeMetadata: true },
    });

    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getTitle()).toBeUndefined();
    expect(doc.getAuthor()).toBeUndefined();
  });
});

describe('export: forms', () => {
  it('writes form values into the exported document', async () => {
    const sourceId = registerSource(await makeFormPdf(), 'form.pdf', 1);
    const request = baseRequest(workingPages(sourceId, 1, { width: 612, height: 792 }));

    const result = await exportPdf({
      ...request,
      formValues: { 'applicant.name': 'Ada Lovelace', 'applicant.agree': true },
    });

    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    const field = doc.getForm().getField('applicant.name') as PDFTextField;
    expect(field.getText()).toBe('Ada Lovelace');
  });

  it('keeps the form interactive for a single unmodified source', async () => {
    const sourceId = registerSource(await makeFormPdf(), 'form.pdf', 1);
    const request = baseRequest(workingPages(sourceId, 1, { width: 612, height: 792 }));

    const result = await exportPdf({ ...request, formValues: { 'applicant.name': 'Kept' } });
    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getForm().getFields().length).toBeGreaterThan(0);
  });

  it('flattens on request, so the values can no longer be edited', async () => {
    const sourceId = registerSource(await makeFormPdf(), 'form.pdf', 1);
    const request = baseRequest(workingPages(sourceId, 1, { width: 612, height: 792 }));

    const result = await exportPdf({
      ...request,
      formValues: { 'applicant.name': 'Flattened' },
      options: { ...request.options, flattenForms: true },
    });

    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getForm().getFields()).toHaveLength(0);
  });

  it('force-flattens when pages are combined, and says so', async () => {
    const form = registerSource(await makeFormPdf(), 'form.pdf', 1);
    const plain = registerSource(await makePdf({ pageCount: 1 }), 'plain.pdf', 1);

    const result = await exportPdf({
      ...baseRequest([
        ...workingPages(form, 1, { width: 612, height: 792 }),
        ...workingPages(plain, 1),
      ]),
      formValues: { 'applicant.name': 'Merged and flattened' },
    });

    const doc = await loadForAssert(new Uint8Array(await result.blob.arrayBuffer()));
    expect(doc.getForm().getFields()).toHaveLength(0);
    // The user is told, rather than discovering it later.
    expect(result.warnings.join(' ')).toMatch(/flattened/i);
  });
});

describe('redaction planning', () => {
  const pageId = 'page-1' as PageId;

  function redaction(mode: 'cover' | 'remove', text: string): EditorObject {
    return {
      id: `red-${mode}` as EditorObject['id'],
      pageId,
      kind: 'redaction',
      rect: { x: 10, y: 20, width: 100, height: 20 },
      rotation: 0,
      opacity: 1,
      locked: false,
      createdAt: 0,
      mode,
      fillColor: '#000000',
      label: '',
      labelColor: '#ffffff',
      coveredText: text,
    };
  }

  it('marks a page for rasterisation only when a permanent redaction exists', () => {
    const coverOnly = planRedactions([pageId], [redaction('cover', 'secret')]);
    expect(coverOnly.get(pageId)?.rasterize).toBe(false);

    const withRemoval = planRedactions([pageId], [redaction('remove', 'secret')]);
    expect(withRemoval.get(pageId)?.rasterize).toBe(true);
  });

  it('separates the two kinds of region', () => {
    const plan = planRedactions([pageId], [redaction('cover', 'a'), redaction('remove', 'b')]);
    const entry = plan.get(pageId);
    expect(entry?.coverRegions).toHaveLength(1);
    expect(entry?.removeRegions).toHaveLength(1);
  });

  it('builds verification expectations against the exported page order', () => {
    const plan = planRedactions([pageId], [redaction('remove', 'CONFIDENTIAL')]);
    const expectations = buildExpectations(plan, [pageId]);
    expect(expectations).toEqual([
      { pageIndex: 0, phrases: ['CONFIDENTIAL'], mode: 'remove' },
    ]);
  });

  it('describes a clean verification honestly', () => {
    expect(
      describeVerification({
        verdicts: [{ pageIndex: 0, mode: 'remove', clean: true, leaked: [], pageHasNoText: true }],
        allRemovalsClean: true,
        coversStillExtractable: false,
      }),
    ).toMatch(/not extractable/i);
  });

  it('says plainly that a cover leaves the text in the file', () => {
    expect(
      describeVerification({
        verdicts: [{ pageIndex: 0, mode: 'cover', clean: false, leaked: ['secret'], pageHasNoText: false }],
        allRemovalsClean: true,
        coversStillExtractable: true,
      }),
    ).toMatch(/still in the file/i);
  });

  it('warns loudly when a permanent redaction fails to verify', () => {
    expect(
      describeVerification({
        verdicts: [{ pageIndex: 0, mode: 'remove', clean: false, leaked: ['secret'], pageHasNoText: false }],
        allRemovalsClean: false,
        coversStillExtractable: false,
      }),
    ).toMatch(/do not distribute/i);
  });
});

describe('paintRedactions', () => {
  interface FilledRect {
    x: number;
    y: number;
    w: number;
    h: number;
    style: string;
  }

  /** A recording 2D context: enough surface to assert on, no pretend drawing. */
  function recordingContext() {
    const fills: FilledRect[] = [];
    const ctx = {
      fillStyle: '',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      filter: 'none',
      save: () => {},
      restore: () => {},
      fillRect(x: number, y: number, w: number, h: number) {
        fills.push({ x, y, w, h, style: String(ctx.fillStyle) });
      },
    };
    return { ctx, fills };
  }

  it('scales page-space regions into bitmap pixels', () => {
    const { ctx, fills } = recordingContext();
    paintRedactions(
      ctx as unknown as CanvasRenderingContext2D,
      [{ rect: { x: 100, y: 200, width: 50, height: 20 }, fillColor: '#000000', coveredText: '' }],
      2, // 144 DPI
    );

    expect(fills).toHaveLength(1);
    const fill = fills[0]!;
    // Inflated by half a pixel on each side so no hairline of the original
    // survives along a fractional edge.
    expect(fill.x).toBeCloseTo(199.5, 6);
    expect(fill.y).toBeCloseTo(399.5, 6);
    expect(fill.w).toBeCloseTo(101, 6);
    expect(fill.h).toBeCloseTo(41, 6);
  });

  it('paints fully opaque regardless of prior context state', () => {
    const { ctx, fills } = recordingContext();
    ctx.globalAlpha = 0.2;
    ctx.globalCompositeOperation = 'multiply';

    paintRedactions(
      ctx as unknown as CanvasRenderingContext2D,
      [{ rect: { x: 0, y: 0, width: 10, height: 10 }, fillColor: '#ff0000', coveredText: '' }],
      1,
    );

    expect(ctx.globalAlpha).toBe(1);
    expect(ctx.globalCompositeOperation).toBe('source-over');
    expect(fills[0]!.style).toBe('rgb(255, 0, 0)');
  });

  it('paints every region', () => {
    const { ctx, fills } = recordingContext();
    paintRedactions(
      ctx as unknown as CanvasRenderingContext2D,
      [
        { rect: { x: 0, y: 0, width: 10, height: 10 }, fillColor: '#000000', coveredText: '' },
        { rect: { x: 20, y: 20, width: 10, height: 10 }, fillColor: '#000000', coveredText: '' },
      ],
      1,
    );
    expect(fills).toHaveLength(2);
  });
});

describe('permanent redaction safety', () => {
  it('fails the export when rasterisation is impossible, rather than silently shipping the text', async () => {
    // jsdom has no 2D canvas context, so the rasteriser cannot run. The
    // guarantee under test is that this surfaces as a failure: quietly falling
    // back to a drawn box would produce a file the user believes is redacted
    // and is not.
    const secret = await makeSecretPdf();
    const sourceId = registerSource(secret.bytes, 'secret.pdf', 1);
    const pages = workingPages(sourceId, 1, secret.pageSize);
    const first = secret.secrets[0]!;

    const removal: EditorObject = {
      id: 'red-1' as EditorObject['id'],
      pageId: pages[0]!.id,
      kind: 'redaction',
      rect: { x: first.x, y: first.y, width: first.width, height: first.height },
      rotation: 0,
      opacity: 1,
      locked: false,
      createdAt: 0,
      mode: 'remove',
      fillColor: '#000000',
      label: '',
      labelColor: '#ffffff',
      coveredText: first.text,
    };

    await expect(exportPdf(baseRequest(pages, [removal]))).rejects.toThrow();
  });

  it('a cover redaction exports normally, because it makes no removal claim', async () => {
    const secret = await makeSecretPdf();
    const sourceId = registerSource(secret.bytes, 'secret.pdf', 1);
    const pages = workingPages(sourceId, 1, secret.pageSize);
    const first = secret.secrets[0]!;

    const cover: EditorObject = {
      id: 'red-2' as EditorObject['id'],
      pageId: pages[0]!.id,
      kind: 'redaction',
      rect: { x: first.x, y: first.y, width: first.width, height: first.height },
      rotation: 0,
      opacity: 1,
      locked: false,
      createdAt: 0,
      mode: 'cover',
      fillColor: '#000000',
      label: 'REDACTED',
      labelColor: '#ffffff',
      coveredText: first.text,
    };

    const result = await exportPdf(baseRequest(pages, [cover]));
    expect(result.pageCount).toBe(1);

    // And the honest part, asserted rather than assumed: the text is still in
    // the file, recoverable straight out of the decompressed content stream.
    // If this ever starts failing, the UI copy calling 'cover' visual-only has
    // become wrong and must be revisited.
    const exported = new Uint8Array(await result.blob.arrayBuffer());
    expect(textIsRecoverable(exported, 'CONFIDENTIAL NAME')).toBe(true);
  });
});
