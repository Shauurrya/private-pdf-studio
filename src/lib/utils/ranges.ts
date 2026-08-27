import { PdfStudioError } from './errors';

/**
 * Page-range parsing for the split and export dialogs.
 *
 * Accepts the notations users actually type: "1-5", "1,3,7", "1-3, 8-10",
 * "5-" (to the end), "-3" (from the start) and the keyword "all". Ranges given
 * backwards ("9-4") are normalised rather than rejected, because that is almost
 * always a typo with an obvious intent.
 */

export interface ParsedRange {
  /** 0-based page indices, ascending, de-duplicated. */
  readonly indices: readonly number[];
  /** The ranges as typed, for echoing back in the preview. */
  readonly segments: readonly { from: number; to: number }[];
}

export function parsePageRange(input: string, pageCount: number): ParsedRange {
  if (pageCount <= 0) throw new PdfStudioError('NO_PAGES');

  const trimmed = input.trim();
  if (!trimmed || /^all$/i.test(trimmed)) {
    const indices = Array.from({ length: pageCount }, (_, i) => i);
    return { indices, segments: [{ from: 1, to: pageCount }] };
  }

  // Accept comma, semicolon and whitespace as separators; normalise the various
  // dash characters a word processor might have substituted.
  const normalized = trimmed
    .replace(/[‐-―−]/g, '-')
    .replace(/\s+/g, ' ');
  const parts = normalized.split(/[,;]/).map((p) => p.trim()).filter(Boolean);

  if (parts.length === 0) throw new PdfStudioError('INVALID_PAGE_RANGE', { detail: input });

  const set = new Set<number>();
  const segments: { from: number; to: number }[] = [];

  for (const part of parts) {
    const match = /^(\d+)?\s*-\s*(\d+)?$/.exec(part);
    if (match) {
      const rawFrom = match[1];
      const rawTo = match[2];
      if (rawFrom === undefined && rawTo === undefined) {
        throw new PdfStudioError('INVALID_PAGE_RANGE', { detail: part });
      }
      let from = rawFrom ? Number(rawFrom) : 1;
      let to = rawTo ? Number(rawTo) : pageCount;
      if (from > to) [from, to] = [to, from];
      assertInRange(from, pageCount, part);
      assertInRange(to, pageCount, part);
      segments.push({ from, to });
      for (let p = from; p <= to; p++) set.add(p - 1);
      continue;
    }

    if (/^\d+$/.test(part)) {
      const page = Number(part);
      assertInRange(page, pageCount, part);
      segments.push({ from: page, to: page });
      set.add(page - 1);
      continue;
    }

    throw new PdfStudioError('INVALID_PAGE_RANGE', { detail: part });
  }

  const indices = Array.from(set).sort((a, b) => a - b);
  if (indices.length === 0) throw new PdfStudioError('INVALID_PAGE_RANGE', { detail: input });
  return { indices, segments };
}

function assertInRange(page: number, pageCount: number, detail: string): void {
  if (!Number.isInteger(page) || page < 1 || page > pageCount) {
    throw new PdfStudioError('INVALID_PAGE_RANGE', {
      detail: `"${detail}" is outside 1-${pageCount}`,
    });
  }
}

/** Non-throwing variant for live validation as the user types. */
export function tryParsePageRange(
  input: string,
  pageCount: number,
): { ok: true; value: ParsedRange } | { ok: false; message: string } {
  try {
    return { ok: true, value: parsePageRange(input, pageCount) };
  } catch (err) {
    const message =
      err instanceof PdfStudioError
        ? (err.detail ?? err.presentation.description)
        : 'Enter a range like 1-5, 1,3,7 or 1-3,8-10.';
    return { ok: false, message };
  }
}

/** Renders 0-based indices back into the shortest human notation. */
export function formatPageRange(indices: readonly number[]): string {
  if (indices.length === 0) return '';
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  const out: string[] = [];
  let start = sorted[0] as number;
  let prev = start;

  for (let i = 1; i <= sorted.length; i++) {
    const current = sorted[i];
    if (current !== undefined && current === prev + 1) {
      prev = current;
      continue;
    }
    out.push(start === prev ? `${start + 1}` : `${start + 1}-${prev + 1}`);
    if (current === undefined) break;
    start = current;
    prev = current;
  }
  return out.join(', ');
}

/**
 * Splits indices into contiguous runs. The split dialog uses this to decide how
 * many output files a range expression produces.
 */
export function contiguousRuns(indices: readonly number[]): number[][] {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  const runs: number[][] = [];
  let current: number[] = [];
  for (const idx of sorted) {
    const last = current[current.length - 1];
    if (last === undefined || idx === last + 1) {
      current.push(idx);
    } else {
      runs.push(current);
      current = [idx];
    }
  }
  if (current.length > 0) runs.push(current);
  return runs;
}
