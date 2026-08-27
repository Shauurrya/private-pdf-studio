import { PDFDict, type PDFDocument, PDFName } from 'pdf-lib';
import { type PdfMetadata, emptyMetadata } from '@/types/document';
import type { PDFDocumentProxy } from './pdfjs';
import { readRawInfo } from './loader';

/**
 * Document properties.
 *
 * Reading uses pdf.js (it is already parsing the file and normalises the date
 * formats); writing uses pdf-lib at export time.
 *
 * "Remove metadata" is deliberately thorough. Clearing the visible Info-
 * dictionary fields is the easy half, and on its own it is misleading: most
 * modern PDFs *also* carry an XMP packet in the catalog's /Metadata stream that
 * repeats the title, author and often the full editing history. A cleaner that
 * ignored XMP would leave the identifying data sitting in the file while telling
 * the user it had been removed.
 */

export async function readMetadata(doc: PDFDocumentProxy): Promise<PdfMetadata> {
  const info = await readRawInfo(doc);
  return {
    title: info.Title ?? '',
    author: info.Author ?? '',
    subject: info.Subject ?? '',
    keywords: info.Keywords ?? '',
    creator: info.Creator ?? '',
    producer: info.Producer ?? '',
    creationDate: parsePdfDate(info.CreationDate),
    modificationDate: parsePdfDate(info.ModDate),
  };
}

/**
 * Parses a PDF date string (`D:YYYYMMDDHHmmSSOHH'mm'`) into an ISO string.
 * pdf.js hands these through unmodified, and they are not parseable by `Date`.
 */
export function parsePdfDate(input: string | undefined): string | null {
  if (!input) return null;
  const m = /^D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(input.trim());
  if (!m) return null;
  const [, year, month, day, hour, minute, second] = m;
  const date = new Date(
    Date.UTC(
      Number(year),
      month ? Number(month) - 1 : 0,
      day ? Number(day) : 1,
      hour ? Number(hour) : 0,
      minute ? Number(minute) : 0,
      second ? Number(second) : 0,
    ),
  );
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export interface ApplyMetadataOptions {
  /** Fields to write. Undefined fields are left as they are. */
  readonly values: Partial<Omit<PdfMetadata, 'creationDate' | 'modificationDate'>> | null;
  /** Strip every trace of metadata, including the XMP packet. */
  readonly remove: boolean;
  /** Stamp the app as producer. Off when `remove` is set. */
  readonly stampProducer: boolean;
}

export function applyMetadata(doc: PDFDocument, options: ApplyMetadataOptions): void {
  if (options.remove) {
    stripAllMetadata(doc);
    return;
  }

  const v = options.values;
  if (v) {
    if (v.title !== undefined) doc.setTitle(v.title, { showInWindowTitleBar: true });
    if (v.author !== undefined) doc.setAuthor(v.author);
    if (v.subject !== undefined) doc.setSubject(v.subject);
    if (v.keywords !== undefined) doc.setKeywords(splitKeywords(v.keywords));
    if (v.creator !== undefined) doc.setCreator(v.creator);
    if (v.producer !== undefined) doc.setProducer(v.producer);
  }

  if (options.stampProducer && (!v || v.producer === undefined)) {
    doc.setProducer('Private PDF Studio');
  }
  doc.setModificationDate(new Date());
}

/** Keywords are one string in the UI and an array in the API. */
export function splitKeywords(value: string): string[] {
  return value
    .split(/[,;]/)
    .map((k) => k.trim())
    .filter(Boolean);
}

/**
 * Removes the Info dictionary entries and the XMP metadata stream.
 *
 * Limitations, stated plainly because the UI repeats them: this cannot remove
 * metadata embedded *inside* an image (EXIF in a photo on a page), nor
 * information carried by per-object /PieceInfo entries that some authoring
 * tools attach, nor text that merely happens to identify the author. It removes
 * document-level metadata, which is what the panel claims to do.
 */
export function stripAllMetadata(doc: PDFDocument): void {
  // 1. Info dictionary. Deleting the keys is preferable to setting them to the
  //    empty string, which would leave "Author: <empty>" visible in a reader.
  const infoRef = doc.context.trailerInfo.Info;
  if (infoRef) {
    const info = doc.context.lookupMaybe(infoRef, PDFDict);
    if (info) {
      for (const key of [...info.keys()]) info.delete(key);
    }
  }

  // 2. XMP packet hanging off the catalog.
  doc.catalog.delete(PDFName.of('Metadata'));

  // 3. Anything the same catalog carries that identifies the producing tool.
  doc.catalog.delete(PDFName.of('PieceInfo'));

  // pdf-lib re-adds ModDate/Producer on save unless we own them. Setting the
  // dates to a fixed epoch would itself be a fingerprint, so they are simply
  // left absent.
}

/**
 * Summarises what a "remove metadata" pass would actually discard, so the
 * confirmation dialog can list it rather than asking the user to trust us.
 */
export function summarizeMetadata(meta: PdfMetadata): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  const add = (label: string, value: string | null) => {
    if (value && value.trim()) rows.push({ label, value: value.trim() });
  };
  add('Title', meta.title);
  add('Author', meta.author);
  add('Subject', meta.subject);
  add('Keywords', meta.keywords);
  add('Creator', meta.creator);
  add('Producer', meta.producer);
  add('Created', meta.creationDate ? new Date(meta.creationDate).toLocaleString() : null);
  add('Modified', meta.modificationDate ? new Date(meta.modificationDate).toLocaleString() : null);
  return rows;
}

export function metadataIsEmpty(meta: PdfMetadata): boolean {
  return summarizeMetadata(meta).length === 0;
}

export { emptyMetadata };
