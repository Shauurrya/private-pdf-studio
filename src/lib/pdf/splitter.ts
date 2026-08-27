import { PDFDocument } from 'pdf-lib';
import { type CancellationToken, yieldToMain } from '@/lib/utils/async';
import { PdfStudioError, asStudioError } from '@/lib/utils/errors';
import { withPdfExtension } from '@/lib/utils/files';
import { contiguousRuns, formatPageRange, parsePageRange } from '@/lib/utils/ranges';

/**
 * Splitting.
 *
 * Three shapes of split are supported because they are the three people
 * actually ask for: an explicit range expression, one file per page, and fixed
 * size chunks. All of them go through the same `extractPages` primitive so the
 * page-copying semantics (and therefore the handling of mixed page sizes) are
 * identical.
 */

export type SplitMode = 'ranges' | 'every-page' | 'fixed-size' | 'single-file';

export interface SplitRequest {
  readonly bytes: Uint8Array;
  readonly fileName: string;
  readonly mode: SplitMode;
  /** For 'ranges': the expression the user typed, e.g. "1-3, 8-10". */
  readonly rangeExpression?: string;
  /** For 'fixed-size': pages per output file. */
  readonly chunkSize?: number;
  readonly token?: CancellationToken;
  readonly onProgress?: (done: number, total: number) => void;
}

export interface SplitOutput {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  /** 0-based source page indices this file contains. */
  readonly pageIndices: readonly number[];
  readonly label: string;
}

export async function splitPdf(request: SplitRequest): Promise<SplitOutput[]> {
  const { bytes, fileName, mode, token, onProgress } = request;

  let source: PDFDocument;
  try {
    source = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
  } catch (err) {
    throw asStudioError(err, 'CORRUPT_PDF');
  }

  const pageCount = source.getPageCount();
  if (pageCount === 0) throw new PdfStudioError('NO_PAGES', { detail: fileName });

  const groups = planSplit(mode, pageCount, request);
  const stem = fileName.replace(/\.pdf$/i, '');
  const outputs: SplitOutput[] = [];

  for (let i = 0; i < groups.length; i++) {
    token?.throwIfCancelled();
    const group = groups[i] as number[];
    onProgress?.(i, groups.length);

    const out = await PDFDocument.create();
    const copied = await out.copyPages(source, group);
    for (const page of copied) out.addPage(page);
    out.setProducer('Private PDF Studio');
    out.setModificationDate(new Date());

    const label = formatPageRange(group);
    outputs.push({
      fileName: withPdfExtension(`${stem}-${labelForFileName(group)}`),
      bytes: await out.save({ useObjectStreams: true }),
      pageIndices: group,
      label: `Pages ${label}`,
    });

    await yieldToMain();
  }

  onProgress?.(groups.length, groups.length);
  return outputs;
}

/** Works out the page groups without touching the document - easy to unit test. */
export function planSplit(
  mode: SplitMode,
  pageCount: number,
  request: Pick<SplitRequest, 'rangeExpression' | 'chunkSize'>,
): number[][] {
  switch (mode) {
    case 'every-page':
      return Array.from({ length: pageCount }, (_, i) => [i]);

    case 'fixed-size': {
      const size = Math.max(1, Math.floor(request.chunkSize ?? 1));
      const groups: number[][] = [];
      for (let start = 0; start < pageCount; start += size) {
        groups.push(
          Array.from({ length: Math.min(size, pageCount - start) }, (_, i) => start + i),
        );
      }
      return groups;
    }

    case 'single-file': {
      const parsed = parsePageRange(request.rangeExpression ?? 'all', pageCount);
      return [[...parsed.indices]];
    }

    case 'ranges':
    default: {
      const parsed = parsePageRange(request.rangeExpression ?? 'all', pageCount);
      // Each contiguous run becomes its own file: "1-3, 8-10" yields two files,
      // which is what the notation implies and what people expect.
      const runs = contiguousRuns([...parsed.indices]);
      return runs.length > 0 ? runs : [[...parsed.indices]];
    }
  }
}

function labelForFileName(group: readonly number[]): string {
  const first = group[0];
  const last = group[group.length - 1];
  if (first === undefined || last === undefined) return 'pages';
  return first === last ? `p${first + 1}` : `p${first + 1}-${last + 1}`;
}

/** Preview text for the split dialog, computed without doing any work. */
export function describeSplit(
  mode: SplitMode,
  pageCount: number,
  request: Pick<SplitRequest, 'rangeExpression' | 'chunkSize'>,
): { fileCount: number; pageCount: number; detail: string } | { error: string } {
  try {
    const groups = planSplit(mode, pageCount, request);
    const pages = groups.reduce((sum, g) => sum + g.length, 0);
    const detail = groups
      .slice(0, 4)
      .map((g) => formatPageRange(g))
      .join(' | ');
    return {
      fileCount: groups.length,
      pageCount: pages,
      detail: groups.length > 4 ? `${detail} | ...` : detail,
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Invalid range' };
  }
}
