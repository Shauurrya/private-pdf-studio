import type { Rotation, Size } from './geometry';

/** Opaque id of a *source* PDF (one imported file). */
export type SourceId = string & { readonly __brand: 'SourceId' };
/** Opaque id of a page in the working document. */
export type PageId = string & { readonly __brand: 'PageId' };
/** Opaque id of an editor object (text box, image, redaction, ...). */
export type ObjectId = string & { readonly __brand: 'ObjectId' };

/**
 * A PDF file the user imported. Multiple sources exist as soon as the user
 * merges: the working document then interleaves pages from several sources and
 * the exporter copies from each in turn.
 *
 * Note on memory: we deliberately do NOT keep the file bytes in a field here.
 * pdf.js takes ownership of (detaches) any TypedArray handed to `getDocument`,
 * so keeping our own copy would double peak memory on every open. The bytes
 * live in the pdf.js worker and are pulled back on demand via `getData()`.
 * See `src/lib/pdf/loader.ts`.
 */
export interface PdfSource {
  readonly id: SourceId;
  /** Original filename, already sanitised for display and for download. */
  readonly name: string;
  /** Byte length of the original file. */
  readonly byteLength: number;
  readonly pageCount: number;
  /** Effective size of each page in points, after the page's own /Rotate. */
  readonly pageSizes: readonly Size[];
  /** The page's intrinsic /Rotate value, as authored in the file. */
  readonly intrinsicRotations: readonly Rotation[];
  /** SHA-256 of the original bytes; used to dedupe recent documents. */
  readonly fingerprint: string;
  /** PDF spec version string when the header exposes one, e.g. "1.7". */
  readonly pdfVersion: string | null;
  readonly loadedAt: number;
  /** True when the file was opened with a user-supplied password. */
  readonly wasEncrypted: boolean;
}

/**
 * One page of the *working* document. This is an ordering + transform layer on
 * top of the sources; nothing is copied or rewritten until export.
 */
export interface WorkingPage {
  readonly id: PageId;
  /** Which imported file this page came from. Null for inserted blank pages. */
  readonly sourceId: SourceId | null;
  /** 0-based index within that source. -1 for inserted blank pages. */
  readonly sourceIndex: number;
  /** Extra rotation applied by the user, on top of the source's own /Rotate. */
  readonly rotation: Rotation;
  /**
   * Size in points of the page as *displayed at rotation 0*, i.e. already
   * accounting for the source page's intrinsic /Rotate but not `rotation`.
   */
  readonly baseSize: Size;
  /** Set when this page was inserted as a blank, rather than imported. */
  readonly blank: BlankPageSpec | null;
}

export interface BlankPageSpec {
  readonly preset: PagePresetId;
  readonly widthPt: number;
  readonly heightPt: number;
  /** Background fill as #rrggbb. White by default. */
  readonly background: string;
}

export type PagePresetId = 'a4' | 'letter' | 'legal' | 'a3' | 'a5' | 'tabloid' | 'custom';

export interface PagePreset {
  readonly id: PagePresetId;
  readonly label: string;
  /** Portrait dimensions in points. */
  readonly widthPt: number;
  readonly heightPt: number;
}

/** Standard page sizes in PDF points (1pt = 1/72"). */
export const PAGE_PRESETS: readonly PagePreset[] = [
  { id: 'a4', label: 'A4 (210 x 297 mm)', widthPt: 595.28, heightPt: 841.89 },
  { id: 'letter', label: 'Letter (8.5 x 11 in)', widthPt: 612, heightPt: 792 },
  { id: 'legal', label: 'Legal (8.5 x 14 in)', widthPt: 612, heightPt: 1008 },
  { id: 'a3', label: 'A3 (297 x 420 mm)', widthPt: 841.89, heightPt: 1190.55 },
  { id: 'a5', label: 'A5 (148 x 210 mm)', widthPt: 419.53, heightPt: 595.28 },
  { id: 'tabloid', label: 'Tabloid (11 x 17 in)', widthPt: 792, heightPt: 1224 },
] as const;

export type PageOrientation = 'portrait' | 'landscape';

// ---------------------------------------------------------------------------
// Metadata
// ---------------------------------------------------------------------------

