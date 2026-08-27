import type { PageId } from '@/types/document';
import type { PageRect } from '@/types/geometry';
import type { EditorObject, RedactionObject } from '@/types/objects';
import { isRedactionObject } from '@/types/objects';
import { toRgb } from '@/lib/utils/color';
import type { CancellationToken } from '@/lib/utils/async';
import { loadPdfJs, baseDocumentOptions } from './pdfjs';
import { extractPageText } from './text';

/**
 * Redaction.
 *
 * The two modes are genuinely different operations and the code keeps them
 * apart, because conflating them is how "redacted" documents end up on the
 * internet with the text still selectable underneath the black bar.
 *
 * ---------------------------------------------------------------------------
 * MODE 'cover' - a drawn rectangle
 * ---------------------------------------------------------------------------
 * An opaque rectangle is appended to the page's content stream. That is all.
 * The original text, its fonts and its vector art are untouched and remain in
 * the file. Anyone can select the text under the box, copy it, search for it, or
 * run `pdftotext` and read it. It is appropriate for visual tidiness and for
 * nothing else. The UI labels it "Cover (visual only)" and says so.
 *
 * ---------------------------------------------------------------------------
 * MODE 'remove' - rasterise the page
 * ---------------------------------------------------------------------------
 * The page is rendered to a bitmap through pdf.js, the redacted regions are
 * painted out ON THAT BITMAP, and a brand-new page containing only the bitmap
 * is written to the output. The original content stream is never copied, so the
 * text objects, the fonts, the vector paths and any annotations that page
 * carried simply do not exist in the exported file. Extraction returns nothing
 * because there is nothing to extract.
 *
 * What this genuinely guarantees:
 *   - the redacted text is not recoverable from the exported page, because no
 *     text object from that page is present at all;
 *   - neither is the rest of that page's text, its links or its form fields.
 *
 * What it costs, stated plainly:
 *   - the whole page becomes an image. It is no longer searchable or
 *     selectable, and it will not reflow or scale crisply beyond the chosen DPI.
 *   - the file gets bigger, sometimes much bigger.
 *   - accessibility suffers: a screen reader can no longer read that page.
 *
 * Why not surgically edit the content stream instead? Because doing it
 * *correctly* means re-tokenising the stream, resolving every font's encoding
 * and glyph metrics to work out which glyph-drawing operators intersect the
 * region, rewriting the operators, and handling Type3 fonts, clipping paths,
 * XObjects and shading patterns. Getting it 90% right produces a file that
 * looks redacted and is not - which is worse than not offering it. Rasterising
 * is coarse, but its guarantee is one that can actually be verified, and
 * `verifyRedaction` below does verify it.
 */

export interface RedactionRegion {
  /** In PAGE space: points, top-left origin, y down, at user rotation 0. */
  readonly rect: PageRect;
  readonly fillColor: string;
  readonly coveredText: string;
}

export interface PageRedactionPlan {
  readonly pageId: PageId;
  /** True when this page must be rasterised because it carries a 'remove'. */
  readonly rasterize: boolean;
  readonly removeRegions: readonly RedactionRegion[];
  readonly coverRegions: readonly RedactionRegion[];
}

/** Groups redaction objects by page and decides which pages need rasterising. */
export function planRedactions(
  pageIds: readonly PageId[],
  objects: readonly EditorObject[],
): Map<PageId, PageRedactionPlan> {
  const plans = new Map<PageId, PageRedactionPlan>();
  const byPage = new Map<PageId, RedactionObject[]>();

  for (const obj of objects) {
    if (!isRedactionObject(obj)) continue;
    const list = byPage.get(obj.pageId);
    if (list) list.push(obj);
    else byPage.set(obj.pageId, [obj]);
  }

  for (const pageId of pageIds) {
    const items = byPage.get(pageId) ?? [];
    const removeRegions = items.filter((o) => o.mode === 'remove').map(toRegion);
    const coverRegions = items.filter((o) => o.mode === 'cover').map(toRegion);
    plans.set(pageId, {
      pageId,
      rasterize: removeRegions.length > 0,
      removeRegions,
      coverRegions,
    });
  }

  return plans;
}

function toRegion(obj: RedactionObject): RedactionRegion {
  return { rect: obj.rect, fillColor: obj.fillColor, coveredText: obj.coveredText };
}

/**
 * Paints redaction regions onto a rasterised page.
 *
 * Passed to `rasterizePage` as its `onAfterRender` hook, so the boxes land on
 * the bitmap *before* it is encoded - there is never an intermediate image that
 * contains the unredacted pixels.
 *
 * The regions are in PAGE space and the bitmap is PAGE space scaled by
 * `pxPerPoint`, so the conversion is a single multiply. The box is also inflated
 * by half a pixel: a fractional edge would otherwise leave a hairline of the
 * original pixels showing along the boundary.
 */
