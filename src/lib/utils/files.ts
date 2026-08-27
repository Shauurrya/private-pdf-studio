import { PdfStudioError } from './errors';

/**
 * File intake validation.
 *
 * The rule the app follows is: never trust the extension, and never trust the
 * browser-reported MIME type either - both are attacker-controlled metadata.
 * The only thing worth trusting is the first few bytes of the file, so every
 * import sniffs the magic number before the bytes reach pdf.js or an <img>.
 */

/** 512 MB. Past this a browser tab reliably dies while parsing. */
export const MAX_PDF_BYTES = 512 * 1024 * 1024;
/** Above this we warn but still proceed. */
export const LARGE_PDF_WARN_BYTES = 80 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;

export const PDF_ACCEPT = 'application/pdf,.pdf';
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

export type SniffedType = 'pdf' | 'png' | 'jpeg' | 'webp' | 'gif' | 'unknown';

/**
 * Identifies a file from its leading bytes.
 *
 * PDFs are allowed a little slack: the spec requires `%PDF-` at byte 0, but
 * real-world files (especially ones that went through a mail gateway) sometimes
 * carry junk in front of the header. Acrobat tolerates a header anywhere in the
 * first 1024 bytes, and so do we - anything beyond that is treated as not a PDF.
 */
export function sniffType(bytes: Uint8Array): SniffedType {
  if (bytes.length >= 8) {
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return 'png';
    }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (bytes.length >= 12) {
    const riff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
    const webp = bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    if (riff && webp) return 'webp';
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'gif';
  }
  if (findPdfHeaderOffset(bytes) >= 0) return 'pdf';
  return 'unknown';
}

