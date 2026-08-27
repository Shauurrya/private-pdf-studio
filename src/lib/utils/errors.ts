/**
 * A small error taxonomy.
 *
 * Every failure that can reach the user goes through `PdfStudioError` so the UI
 * always has three things: a stable code to branch on, a sentence a human can
 * act on, and the original error for the console. pdf.js and pdf-lib both throw
 * bare `Error`s with terse messages ("Invalid PDF structure."), which are not
 * something to put in front of a user unchanged.
 */

export type ErrorCode =
  | 'INVALID_FILE_TYPE'
  | 'FILE_TOO_LARGE'
  | 'EMPTY_FILE'
  | 'UNREADABLE_FILE'
  | 'CORRUPT_PDF'
  | 'PASSWORD_REQUIRED'
  | 'WRONG_PASSWORD'
  | 'ENCRYPTED_UNSUPPORTED'
  | 'NO_PAGES'
  | 'RENDER_FAILED'
  | 'EXPORT_FAILED'
  | 'OUT_OF_MEMORY'
  | 'WORKER_FAILED'
  | 'STORAGE_FAILED'
  | 'STORAGE_QUOTA'
  | 'IMAGE_DECODE_FAILED'
  | 'UNSUPPORTED_IMAGE'
  | 'INVALID_PAGE_RANGE'
  | 'FORM_FLATTEN_FAILED'
  | 'CANCELLED'
  | 'UNKNOWN';

export interface ErrorPresentation {
  readonly title: string;
  readonly description: string;
  /** Short labels for what the user can do next. */
  readonly recovery: readonly string[];
}

const PRESENTATION: Record<ErrorCode, ErrorPresentation> = {
  INVALID_FILE_TYPE: {
    title: 'That file is not a PDF',
    description:
      'The file does not start with a PDF header. It may have been renamed, or it may be a different format entirely.',
    recovery: ['Choose a different file'],
  },
  FILE_TOO_LARGE: {
    title: 'That file is too large',
    description:
      'Everything is processed in your browser, so very large files can exhaust the tab memory before they finish loading.',
    recovery: ['Split the file first', 'Try a desktop browser'],
  },
  EMPTY_FILE: {
    title: 'That file is empty',
    description: 'The selected file contains no data.',
    recovery: ['Choose a different file'],
  },
  UNREADABLE_FILE: {
    title: 'Unable to read that file',
    description:
      'The browser could not read the file from disk. It may have been moved, renamed or deleted since you selected it.',
    recovery: ['Select the file again'],
  },
  CORRUPT_PDF: {
    title: 'Unable to open this PDF',
    description:
      'It may be corrupted, truncated, or use PDF features this viewer does not support.',
    recovery: ['Try another file', 'Re-download the original'],
  },
  PASSWORD_REQUIRED: {
    title: 'This PDF is password protected',
    description: 'Enter the document open password to continue. It is never sent anywhere.',
    recovery: ['Enter password'],
  },
  WRONG_PASSWORD: {
    title: 'Incorrect password',
    description: 'That password did not unlock the document.',
    recovery: ['Try again'],
  },
  ENCRYPTED_UNSUPPORTED: {
    title: 'This PDF uses unsupported encryption',
    description:
      'The document is protected with an encryption scheme this browser build cannot open.',
    recovery: ['Open it in another reader and re-save it'],
  },
  NO_PAGES: {
    title: 'This PDF has no pages',
    description: 'The document loaded, but contains zero pages.',
    recovery: ['Choose a different file'],
  },
  RENDER_FAILED: {
    title: 'A page failed to render',
    description:
      'One page could not be drawn. The rest of the document is still usable and can still be exported.',
    recovery: ['Skip this page', 'Reload the document'],
  },
  EXPORT_FAILED: {
    title: 'Export failed',
    description: 'The PDF could not be generated. Your original file has not been modified.',
    recovery: ['Try again', 'Export fewer pages'],
  },
  OUT_OF_MEMORY: {
    title: 'Ran out of memory',
    description:
      'This document needs more memory than the browser tab allows. Rasterising at a lower DPI, or exporting fewer pages at a time, usually gets it through.',
    recovery: ['Lower the export DPI', 'Export in batches', 'Close other tabs'],
  },
  WORKER_FAILED: {
    title: 'Background processing failed',
    description:
      'The worker that handles PDF parsing stopped responding. Reloading the page restarts it.',
    recovery: ['Reload the page'],
  },
  STORAGE_FAILED: {
    title: 'Local storage unavailable',
    description:
      'Recovery data and saved signatures could not be stored. Private browsing windows often block this.',
    recovery: ['Continue without autosave'],
  },
  STORAGE_QUOTA: {
    title: 'Local storage is full',
    description:
      'There is not enough space left in this browser to keep recovery data for this document.',
    recovery: ['Clear local data', 'Disable autosave'],
  },
  IMAGE_DECODE_FAILED: {
    title: 'Unable to read that image',
    description: 'The image could not be decoded. It may be corrupted or use an unsupported format.',
    recovery: ['Choose a different image'],
  },
  UNSUPPORTED_IMAGE: {
    title: 'Unsupported image format',
    description:
      'PDF can only embed PNG and JPEG directly. Other formats are converted first, and this one could not be converted.',
    recovery: ['Convert to PNG or JPEG'],
  },
  INVALID_PAGE_RANGE: {
    title: 'That page range is not valid',
    description: 'Use formats like 1-5, 1,3,7 or 1-3,8-10, within the document page count.',
    recovery: ['Correct the range'],
  },
  FORM_FLATTEN_FAILED: {
    title: 'Form could not be flattened',
    description:
      'Some form fields use appearance streams that could not be baked into the page. The values were still written into the form.',
    recovery: ['Export without flattening'],
  },
  CANCELLED: {
    title: 'Cancelled',
    description: 'The operation was cancelled.',
    recovery: [],
  },
  UNKNOWN: {
    title: 'Something went wrong',
    description: 'An unexpected error occurred. Your document has not been modified.',
    recovery: ['Try again'],
  },
};

