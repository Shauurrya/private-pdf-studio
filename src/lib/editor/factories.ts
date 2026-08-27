import type { PageId } from '@/types/document';
import type { PageRect } from '@/types/geometry';
import type { ToolSettings } from '@/types/editor';
import type {
  AssetId,
  EditorObject,
  ImageObject,
  InkObject,
  MarkupObject,
  NoteObject,
  RedactionObject,
  ShapeObject,
  SignatureObject,
  TextObject,
} from '@/types/objects';
import { newObjectId } from '@/lib/utils/id';

/**
 * Object constructors.
 *
 * Every new object is built here so defaults live in one place and the tool
 * settings are applied consistently, whether an object arrives from a drag, a
 * paste, a dialog or a keyboard command.
 */

function base(pageId: PageId, rect: PageRect) {
  return {
    id: newObjectId(),
    pageId,
    rect,
    rotation: 0,
    opacity: 1,
    locked: false,
    createdAt: Date.now(),
  };
}

export function createTextObject(
  pageId: PageId,
  rect: PageRect,
  settings: ToolSettings['text'],
  text = '',
): TextObject {
  return {
    ...base(pageId, rect),
    kind: 'text',
    text,
    fontFamily: settings.fontFamily,
    fontSize: settings.fontSize,
    bold: settings.bold,
    italic: settings.italic,
    underline: settings.underline,
    align: settings.align,
    color: settings.color,
    lineHeight: settings.lineHeight,
    backgroundColor: settings.backgroundColor,
    padding: 4,
    autoHeight: true,
  };
}

/** Default box for a click-to-place text box, sized for one comfortable line. */
export function defaultTextRect(at: { x: number; y: number }, fontSize: number): PageRect {
  const width = Math.max(120, fontSize * 12);
  const height = fontSize * 1.6 + 8;
  return { x: at.x, y: at.y - height / 2, width, height };
}

export function createShapeObject(
  pageId: PageId,
  rect: PageRect,
  settings: ToolSettings['shape'],
  endpoints?: { from: { x: number; y: number }; to: { x: number; y: number } },
): ShapeObject {
  return {
    ...base(pageId, rect),
    kind: 'shape',
    shape: settings.shape,
    strokeColor: settings.strokeColor,
    strokeWidth: settings.strokeWidth,
    fillColor: settings.fillColor,
    dash: [...settings.dash],
    cornerRadius: settings.cornerRadius,
    // Normalised endpoints default to the box diagonal, which is what a drag
    // from one corner to the other describes.
    from: endpoints?.from ?? { x: 0, y: 0 },
    to: endpoints?.to ?? { x: 1, y: 1 },
  };
}

export function createInkObject(
  pageId: PageId,
  rect: PageRect,
  points: readonly { x: number; y: number }[],
  settings: ToolSettings['draw'],
): InkObject {
  return {
    ...base(pageId, rect),
    kind: 'ink',
    strokes: [{ points: [...points] }],
    strokeColor: settings.color,
    strokeWidth: settings.strokeWidth,
    highlighter: settings.highlighter,
    opacity: settings.highlighter ? 0.4 : 1,
  };
}

export function createMarkupObject(
  pageId: PageId,
  quads: readonly PageRect[],
  settings: ToolSettings['markup'],
  text: string,
): MarkupObject | null {
  const bounds = unionOf(quads);
  if (!bounds) return null;
  return {
    ...base(pageId, bounds),
    kind: 'markup',
    markup: settings.markup,
    color: settings.color,
    quads: [...quads],
    text,
    // A highlight has to let the text through; a rule does not.
    opacity: settings.markup === 'highlight' ? 0.45 : 1,
  };
}

export function createNoteObject(
  pageId: PageId,
  at: { x: number; y: number },
  settings: ToolSettings['note'],
): NoteObject {
  const width = 160;
  const height = 96;
  return {
    ...base(pageId, { x: at.x, y: at.y, width, height }),
    kind: 'note',
    text: '',
    color: settings.color,
    author: '',
  };
}

