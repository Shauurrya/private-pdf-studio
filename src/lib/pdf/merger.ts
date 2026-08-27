import { PDFDocument } from 'pdf-lib';
import { type CancellationToken, yieldToMain } from '@/lib/utils/async';
import { PdfStudioError, asStudioError } from '@/lib/utils/errors';
import { sniffType, withPdfExtension } from '@/lib/utils/files';

/**
 * Standalone merge.
 *
 * The editor's own export pipeline already assembles pages from any number of
 * sources, so this exists for the batch tool and the "merge these files"
 * shortcut, where the user wants a merged file without opening an editing
 * session first.
 *
 * `copyPages` preserves each page's media box, crop box and /Rotate, so mixed
 * page sizes and orientations survive a merge intact - a document of A4
 * portrait pages followed by A3 landscape pages comes out exactly that way,
 * rather than being squashed onto a single size.
 */

export interface MergeInput {
  readonly bytes: Uint8Array;
  readonly name: string;
  /** Optional 0-based page subset. Empty or omitted means every page. */
  readonly pageIndices?: readonly number[];
}

export interface MergeOptions {
  readonly token?: CancellationToken;
  readonly onProgress?: (done: number, total: number, currentName: string) => void;
  /** Drop metadata from the inputs and leave the result clean. */
  readonly stripMetadata?: boolean;
  /** Title for the merged document's Info dictionary. */
  readonly title?: string;
}

export interface MergeResult {
  readonly bytes: Uint8Array;
  readonly pageCount: number;
  /** Where each input's pages ended up, for the summary in the UI. */
  readonly segments: readonly { name: string; from: number; to: number }[];
}

export async function mergePdfs(
  inputs: readonly MergeInput[],
  options: MergeOptions = {},
): Promise<MergeResult> {
  if (inputs.length === 0) throw new PdfStudioError('NO_PAGES', { detail: 'Nothing to merge' });

  const { token, onProgress } = options;
  const out = await PDFDocument.create();
  const segments: { name: string; from: number; to: number }[] = [];
  let cursor = 0;

  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i] as MergeInput;
    token?.throwIfCancelled();
    onProgress?.(i, inputs.length, input.name);

    if (sniffType(input.bytes) !== 'pdf') {
      throw new PdfStudioError('INVALID_FILE_TYPE', { detail: input.name });
    }

    let src: PDFDocument;
    try {
      // `updateMetadata: false` stops pdf-lib stamping its own Producer and
      // ModDate onto each source as it is loaded, which would then be the values
      // carried into the merged file.
      src = await PDFDocument.load(input.bytes, {
        updateMetadata: false,
        throwOnInvalidObject: false,
      });
    } catch (err) {
      throw asStudioError(err, 'CORRUPT_PDF');
    }

    const total = src.getPageCount();
    if (total === 0) continue;

    const indices =
      input.pageIndices && input.pageIndices.length > 0
        ? input.pageIndices.filter((n) => n >= 0 && n < total)
        : Array.from({ length: total }, (_, n) => n);
    if (indices.length === 0) continue;

    const copied = await out.copyPages(src, [...indices]);
    for (const page of copied) out.addPage(page);

    segments.push({ name: input.name, from: cursor, to: cursor + copied.length - 1 });
    cursor += copied.length;

    // Merging twenty files is otherwise a single long block on the main thread.
    await yieldToMain();
  }

  if (cursor === 0) throw new PdfStudioError('NO_PAGES', { detail: 'Every input was empty' });

  if (options.title) out.setTitle(options.title);
  if (!options.stripMetadata) out.setProducer('Private PDF Studio');
  out.setModificationDate(new Date());

  onProgress?.(inputs.length, inputs.length, '');

  try {
    const bytes = await out.save({ useObjectStreams: true });
    return { bytes, pageCount: cursor, segments };
  } catch (err) {
    throw asStudioError(err, 'EXPORT_FAILED');
  }
}

/** Default output name: the first input's stem with "-merged" appended. */
export function suggestMergedName(inputs: readonly { name: string }[]): string {
  const first = inputs[0]?.name ?? 'document.pdf';
  const stem = first.replace(/\.pdf$/i, '');
  return withPdfExtension(`${stem}-merged`);
}
