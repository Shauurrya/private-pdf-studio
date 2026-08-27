import type { PageId, PageTextLayer, SearchMatch, TextRun } from '@/types/document';
import type { PageRect } from '@/types/geometry';
import { type CancellationToken, forEachYielding } from '@/lib/utils/async';
import { asStudioError } from '@/lib/utils/errors';
import type { PDFDocumentProxy } from './pdfjs';

/**
 * Text extraction and search.
 *
 * Everything here produces coordinates in PAGE space (points, top-left origin,
 * y down, at user rotation 0) so search highlights and redaction capture share
 * one frame of reference with the editor objects.
 *
 * The geometry is derived from pdf.js' raw text items rather than from its DOM
 * text layer, because we need boxes in a document-space we control, not
 * absolutely-positioned divs. Two facts about those items drive the maths, both
 * verified against the pdf.js worker source:
 *
 *   - `item.transform` is a text-space -> PDF-user-space matrix [a b c d e f],
 *     where (e, f) is the baseline origin, (a, b) is the advance direction and
 *     (c, d) is the "up" direction scaled by the font height.
 *   - `item.width` is the run's total advance and `item.height` its font
 *     height, both already in PDF user-space units.
 */

type Matrix = readonly [number, number, number, number, number, number];

/** Standard 2D affine composition, in PDF matrix order. */
function multiply(m1: Matrix, m2: Matrix): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function apply(m: Matrix, x: number, y: number): { x: number; y: number } {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

interface RawTextItem {
  str: string;
  dir: string;
  transform: number[];
  width: number;
  height: number;
  fontName: string;
  hasEOL: boolean;
}

function isTextItem(item: unknown): item is RawTextItem {
  return (
    typeof item === 'object' &&
    item !== null &&
    'str' in item &&
    'transform' in item &&
    Array.isArray((item as RawTextItem).transform)
  );
}

/**
 * Extracts a page's text layer.
 *
 * The viewport is taken at scale 1 with pdf.js' default rotation (the page's
 * own /Rotate), which is precisely the definition of PAGE space - so the
 * viewport transform is the page-space mapping we want, with no extra work.
 */
export async function extractPageText(
  doc: PDFDocumentProxy,
  pageNumber: number,
  pageId: PageId,
  token?: CancellationToken,
): Promise<PageTextLayer> {
  token?.throwIfCancelled();
  const page = await doc.getPage(pageNumber);
  try {
    const viewport = page.getViewport({ scale: 1 });
    const viewportMatrix = viewport.transform as unknown as Matrix;

    const content = await page.getTextContent({
      includeMarkedContent: false,
      disableNormalization: false,
    });

    const runs: TextRun[] = [];
    let text = '';

    for (const raw of content.items) {
      if (!isTextItem(raw)) continue;
      const itemMatrix = raw.transform as unknown as Matrix;
      const combined = multiply(viewportMatrix, itemMatrix);

      // Advance and up directions, normalised, in PAGE space.
      const advanceLen = Math.hypot(combined[0], combined[1]) || 1;
      const upLen = Math.hypot(combined[2], combined[3]) || 1;
      const ax = combined[0] / advanceLen;
      const ay = combined[1] / advanceLen;
      const ux = combined[2] / upLen;
      const uy = combined[3] / upLen;

      // `width`/`height` are in user-space units and the viewport is at scale 1,
      // so they carry over unchanged - only the direction has been rotated.
      const w = raw.width;
      const h = raw.height || upLen;

      const origin = apply(combined, 0, 0);
      const corners = [
        origin,
        { x: origin.x + ax * w, y: origin.y + ay * w },
        { x: origin.x + ax * w + ux * h, y: origin.y + ay * w + uy * h },
        { x: origin.x + ux * h, y: origin.y + uy * h },
      ];
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);

      const charStart = text.length;
      text += raw.str;

      if (raw.str.length > 0) {
        runs.push({
          text: raw.str,
          x: minX,
          y: minY,
          width: Math.max(...xs) - minX,
          height: Math.max(...ys) - minY,
          charStart,
          fontName: raw.fontName,
          endsLine: raw.hasEOL === true,
        });
      }

      if (raw.hasEOL) text += '\n';
    }

    return {
      pageId,
      text,
      runs,
      // A page with no runs at all is the signature of a scanned image. The UI
      // says exactly that rather than pretending the search simply found nothing.
      isEmpty: runs.length === 0 || text.trim().length === 0,
    };
  } catch (err) {
    throw asStudioError(err, 'RENDER_FAILED');
  } finally {
    page.cleanup();
  }
}

