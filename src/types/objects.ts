import type { ObjectId, PageId } from './document';
import type { PageRect } from './geometry';

/**
 * The editor object model.
 *
 * Everything the user draws on top of a PDF is one of these. Objects are stored
 * in PAGE space (PDF points, top-left origin, y down) so they are independent of
 * zoom, device pixel ratio and scroll position - only the export pipeline and
 * the renderer ever convert them.
 *
 * Objects are plain serialisable data: no class instances, no functions, no
 * ArrayBuffers. That is what makes undo/redo cheap (see `src/store/history.ts`)
 * and lets the whole editor state round-trip through IndexedDB for crash
 * recovery. Binary payloads (images, signatures) are referenced by an
 * `AssetId` and stored once in the asset store, never inlined here.
 */

export type AssetId = string & { readonly __brand: 'AssetId' };

export type ObjectKind =
  | 'text'
  | 'image'
  | 'signature'
  | 'shape'
  | 'ink'
  | 'markup'
  | 'note'
  | 'redaction';

export interface BaseObject {
  readonly id: ObjectId;
  readonly pageId: PageId;
  readonly kind: ObjectKind;
  /** Bounding box in PAGE space. Always axis-aligned *before* `rotation`. */
  readonly rect: PageRect;
  /** Free rotation about the box centre, clockwise degrees. */
  readonly rotation: number;
  /** 0 (invisible) .. 1 (opaque). */
  readonly opacity: number;
  /** Locked objects are skipped by hit-testing and marquee selection. */
  readonly locked: boolean;
  readonly createdAt: number;
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/**
 * Only the PDF standard-14 font families are offered. They are guaranteed to be
 * present in every conforming reader and require no font file to be embedded,
 * which keeps exports small and - more importantly - keeps the app fully
 * offline. Arbitrary font embedding is a documented non-goal; see README.
 */
export type FontFamily = 'helvetica' | 'times' | 'courier';

export type TextAlign = 'left' | 'center' | 'right';

export interface TextObject extends BaseObject {
  readonly kind: 'text';
  readonly text: string;
  readonly fontFamily: FontFamily;
  /** Size in points. */
  readonly fontSize: number;
  readonly bold: boolean;
  readonly italic: boolean;
  /**
   * Underline is drawn by the exporter as a rule beneath each line, because the
   * standard-14 fonts carry no underline variant.
   */
  readonly underline: boolean;
  readonly align: TextAlign;
  /** #rrggbb */
  readonly color: string;
  /** Multiplier applied to fontSize. 1.2 is the default leading. */
  readonly lineHeight: number;
  /** #rrggbb, or null for a transparent box. */
  readonly backgroundColor: string | null;
  /** Padding inside the box, in points. */
  readonly padding: number;
  /**
   * When true the box height follows the wrapped text instead of being fixed by
   * the user. Set false as soon as the user drags a vertical resize handle.
   */
  readonly autoHeight: boolean;
}

// ---------------------------------------------------------------------------
// Raster: images and signatures
// ---------------------------------------------------------------------------

export type ImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp';

export interface ImageObject extends BaseObject {
  readonly kind: 'image';
  readonly assetId: AssetId;
  /** Intrinsic pixel size, used to preserve aspect ratio on resize. */
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  /**
   * Crop expressed as fractions of the natural size (0..1). Applied before the
   * image is placed into `rect`.
   */
  readonly crop: { x: number; y: number; width: number; height: number } | null;
}

export interface SignatureObject extends BaseObject {
  readonly kind: 'signature';
  readonly assetId: AssetId;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  /** Ink colour chosen when the signature was drawn; kept for the UI badge. */
  readonly color: string;
}

// ---------------------------------------------------------------------------
// Vector shapes
// ---------------------------------------------------------------------------

export type ShapeKind = 'rectangle' | 'ellipse' | 'line' | 'arrow';

export interface ShapeObject extends BaseObject {
  readonly kind: 'shape';
  readonly shape: ShapeKind;
  /** #rrggbb */
  readonly strokeColor: string;
  /** Stroke width in points. */
  readonly strokeWidth: number;
  /** #rrggbb, or null for no fill. Ignored by 'line' and 'arrow'. */
  readonly fillColor: string | null;
  /** Dash pattern in points; empty array means a solid stroke. */
  readonly dash: readonly number[];
  /**
   * For 'line' and 'arrow', the two endpoints as fractions of `rect` (0..1).
   * Keeping them normalised means resizing the box just scales the line.
   */
  readonly from: { x: number; y: number };
  readonly to: { x: number; y: number };
  readonly cornerRadius: number;
}

// ---------------------------------------------------------------------------
// Freehand ink
// ---------------------------------------------------------------------------

/** A single pen stroke. Coordinates are fractions of the parent rect (0..1). */
export interface InkStroke {
  readonly points: readonly { x: number; y: number }[];
}

export interface InkObject extends BaseObject {
  readonly kind: 'ink';
  readonly strokes: readonly InkStroke[];
  readonly strokeColor: string;
  readonly strokeWidth: number;
  /** Highlighter mode: multiply blending and a squarer cap. */
  readonly highlighter: boolean;
}

// ---------------------------------------------------------------------------
// Text markup (highlight / underline / strikethrough)
// ---------------------------------------------------------------------------

export type MarkupKind = 'highlight' | 'underline' | 'strikethrough';

export interface MarkupObject extends BaseObject {
  readonly kind: 'markup';
  readonly markup: MarkupKind;
  readonly color: string;
  /**
   * One rect per covered line, in PAGE space. `rect` is their union and is what
   * selection/rotation act on; `quads` is what gets drawn.
   */
  readonly quads: readonly PageRect[];
  /** The text under the markup, kept so the annotation carries useful content. */
  readonly text: string;
}

// ---------------------------------------------------------------------------
// Sticky note
// ---------------------------------------------------------------------------

export interface NoteObject extends BaseObject {
  readonly kind: 'note';
  readonly text: string;
  readonly color: string;
  readonly author: string;
}

// ---------------------------------------------------------------------------
// Redaction
// ---------------------------------------------------------------------------

/**
 * Two genuinely different operations, deliberately not conflated:
 *
 *  - 'cover'  draws an opaque rectangle. The underlying text is still in the
 *             file and can be selected, copied and searched. This is what most
 *             "redaction" tools actually do. We label it honestly.
 *
 *  - 'remove' rasterises the whole page: the page is rendered to a bitmap with
 *             the redacted regions painted out, and the original content stream
 *             (and therefore its text, fonts and vectors) is discarded and
 *             replaced by that bitmap. Text extraction on the exported page
 *             returns nothing at all.
 *
 * The trade-offs of each are spelled out in `src/lib/pdf/redaction.ts` and in
 * the UI at the point of use.
 */
export type RedactionMode = 'cover' | 'remove';

export interface RedactionObject extends BaseObject {
  readonly kind: 'redaction';
  readonly mode: RedactionMode;
  /** Fill colour of the redaction box. #rrggbb */
  readonly fillColor: string;
  /** Optional label drawn over the box, e.g. "REDACTED". */
  readonly label: string;
  readonly labelColor: string;
  /** Text captured from the text layer under the box, for the audit summary. */
  readonly coveredText: string;
}

// ---------------------------------------------------------------------------
// Union + guards
// ---------------------------------------------------------------------------

export type EditorObject =
  | TextObject
  | ImageObject
  | SignatureObject
  | ShapeObject
  | InkObject
  | MarkupObject
  | NoteObject
  | RedactionObject;

export type EditorObjectPatch = Partial<Omit<EditorObject, 'id' | 'kind' | 'pageId'>> &
  Record<string, unknown>;

export function isTextObject(o: EditorObject): o is TextObject {
  return o.kind === 'text';
}
export function isImageObject(o: EditorObject): o is ImageObject {
  return o.kind === 'image';
}
export function isSignatureObject(o: EditorObject): o is SignatureObject {
  return o.kind === 'signature';
}
export function isShapeObject(o: EditorObject): o is ShapeObject {
  return o.kind === 'shape';
}
export function isInkObject(o: EditorObject): o is InkObject {
  return o.kind === 'ink';
}
export function isMarkupObject(o: EditorObject): o is MarkupObject {
  return o.kind === 'markup';
}
export function isNoteObject(o: EditorObject): o is NoteObject {
  return o.kind === 'note';
}
export function isRedactionObject(o: EditorObject): o is RedactionObject {
  return o.kind === 'redaction';
}

/** Objects backed by a binary asset. */
export function isRasterObject(o: EditorObject): o is ImageObject | SignatureObject {
  return o.kind === 'image' || o.kind === 'signature';
}

/** Objects whose aspect ratio should be locked while resizing by default. */
export function preservesAspectRatio(o: EditorObject): boolean {
  return o.kind === 'image' || o.kind === 'signature';
}

/** Human-readable label used in the layers list and in undo descriptions. */
export function describeObject(o: EditorObject): string {
  switch (o.kind) {
    case 'text':
      return o.text.trim().slice(0, 32) || 'Text';
    case 'image':
      return 'Image';
    case 'signature':
      return 'Signature';
    case 'shape':
      return o.shape.charAt(0).toUpperCase() + o.shape.slice(1);
    case 'ink':
      return o.highlighter ? 'Highlighter' : 'Drawing';
    case 'markup':
      return o.markup.charAt(0).toUpperCase() + o.markup.slice(1);
    case 'note':
      return o.text.trim().slice(0, 32) || 'Note';
    case 'redaction':
      return o.mode === 'remove' ? 'Redaction (permanent)' : 'Redaction (cover)';
  }
}

// ---------------------------------------------------------------------------
// Watermark - a document-level setting, not a per-page object
// ---------------------------------------------------------------------------

export type WatermarkPosition =
  | 'center'
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface TextWatermark {
  readonly type: 'text';
  readonly text: string;
  readonly fontFamily: FontFamily;
  readonly fontSize: number;
  readonly bold: boolean;
  readonly color: string;
  readonly opacity: number;
  readonly rotation: number;
  readonly position: WatermarkPosition;
  /** When true the mark is tiled across the whole page. */
  readonly tile: boolean;
  /** Gap between tiles in points. */
  readonly tileGap: number;
}

export interface ImageWatermark {
  readonly type: 'image';
  readonly assetId: AssetId;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  /** Width as a fraction of page width (0..1). */
  readonly scale: number;
  readonly opacity: number;
  readonly rotation: number;
  readonly position: WatermarkPosition;
  readonly tile: boolean;
  readonly tileGap: number;
}

export type Watermark = TextWatermark | ImageWatermark;

export interface WatermarkSettings {
  readonly enabled: boolean;
  readonly watermark: Watermark | null;
  /** Empty = every page. Otherwise a list of 0-based working page indices. */
  readonly pageIndices: readonly number[];
  /** Draw above page content (true) or beneath it (false). */
  readonly onTop: boolean;
}

export function defaultTextWatermark(): TextWatermark {
  return {
    type: 'text',
    text: 'CONFIDENTIAL',
    fontFamily: 'helvetica',
    fontSize: 48,
    bold: true,
    color: '#ef4444',
    opacity: 0.18,
    rotation: -45,
    position: 'center',
    tile: false,
    tileGap: 48,
  };
}