export interface PdfMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  /** ISO strings; read-only in the UI but shown in the inspector. */
  readonly creationDate: string | null;
  readonly modificationDate: string | null;
}

export function emptyMetadata(): PdfMetadata {
  return {
    title: '',
    author: '',
    subject: '',
    keywords: '',
    creator: '',
    producer: '',
    creationDate: null,
    modificationDate: null,
  };
}

// ---------------------------------------------------------------------------
// AcroForm fields
// ---------------------------------------------------------------------------

export type FormFieldKind = 'text' | 'checkbox' | 'radio' | 'dropdown' | 'optionlist' | 'button';

export interface FormFieldBase {
  /** Fully-qualified field name as stored in the PDF. */
  readonly name: string;
  readonly kind: FormFieldKind;
  /** 0-based indices of working pages carrying a widget for this field. */
  readonly pageIndices: readonly number[];
  readonly readOnly: boolean;
  readonly required: boolean;
}

export interface TextFormField extends FormFieldBase {
  readonly kind: 'text';
  readonly multiline: boolean;
  readonly maxLength: number | null;
  value: string;
}

export interface CheckboxFormField extends FormFieldBase {
  readonly kind: 'checkbox';
  value: boolean;
}

export interface RadioFormField extends FormFieldBase {
  readonly kind: 'radio';
  readonly options: readonly string[];
  /** Null means "no option selected". */
  value: string | null;
}

export interface DropdownFormField extends FormFieldBase {
  readonly kind: 'dropdown';
  readonly options: readonly string[];
  readonly editable: boolean;
  value: string | null;
}

export interface OptionListFormField extends FormFieldBase {
  readonly kind: 'optionlist';
  readonly options: readonly string[];
  readonly multiSelect: boolean;
  value: readonly string[];
}

/** A push button. Surfaced for completeness but not fillable. */
export interface ButtonFormField extends FormFieldBase {
  readonly kind: 'button';
}

export type FormField =
  | TextFormField
  | CheckboxFormField
  | RadioFormField
  | DropdownFormField
  | OptionListFormField
  | ButtonFormField;

export type FormValues = Record<string, string | boolean | string[] | null>;

// ---------------------------------------------------------------------------
// Text layer (search + redaction targeting)
// ---------------------------------------------------------------------------

/** One text run extracted from a page, already converted into PAGE space. */
export interface TextRun {
  readonly text: string;
  /** Bounding box in PAGE space (points, top-left origin). */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Index of the first character of this run within the page's flat string. */
  readonly charStart: number;
  readonly fontName: string;
  /** True when pdf.js reports this item ends a line. */
  readonly endsLine: boolean;
}

export interface PageTextLayer {
  readonly pageId: PageId;
  /** Concatenated text of the page; indices line up with `runs[].charStart`. */
  readonly text: string;
  readonly runs: readonly TextRun[];
  /**
   * True when the page yielded no extractable text. Almost always means a
   * scanned image; the UI offers the OCR explanation rather than pretending.
   */
  readonly isEmpty: boolean;
}

export interface SearchMatch {
  readonly pageIndex: number;
  readonly pageId: PageId;
  readonly charStart: number;
  readonly charEnd: number;
  /** One rect per line the match spans, in PAGE space. */
  readonly rects: readonly { x: number; y: number; width: number; height: number }[];
  /** Surrounding text for the results list. */
  readonly preview: string;
  readonly previewMatchStart: number;
  readonly previewMatchEnd: number;
}

// ---------------------------------------------------------------------------
// Inspector
// ---------------------------------------------------------------------------

export interface DocumentStats {
  readonly fileName: string;
  readonly fileSize: number;
  readonly pageCount: number;
  readonly sourceCount: number;
  readonly pdfVersion: string | null;
  readonly uniquePageSizes: readonly { widthPt: number; heightPt: number; count: number }[];
  readonly formFieldCount: number;
  readonly hasTextLayer: boolean | null;
  readonly isEncrypted: boolean;
  readonly objectCount: number;
  /** Rough resident-bytes estimate for rendered canvases; not exact. */
  readonly estimatedCanvasBytes: number;
}