/** Extracts text for many pages, yielding between them. */
export async function extractDocumentText(
  entries: readonly { doc: PDFDocumentProxy; pageNumber: number; pageId: PageId }[],
  options: {
    token?: CancellationToken;
    onProgress?: (done: number, total: number) => void;
  } = {},
): Promise<Map<PageId, PageTextLayer>> {
  const out = new Map<PageId, PageTextLayer>();
  await forEachYielding(
    entries,
    async (entry) => {
      const layer = await extractPageText(entry.doc, entry.pageNumber, entry.pageId, options.token);
      out.set(entry.pageId, layer);
    },
    {
      sliceMs: 8,
      ...(options.token ? { token: options.token } : {}),
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    },
  );
  return out;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface SearchOptions {
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  /** Treats accented characters as their base letter. */
  readonly ignoreDiacritics: boolean;
}

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
  caseSensitive: false,
  wholeWord: false,
  ignoreDiacritics: true,
};

/**
 * Normalises text for matching while preserving a 1:1 character mapping back to
 * the original string.
 *
 * The 1:1 property matters: highlight rectangles are derived from character
 * offsets in the original text, so a normalisation that changed the length
 * (NFKD expansion, whitespace collapsing) would shift every highlight after the
 * first accented character. Combining marks are therefore replaced in place
 * rather than removed.
 */
function normalizeForSearch(input: string, options: SearchOptions): string {
  let out = input;
  if (options.ignoreDiacritics) {
    out = out
      .split('')
      .map((ch) => {
        const decomposed = ch.normalize('NFD');
        const base = decomposed.charAt(0);
        return base || ch;
      })
      .join('');
  }
  if (!options.caseSensitive) out = out.toLowerCase();
  return out;
}

const WORD_BOUNDARY = /[\p{L}\p{N}_]/u;

function isWordBoundaryAt(text: string, index: number): boolean {
  if (index < 0 || index >= text.length) return true;
  return !WORD_BOUNDARY.test(text.charAt(index));
}

/** Finds every occurrence of `query` across the supplied page text layers. */
export function searchTextLayers(
  layers: readonly { pageIndex: number; layer: PageTextLayer }[],
  query: string,
  options: SearchOptions = DEFAULT_SEARCH_OPTIONS,
): SearchMatch[] {
  const trimmed = query.trim();
  if (trimmed.length === 0) return [];

  const needle = normalizeForSearch(trimmed, options);
  const matches: SearchMatch[] = [];

  for (const { pageIndex, layer } of layers) {
    if (layer.isEmpty) continue;
    const haystack = normalizeForSearch(layer.text, options);

    let from = 0;
    for (;;) {
      const at = haystack.indexOf(needle, from);
      if (at === -1) break;
      const end = at + needle.length;
      from = at + Math.max(1, needle.length);

      if (options.wholeWord) {
        if (!isWordBoundaryAt(haystack, at - 1) || !isWordBoundaryAt(haystack, end)) continue;
      }

      matches.push({
        pageIndex,
        pageId: layer.pageId,
        charStart: at,
        charEnd: end,
        rects: rectsForCharRange(layer, at, end),
        ...buildPreview(layer.text, at, end),
      });
    }
  }

  return matches;
}