export class PdfStudioError extends Error {
  readonly code: ErrorCode;
  override readonly cause: unknown;
  /** Extra context for the console; never rendered verbatim. */
  readonly detail: string | undefined;

  constructor(code: ErrorCode, options: { detail?: string; cause?: unknown } = {}) {
    const p = PRESENTATION[code];
    super(`${code}: ${p.title}`);
    this.name = 'PdfStudioError';
    this.code = code;
    this.cause = options.cause;
    this.detail = options.detail;
  }

  get presentation(): ErrorPresentation {
    return PRESENTATION[this.code];
  }

  static is(err: unknown): err is PdfStudioError {
    return err instanceof PdfStudioError;
  }
}

export function presentationFor(err: unknown): ErrorPresentation {
  if (PdfStudioError.is(err)) return err.presentation;
  return PRESENTATION[classifyUnknownError(err)];
}

export function errorCodeOf(err: unknown): ErrorCode {
  return PdfStudioError.is(err) ? err.code : classifyUnknownError(err);
}

/**
 * Maps the errors pdf.js and the platform actually throw onto our codes.
 * pdf.js exposes named error classes but they are not re-exported from the ESM
 * entry point in a way that survives bundling, so we match on `name` instead -
 * which is stable across pdf.js releases.
 */
export function classifyUnknownError(err: unknown): ErrorCode {
  if (!err) return 'UNKNOWN';
  const name = typeof err === 'object' && 'name' in err ? String(err.name) : '';
  const message =
    typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err);
  const lower = message.toLowerCase();

  if (name === 'PasswordException' || lower.includes('password')) {
    return lower.includes('incorrect') || lower.includes('invalid') ? 'WRONG_PASSWORD' : 'PASSWORD_REQUIRED';
  }
  if (name === 'InvalidPDFException') return 'CORRUPT_PDF';
  if (name === 'MissingPDFException' || name === 'UnexpectedResponseException') return 'UNREADABLE_FILE';
  if (name === 'AbortError' || lower.includes('aborted') || lower.includes('cancelled')) return 'CANCELLED';
  if (name === 'QuotaExceededError' || lower.includes('quota')) return 'STORAGE_QUOTA';
  if (name === 'NotReadableError') return 'UNREADABLE_FILE';
  if (name === 'RangeError' && lower.includes('array buffer')) return 'OUT_OF_MEMORY';
  if (lower.includes('out of memory') || lower.includes('allocation failed')) return 'OUT_OF_MEMORY';
  if (lower.includes('encrypt')) return 'ENCRYPTED_UNSUPPORTED';
  if (lower.includes('worker')) return 'WORKER_FAILED';
  if (lower.includes('indexeddb') || lower.includes('idb')) return 'STORAGE_FAILED';
  return 'UNKNOWN';
}

/** Wraps an arbitrary throw into a PdfStudioError, preserving the cause. */
export function asStudioError(err: unknown, fallback: ErrorCode = 'UNKNOWN'): PdfStudioError {
  if (PdfStudioError.is(err)) return err;
  const code = classifyUnknownError(err);
  return new PdfStudioError(code === 'UNKNOWN' ? fallback : code, {
    cause: err,
    detail: err instanceof Error ? err.message : String(err),
  });
}

/** Thrown by cancellable operations; distinguished so callers can stay quiet. */
export function isCancellation(err: unknown): boolean {
  return errorCodeOf(err) === 'CANCELLED';
}