export function createRedactionObject(
  pageId: PageId,
  rect: PageRect,
  settings: ToolSettings['redact'],
  coveredText: string,
): RedactionObject {
  return {
    ...base(pageId, rect),
    kind: 'redaction',
    mode: settings.mode,
    fillColor: settings.fillColor,
    label: settings.label,
    labelColor: '#ffffff',
    coveredText,
  };
}

export interface PlacedRaster {
  readonly assetId: AssetId;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
}

/**
 * Places an image so it fits comfortably on the page without distortion.
 * Sized to a fraction of the page rather than to its pixel dimensions, because
 * a phone photo's intrinsic size has nothing to do with how big it should be on
 * an A4 sheet.
 */
export function createImageObject(
  pageId: PageId,
  raster: PlacedRaster,
  pageSize: { width: number; height: number },
  at?: { x: number; y: number },
): ImageObject {
  const rect = fitRasterRect(raster, pageSize, at);
  return {
    ...base(pageId, rect),
    kind: 'image',
    assetId: raster.assetId,
    naturalWidth: raster.naturalWidth,
    naturalHeight: raster.naturalHeight,
    crop: null,
  };
}

export function createSignatureObject(
  pageId: PageId,
  raster: PlacedRaster,
  pageSize: { width: number; height: number },
  color: string,
  at?: { x: number; y: number },
): SignatureObject {
  // A signature is placed smaller than a general image: roughly the width of a
  // signature line rather than a third of the page.
  const rect = fitRasterRect(raster, pageSize, at, 0.28);
  return {
    ...base(pageId, rect),
    kind: 'signature',
    assetId: raster.assetId,
    naturalWidth: raster.naturalWidth,
    naturalHeight: raster.naturalHeight,
    color,
  };
}

function fitRasterRect(
  raster: PlacedRaster,
  pageSize: { width: number; height: number },
  at: { x: number; y: number } | undefined,
  widthFraction = 0.4,
): PageRect {
  const aspect = raster.naturalHeight / Math.max(1, raster.naturalWidth);
  let width = pageSize.width * widthFraction;
  let height = width * aspect;

  // Never taller than half the page, however extreme the aspect ratio.
  const maxHeight = pageSize.height * 0.5;
  if (height > maxHeight) {
    height = maxHeight;
    width = height / Math.max(aspect, 1e-6);
  }

  const center = at ?? { x: pageSize.width / 2, y: pageSize.height / 2 };
  return {
    x: clampTo(center.x - width / 2, 0, pageSize.width - width),
    y: clampTo(center.y - height / 2, 0, pageSize.height - height),
    width,
    height,
  };
}

function clampTo(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function unionOf(rects: readonly PageRect[]): PageRect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Converts absolute page points into the 0..1 fractions ink strokes store. */
export function normalizePoints(
  points: readonly { x: number; y: number }[],
  bounds: PageRect,
): { x: number; y: number }[] {
  const w = Math.max(bounds.width, 1e-6);
  const h = Math.max(bounds.height, 1e-6);
  return points.map((p) => ({ x: (p.x - bounds.x) / w, y: (p.y - bounds.y) / h }));
}

/** Bounding box of a freehand stroke, padded for the stroke width. */
export function strokeBounds(
  points: readonly { x: number; y: number }[],
  strokeWidth: number,
): PageRect | null {
  if (points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const pad = strokeWidth;
  return {
    x: minX - pad,
    y: minY - pad,
    // A perfectly straight stroke has zero extent on one axis, which would make
    // the normalised coordinates divide by zero.
    width: Math.max(maxX - minX + pad * 2, strokeWidth * 2),
    height: Math.max(maxY - minY + pad * 2, strokeWidth * 2),
  };
}

export function isObjectOnPage(object: EditorObject, pageId: PageId): boolean {
  return object.pageId === pageId;
}