/** Byte offset of the `%PDF-` header within the first 1KB, or -1. */
export function findPdfHeaderOffset(bytes: Uint8Array): number {
  const limit = Math.min(bytes.length - PDF_MAGIC.length, 1024);
  outer: for (let i = 0; i <= limit; i++) {
    for (let j = 0; j < PDF_MAGIC.length; j++) {
      if (bytes[i + j] !== PDF_MAGIC[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/** Reads the `%PDF-x.y` version string, if the header is present. */
export function readPdfVersion(bytes: Uint8Array): string | null {
  const at = findPdfHeaderOffset(bytes);
  if (at < 0) return null;
  let out = '';
  for (let i = at + PDF_MAGIC.length; i < Math.min(at + PDF_MAGIC.length + 4, bytes.length); i++) {
    const ch = String.fromCharCode(bytes[i] ?? 0);
    if (!/[0-9.]/.test(ch)) break;
    out += ch;
  }
  return out || null;
}

async function readHead(file: File, length = 4096): Promise<Uint8Array> {
  try {
    const slice = file.slice(0, Math.min(length, file.size));
    return new Uint8Array(await slice.arrayBuffer());
  } catch (cause) {
    throw new PdfStudioError('UNREADABLE_FILE', { cause, detail: file.name });
  }
}

export interface ValidatedPdfFile {
  readonly file: File;
  readonly isLarge: boolean;
  readonly pdfVersion: string | null;
}

/** Throws a `PdfStudioError` if `file` is not an acceptable PDF. */
export async function validatePdfFile(file: File): Promise<ValidatedPdfFile> {
  if (file.size === 0) throw new PdfStudioError('EMPTY_FILE', { detail: file.name });
  if (file.size > MAX_PDF_BYTES) {
    throw new PdfStudioError('FILE_TOO_LARGE', {
      detail: `${file.name} is ${formatBytes(file.size)}; the limit is ${formatBytes(MAX_PDF_BYTES)}`,
    });
  }
  const head = await readHead(file);
  if (sniffType(head) !== 'pdf') {
    throw new PdfStudioError('INVALID_FILE_TYPE', { detail: file.name });
  }
  return {
    file,
    isLarge: file.size > LARGE_PDF_WARN_BYTES,
    pdfVersion: readPdfVersion(head),
  };
}

export interface ValidatedImageFile {
  readonly file: File;
  readonly type: 'png' | 'jpeg' | 'webp';
}

export async function validateImageFile(file: File): Promise<ValidatedImageFile> {
  if (file.size === 0) throw new PdfStudioError('EMPTY_FILE', { detail: file.name });
  if (file.size > MAX_IMAGE_BYTES) {
    throw new PdfStudioError('FILE_TOO_LARGE', {
      detail: `${file.name} is ${formatBytes(file.size)}; the image limit is ${formatBytes(MAX_IMAGE_BYTES)}`,
    });
  }
  const head = await readHead(file, 32);
  const type = sniffType(head);
  if (type !== 'png' && type !== 'jpeg' && type !== 'webp') {
    throw new PdfStudioError('UNSUPPORTED_IMAGE', { detail: `${file.name} (${type})` });
  }
  return { file, type };
}

/** Reads a whole file into memory, mapping read failures onto our taxonomy. */
export async function readFileBytes(file: File): Promise<Uint8Array> {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch (cause) {
    const name = cause instanceof Error ? cause.name : '';
    if (name === 'NotReadableError') {
      throw new PdfStudioError('UNREADABLE_FILE', { cause, detail: file.name });
    }
    throw new PdfStudioError('OUT_OF_MEMORY', { cause, detail: file.name });
  }
}

// ---------------------------------------------------------------------------
// Filenames
// ---------------------------------------------------------------------------

// Characters no mainstream filesystem accepts. Spaces and hyphens are
// deliberately preserved - "Q3 report-final.pdf" should survive unchanged.
const ILLEGAL_FILENAME = /[<>:"/\\|?*]/g;

/** Strips C0/C1 control codes without embedding any in this source file. */
function stripControlChars(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) continue;
    out += ch;
  }
  return out;
}
// Reserved device names on Windows. Writing "CON.pdf" fails, silently on some
// shells, so they get a suffix.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Makes a string safe to use as a download filename on Windows, macOS and
 * Android. Never returns an empty string.
 */
export function sanitizeFileName(input: string, fallback = 'document'): string {
  let name = stripControlChars(input.normalize('NFC')).replace(ILLEGAL_FILENAME, '_').trim();
  // Strip leading dots so the file is not hidden, and trailing dots/spaces which
  // Windows silently drops.
  name = name.replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (WINDOWS_RESERVED.test(stripExtension(name))) name = `_${name}`;
  if (!name) name = fallback;
  // 255 bytes is the common filesystem limit; leave room for ".pdf".
  if (name.length > 200) {
    const ext = extensionOf(name);
    name = `${stripExtension(name).slice(0, 200 - ext.length)}${ext}`;
  }
  return name;
}

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i) : '';
}

export function stripExtension(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name;
}

/** Ensures the name ends in `.pdf` exactly once. */
export function withPdfExtension(name: string): string {
  const safe = sanitizeFileName(name);
  return /\.pdf$/i.test(safe) ? safe : `${safe}.pdf`;
}

/** "report.pdf" + "-edited" -> "report-edited.pdf" */
export function suffixFileName(name: string, suffix: string): string {
  return withPdfExtension(`${stripExtension(sanitizeFileName(name))}${suffix}`);
}

// ---------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------

/**
 * Triggers a local download of a blob.
 *
 * The object URL is revoked on the next task rather than immediately: Firefox
 * and older WebKit abort the download if the URL disappears in the same tick as
 * the click. Not revoking at all is the classic leak that keeps a 200 MB blob
 * alive for the lifetime of the tab.
 */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeFileName(fileName);
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

// ---------------------------------------------------------------------------
// Formatting (kept here so file-size strings are consistent everywhere)
// ---------------------------------------------------------------------------

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '-';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** i;
  return `${i === 0 ? value : value.toFixed(decimals)} ${units[i]}`;
}

/** Extracts droppable files from a DataTransfer, including directory entries. */
export function filesFromDataTransfer(dt: DataTransfer): File[] {
  if (dt.items && dt.items.length > 0) {
    const out: File[] = [];
    for (const item of Array.from(dt.items)) {
      if (item.kind !== 'file') continue;
      const file = item.getAsFile();
      if (file) out.push(file);
    }
    if (out.length > 0) return out;
  }
  return Array.from(dt.files ?? []);
}
