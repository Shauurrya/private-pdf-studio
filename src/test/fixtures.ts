import { inflateSync } from 'node:zlib';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';

/**
 * Test fixtures.
 *
 * Every fixture is generated at run time with pdf-lib rather than checked in as
 * a binary. That keeps the repository free of opaque blobs, makes each
 * fixture's contents self-documenting, and lets a test ask for exactly the
 * shape it needs (a 100-page document, mixed page sizes, a rotated page) without
 * a combinatorial explosion of files.
 */

export interface MakePdfOptions {
  readonly pageCount?: number;
  /** Points. Defaults to A4 portrait. */
  readonly size?: [number, number];
  readonly title?: string;
  readonly author?: string;
  /** Per-page rotation in degrees, cycled if shorter than the page count. */
  readonly rotations?: readonly number[];
  /** Per-page size overrides, cycled if shorter than the page count. */
  readonly sizes?: readonly [number, number][];
  /** Text drawn on each page. `{n}` is replaced with the 1-based page number. */
  readonly text?: string;
  readonly includeMetadata?: boolean;
}

const A4: [number, number] = [595.28, 841.89];

/** A plain text-bearing PDF. */
export async function makePdf(options: MakePdfOptions = {}): Promise<Uint8Array> {
  const {
    pageCount = 1,
    size = A4,
    rotations,
    sizes,
    text = 'Page {n}',
    includeMetadata = true,
  } = options;

  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < pageCount; i++) {
    const pageSize = sizes && sizes.length > 0 ? (sizes[i % sizes.length] as [number, number]) : size;
    const page = doc.addPage(pageSize);
    if (rotations && rotations.length > 0) {
      page.setRotation(degrees(rotations[i % rotations.length] as number));
    }
    page.drawText(text.replace('{n}', String(i + 1)), {
      x: 50,
      y: pageSize[1] - 80,
      size: 18,
      font,
      color: rgb(0, 0, 0),
    });
  }

  if (includeMetadata) {
    if (options.title) doc.setTitle(options.title);
    if (options.author) doc.setAuthor(options.author);
    doc.setSubject('Fixture');
    doc.setKeywords(['fixture', 'test']);
    doc.setCreator('Private PDF Studio test suite');
    doc.setProducer('pdf-lib');
  }

  return doc.save({ useObjectStreams: false });
}

/**
 * A document containing text that a redaction test can look for afterwards.
 * Each secret is placed at a known position so a redaction box can be aimed at
 * it precisely.
 */
export interface SecretPdf {
  readonly bytes: Uint8Array;
  readonly pageSize: { width: number; height: number };
  /** Where each secret sits, in PAGE space (top-left origin, y down). */
  readonly secrets: readonly {
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }[];
}

export async function makeSecretPdf(): Promise<SecretPdf> {
  const width = 612;
  const height = 792;
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([width, height]);

  const lines = ['CONFIDENTIAL NAME', '123456789', 'SECRET INFORMATION'];
  const fontSize = 16;
  const secrets: SecretPdf['secrets'] = lines.map((text, i) => {
    // PAGE space: y grows downward from the top of the page.
    const topY = 100 + i * 40;
    return {
      text,
      x: 60,
      y: topY - fontSize,
      width: font.widthOfTextAtSize(text, fontSize) + 4,
      height: fontSize * 1.4,
    };
  });

  lines.forEach((text, i) => {
    const topY = 100 + i * 40;
    page.drawText(text, {
      x: 60,
      // pdf-lib is y-up: convert the PAGE-space baseline.
      y: height - topY,
      size: fontSize,
      font,
      color: rgb(0, 0, 0),
    });
  });

  page.drawText('This line must survive redaction.', {
    x: 60,
    y: height - 300,
    size: 12,
    font,
    color: rgb(0.2, 0.2, 0.2),
  });

  return {
    bytes: await doc.save({ useObjectStreams: false }),
    pageSize: { width, height },
    secrets,
  };
}