export function paintRedactions(
  ctx: CanvasRenderingContext2D,
  regions: readonly RedactionRegion[],
  pxPerPoint: number,
): void {
  ctx.save();
  // Guard against a filter or blend mode left set by an earlier draw.
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.filter = 'none';

  for (const region of regions) {
    const c = toRgb(region.fillColor, { r: 0, g: 0, b: 0 });
    ctx.fillStyle = `rgb(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)})`;
    const x = region.rect.x * pxPerPoint - 0.5;
    const y = region.rect.y * pxPerPoint - 0.5;
    const w = region.rect.width * pxPerPoint + 1;
    const h = region.rect.height * pxPerPoint + 1;
    ctx.fillRect(x, y, w, h);
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

export interface RedactionExpectation {
  /** 0-based page index in the EXPORTED document. */
  readonly pageIndex: number;
  /** Text that must no longer be extractable from that page. */
  readonly phrases: readonly string[];
  readonly mode: 'cover' | 'remove';
}

export interface RedactionVerdict {
  readonly pageIndex: number;
  readonly mode: 'cover' | 'remove';
  /** True when no expected phrase was found in the exported page's text. */
  readonly clean: boolean;
  /** Phrases that were still extractable. */
  readonly leaked: readonly string[];
  /** True when the page yielded no text at all, as a rasterised page should. */
  readonly pageHasNoText: boolean;
}

export interface VerificationReport {
  readonly verdicts: readonly RedactionVerdict[];
  /** True when every 'remove' expectation came back clean. */
  readonly allRemovalsClean: boolean;
  /**
   * True when at least one 'cover' region's text is still extractable. Expected,
   * and reported so the UI can be honest rather than reassuring.
   */
  readonly coversStillExtractable: boolean;
}

/**
 * Re-opens exported bytes and checks what is actually extractable.
 *
 * This is the part that turns "we rasterised the page, so it should be gone"
 * into a claim with evidence behind it. It runs against the real output, using
 * the same extraction path an attacker would use.
 */
export async function verifyRedaction(
  exportedBytes: Uint8Array,
  expectations: readonly RedactionExpectation[],
  token?: CancellationToken,
): Promise<VerificationReport> {
  if (expectations.length === 0) {
    return { verdicts: [], allRemovalsClean: true, coversStillExtractable: false };
  }

  const pdfjs = await loadPdfJs();
  // A copy, because pdf.js detaches whatever buffer it is handed and the caller
  // still needs these bytes to download.
  const task = pdfjs.getDocument({ ...baseDocumentOptions(), data: exportedBytes.slice() });
  const doc = await task.promise;

  try {
    const verdicts: RedactionVerdict[] = [];

    for (const expectation of expectations) {
      token?.throwIfCancelled();
      if (expectation.pageIndex < 0 || expectation.pageIndex >= doc.numPages) continue;

      const layer = await extractPageText(
        doc,
        expectation.pageIndex + 1,
        `verify-${expectation.pageIndex}` as PageId,
        token,
      );
      const haystack = normalize(layer.text);

      const leaked = expectation.phrases
        .map((p) => p.trim())
        .filter((p) => p.length >= 3)
        .filter((p) => haystack.includes(normalize(p)));

      verdicts.push({
        pageIndex: expectation.pageIndex,
        mode: expectation.mode,
        clean: leaked.length === 0,
        leaked,
        pageHasNoText: layer.isEmpty,
      });
    }

    return {
      verdicts,
      allRemovalsClean: verdicts.filter((v) => v.mode === 'remove').every((v) => v.clean),
      coversStillExtractable: verdicts.some((v) => v.mode === 'cover' && !v.clean),
    };
  } finally {
    await doc.cleanup().catch(() => undefined);
    await doc.destroy().catch(() => undefined);
  }
}

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').toLowerCase().trim();
}

/**
 * Builds the expectations to hand `verifyRedaction`, mapping working pages onto
 * their index in the exported document (which differs whenever the export is
 * limited to a page subset).
 */
export function buildExpectations(
  plans: Map<PageId, PageRedactionPlan>,
  exportedPageOrder: readonly PageId[],
): RedactionExpectation[] {
  const out: RedactionExpectation[] = [];

  exportedPageOrder.forEach((pageId, pageIndex) => {
    const plan = plans.get(pageId);
    if (!plan) return;

    const removePhrases = plan.removeRegions.map((r) => r.coveredText).filter(Boolean);
    if (removePhrases.length > 0) {
      out.push({ pageIndex, phrases: removePhrases, mode: 'remove' });
    }

    const coverPhrases = plan.coverRegions.map((r) => r.coveredText).filter(Boolean);
    if (coverPhrases.length > 0) {
      out.push({ pageIndex, phrases: coverPhrases, mode: 'cover' });
    }
  });

  return out;
}

/** One-line summary for the export result panel. */
export function describeVerification(report: VerificationReport): string {
  const removals = report.verdicts.filter((v) => v.mode === 'remove');
  const covers = report.verdicts.filter((v) => v.mode === 'cover');

  if (removals.length === 0 && covers.length === 0) return 'No redactions to verify.';

  const parts: string[] = [];
  if (removals.length > 0) {
    parts.push(
      report.allRemovalsClean
        ? `${removals.length} permanent redaction${removals.length === 1 ? '' : 's'} verified: the text is not extractable from the exported file.`
        : 'A permanent redaction did not verify. Do not distribute this file.',
    );
  }
  if (covers.length > 0) {
    parts.push(
      report.coversStillExtractable
        ? 'Cover redactions hide content visually only; the text underneath is still in the file.'
        : 'Cover redactions applied.',
    );
  }
  return parts.join(' ');
}