function buildPreview(
  text: string,
  start: number,
  end: number,
): { preview: string; previewMatchStart: number; previewMatchEnd: number } {
  const context = 40;
  const from = Math.max(0, start - context);
  const to = Math.min(text.length, end + context);
  const prefix = from > 0 ? '...' : '';
  const suffix = to < text.length ? '...' : '';
  const slice = text.slice(from, to).replace(/\s+/g, ' ');

  // Offsets have to be recomputed against the whitespace-collapsed slice.
  const rawBefore = text.slice(from, start).replace(/\s+/g, ' ');
  const rawMatch = text.slice(start, end).replace(/\s+/g, ' ');
  return {
    preview: `${prefix}${slice}${suffix}`,
    previewMatchStart: prefix.length + rawBefore.length,
    previewMatchEnd: prefix.length + rawBefore.length + rawMatch.length,
  };
}

/**
 * Maps a character range onto page rectangles.
 *
 * A match can straddle several runs (and therefore several lines), so each
 * overlapping run contributes a rect covering only its overlapping slice. The
 * horizontal slice is proportional, which is exact for the monospaced advance
 * pdf.js reports per run and close enough for proportional fonts.
 */
export function rectsForCharRange(
  layer: PageTextLayer,
  start: number,
  end: number,
): { x: number; y: number; width: number; height: number }[] {
  const out: { x: number; y: number; width: number; height: number }[] = [];

  for (const run of layer.runs) {
    const runStart = run.charStart;
    const runEnd = run.charStart + run.text.length;
    if (runEnd <= start || runStart >= end) continue;

    const from = Math.max(start, runStart) - runStart;
    const to = Math.min(end, runEnd) - runStart;
    const len = run.text.length || 1;

    const x = run.x + (run.width * from) / len;
    const width = (run.width * (to - from)) / len;
    out.push({ x, y: run.y, width: Math.max(width, 1), height: run.height });
  }

  return mergeAdjacent(out);
}

/** Merges rects that sit on the same line and touch, so highlights look solid. */
function mergeAdjacent(
  rects: { x: number; y: number; width: number; height: number }[],
): { x: number; y: number; width: number; height: number }[] {
  if (rects.length <= 1) return rects;
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: { x: number; y: number; width: number; height: number }[] = [];

  for (const r of sorted) {
    const last = out[out.length - 1];
    const sameLine = last && Math.abs(last.y - r.y) <= Math.min(last.height, r.height) * 0.4;
    const touching = last && r.x <= last.x + last.width + 1.5;
    if (last && sameLine && touching) {
      const right = Math.max(last.x + last.width, r.x + r.width);
      out[out.length - 1] = {
        x: last.x,
        y: Math.min(last.y, r.y),
        width: right - last.x,
        height: Math.max(last.height, r.height),
      };
    } else {
      out.push(r);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Region queries (used by redaction)
// ---------------------------------------------------------------------------

/**
 * Returns the text whose runs fall inside `region`.
 *
 * A run counts as covered when the majority of its area is inside the box, so
 * grazing a neighbouring line does not pull it into the audit summary.
 */
export function textInRegion(layer: PageTextLayer, region: PageRect): string {
  const parts: string[] = [];
  for (const run of layer.runs) {
    const overlapW = Math.min(run.x + run.width, region.x + region.width) - Math.max(run.x, region.x);
    const overlapH = Math.min(run.y + run.height, region.y + region.height) - Math.max(run.y, region.y);
    if (overlapW <= 0 || overlapH <= 0) continue;
    const runArea = Math.max(run.width * run.height, 1e-6);
    if ((overlapW * overlapH) / runArea >= 0.5) parts.push(run.text);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** True when no page in the document yielded any extractable text. */
export function documentHasTextLayer(layers: Iterable<PageTextLayer>): boolean {
  for (const layer of layers) {
    if (!layer.isEmpty) return true;
  }
  return false;
}