/** A PDF with an AcroForm covering every field type the app supports. */
export async function makeFormPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([612, 792]);
  const form = doc.getForm();

  const name = form.createTextField('applicant.name');
  name.setText('');
  name.addToPage(page, { x: 60, y: 700, width: 240, height: 22 });

  const notes = form.createTextField('applicant.notes');
  notes.enableMultiline();
  notes.addToPage(page, { x: 60, y: 600, width: 240, height: 70 });

  const agree = form.createCheckBox('applicant.agree');
  agree.addToPage(page, { x: 60, y: 560, width: 16, height: 16 });

  const plan = form.createRadioGroup('applicant.plan');
  plan.addOptionToPage('basic', page, { x: 60, y: 520, width: 16, height: 16 });
  plan.addOptionToPage('pro', page, { x: 120, y: 520, width: 16, height: 16 });

  const country = form.createDropdown('applicant.country');
  country.addOptions(['United Kingdom', 'Germany', 'Japan']);
  country.addToPage(page, { x: 60, y: 470, width: 180, height: 22 });

  const langs = form.createOptionList('applicant.languages');
  langs.addOptions(['English', 'German', 'Japanese']);
  langs.addToPage(page, { x: 60, y: 380, width: 180, height: 70 });

  return doc.save({ useObjectStreams: false });
}

/**
 * A PDF with no text layer at all - the shape of a scanned document, used to
 * check that the app says "this looks scanned" rather than "no results".
 */
export async function makeImageOnlyPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([612, 792]);
  // Vector art draws pixels without producing any text objects.
  page.drawRectangle({ x: 100, y: 500, width: 200, height: 120, color: rgb(0.85, 0.85, 0.9) });
  page.drawEllipse({ x: 300, y: 300, xScale: 90, yScale: 60, color: rgb(0.7, 0.75, 0.85) });
  return doc.save({ useObjectStreams: false });
}

/** Bytes that are not a PDF at all. */
export function makeNotAPdf(): Uint8Array {
  return new TextEncoder().encode('This is a plain text file, not a PDF.');
}

/**
 * A PDF whose header is intact but whose body has been truncated. Loaders
 * should reject it rather than producing a half-parsed document.
 */
export async function makeTruncatedPdf(): Promise<Uint8Array> {
  const bytes = await makePdf({ pageCount: 3 });
  return bytes.slice(0, Math.floor(bytes.length * 0.4));
}

/** A minimal 1x1 transparent PNG, for image-embedding tests. */
export function makeTinyPng(): Uint8Array {
  // Generated once and inlined as base64 so the test suite has a known-good
  // PNG without depending on a canvas implementation.
  const base64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Extracts all text from a PDF using pdf-lib-independent parsing, for asserts. */
export async function countPages(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return doc.getPageCount();
}

export async function loadForAssert(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
}

// ---------------------------------------------------------------------------
// Content-stream inspection
// ---------------------------------------------------------------------------

/**
 * Decompresses every stream in a PDF and returns the concatenated bytes as
 * latin1 text.
 *
 * This is how a redaction claim gets tested properly. Searching the raw file
 * proves nothing, because page content is Flate-compressed: a "redacted" string
 * can be absent from the raw bytes and still be one inflate away. This helper
 * does what anyone trying to recover the text would do.
 */
export function decompressStreams(bytes: Uint8Array): string {
  const latin = Buffer.from(bytes).toString('latin1');
  const parts: string[] = [];
  const marker = /stream\r?\n/g;
  let match: RegExpExecArray | null;

  while ((match = marker.exec(latin)) !== null) {
    const start = match.index + match[0].length;
    const end = latin.indexOf('endstream', start);
    if (end === -1) continue;
    const slice = Buffer.from(bytes.subarray(start, end));
    try {
      parts.push(inflateSync(slice).toString('latin1'));
    } catch {
      // Not Flate-encoded (or truncated); the raw bytes are still worth scanning.
      parts.push(slice.toString('latin1'));
    }
  }
  return parts.join('\n');
}

/**
 * True when `text` is recoverable from the document's content streams.
 *
 * Checks both the literal form and the hex form, because pdf-lib writes shown
 * text as a PDF hex string. Missing that second encoding would make every
 * redaction test pass vacuously.
 */
export function textIsRecoverable(bytes: Uint8Array, text: string): boolean {
  const content = decompressStreams(bytes);
  if (content.includes(text)) return true;
  const hex = Buffer.from(text, 'latin1').toString('hex');
  return content.toLowerCase().includes(hex.toLowerCase());
}
