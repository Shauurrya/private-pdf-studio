/**
 * Geometry primitives and the four coordinate spaces used by the editor.
 *
 * Every space is a *branded* type. That is deliberate: the single most common
 * class of bug in a PDF editor is silently passing a screen-pixel point where a
 * PDF point was expected. The brands turn that into a compile error instead of a
 * subtly misplaced signature.
 *
 *   SCREEN  CSS pixels, origin at the top-left of the page's rendered box.
 *           Affected by zoom and scrolling. What a PointerEvent gives you.
 *
 *   CANVAS  Device pixels inside a page's canvas backing store.
 *           = CSS px x devicePixelRatio x zoom. What ctx.drawImage() wants.
 *
 *   PAGE    PDF points (1/72 inch), origin at the TOP-LEFT of the page *as
 *           displayed* (i.e. after the page's own /Rotate and any user
 *           rotation), y increasing downwards. Zoom independent.
 *           >>> This is the space every editor object is stored in. <<<
 *
 *   PDF     PDF user space: points, origin at the BOTTOM-LEFT of the page's
 *           unrotated media box, y increasing upwards. What pdf-lib wants.
 *
 * The conversion helpers live in `src/lib/coordinates`. Nothing outside that
 * module should ever perform its own flip/rotate arithmetic.
 */

declare const spaceBrand: unique symbol;

export type CoordinateSpace = 'screen' | 'canvas' | 'page' | 'pdf';

/** A 2D point tagged with the coordinate space it belongs to. */
export interface Point<S extends CoordinateSpace = CoordinateSpace> {
  readonly x: number;
  readonly y: number;
  /** Phantom field. Never present at runtime; exists only to brand the type. */
  readonly [spaceBrand]?: S;
}

/** An axis-aligned rectangle tagged with its coordinate space. */
export interface Rect<S extends CoordinateSpace = CoordinateSpace> {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly [spaceBrand]?: S;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export type ScreenPoint = Point<'screen'>;
export type CanvasPoint = Point<'canvas'>;
export type PagePoint = Point<'page'>;
export type PdfPoint = Point<'pdf'>;

export type ScreenRect = Rect<'screen'>;
export type CanvasRect = Rect<'canvas'>;
export type PageRect = Rect<'page'>;
export type PdfRect = Rect<'pdf'>;

/** Clockwise rotation in degrees. PDF only permits multiples of 90. */
export type Rotation = 0 | 90 | 180 | 270;

export const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270] as const;

/** Snaps and wraps any degree value into the 0/90/180/270 domain. */
export function normalizeRotation(degrees: number): Rotation {
  const snapped = Math.round(degrees / 90) * 90;
  const wrapped = ((snapped % 360) + 360) % 360;
  return wrapped as Rotation;
}

export function addRotation(a: Rotation, b: number): Rotation {
  return normalizeRotation(a + b);
}

/** True when the rotation swaps the page's width and height. */
export function isQuarterTurn(rotation: Rotation): boolean {
  return rotation === 90 || rotation === 270;
}

// ---------------------------------------------------------------------------
// Constructors - the only sanctioned way to mint a branded value.
// ---------------------------------------------------------------------------

export function point<S extends CoordinateSpace>(x: number, y: number): Point<S> {
  return { x, y };
}

export function rect<S extends CoordinateSpace>(
  x: number,
  y: number,
  width: number,
  height: number,
): Rect<S> {
  return { x, y, width, height };
}

// ---------------------------------------------------------------------------
// Space-agnostic rectangle maths.
// ---------------------------------------------------------------------------

/** Builds a rect from two opposite corners, normalising a negative drag. */
export function rectFromCorners<S extends CoordinateSpace>(a: Point<S>, b: Point<S>): Rect<S> {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** Guarantees non-negative width/height by moving the origin. */
export function normalizeRect<S extends CoordinateSpace>(r: Rect<S>): Rect<S> {
  return {
    x: r.width < 0 ? r.x + r.width : r.x,
    y: r.height < 0 ? r.y + r.height : r.y,
    width: Math.abs(r.width),
    height: Math.abs(r.height),
  };
}

export function rectCenter<S extends CoordinateSpace>(r: Rect<S>): Point<S> {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

export function rectRight<S extends CoordinateSpace>(r: Rect<S>): number {
  return r.x + r.width;
}

export function rectBottom<S extends CoordinateSpace>(r: Rect<S>): number {
  return r.y + r.height;
}

export function rectContainsPoint<S extends CoordinateSpace>(r: Rect<S>, p: Point<S>): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

export function rectsIntersect<S extends CoordinateSpace>(a: Rect<S>, b: Rect<S>): boolean {
  return !(
    a.x + a.width < b.x ||
    b.x + b.width < a.x ||
    a.y + a.height < b.y ||
    b.y + b.height < a.y
  );
}

/** True when `inner` lies entirely within `outer`. */
export function rectContainsRect<S extends CoordinateSpace>(outer: Rect<S>, inner: Rect<S>): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** Area of the overlap between two rects; 0 when they do not intersect. */
export function intersectionArea<S extends CoordinateSpace>(a: Rect<S>, b: Rect<S>): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Smallest rect covering every input. Returns null for an empty list. */
export function unionRects<S extends CoordinateSpace>(rects: readonly Rect<S>[]): Rect<S> | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    const n = normalizeRect(r);
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Grows (or, with a negative amount, shrinks) a rect on all four sides. */
export function inflateRect<S extends CoordinateSpace>(r: Rect<S>, amount: number): Rect<S> {
  return {
    x: r.x - amount,
    y: r.y - amount,
    width: r.width + amount * 2,
    height: r.height + amount * 2,
  };
}

/** Clamps a rect so it stays fully inside `bounds` without resizing it. */
export function clampRectInside<S extends CoordinateSpace>(r: Rect<S>, bounds: Size): Rect<S> {
  const width = Math.min(r.width, bounds.width);
  const height = Math.min(r.height, bounds.height);
  return {
    x: clamp(r.x, 0, Math.max(0, bounds.width - width)),
    y: clamp(r.y, 0, Math.max(0, bounds.height - height)),
    width,
    height,
  };
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Rounds to `decimals` places - keeps serialized editor state compact. */
export function round(value: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Rotates `p` around `origin` by `degrees` clockwise in a y-down space. */
export function rotatePointAround<S extends CoordinateSpace>(
  p: Point<S>,
  origin: Point<S>,
  degrees: number,
): Point<S> {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos,
  };
}

/**
 * Axis-aligned bounding box of a rect that has been rotated about its own
 * centre. Used for hit-testing rotated objects and for "fit selection" framing.
 */
export function rotatedBounds<S extends CoordinateSpace>(r: Rect<S>, degrees: number): Rect<S> {
  if (degrees % 360 === 0) return normalizeRect(r);
  const c = rectCenter(r);
  const corners: Point<S>[] = [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height },
  ];
  const rotated = corners.map((corner) => rotatePointAround(corner, c, degrees));
  const xs = rotated.map((p) => p.x);
  const ys = rotated.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

/**
 * Inverse of the rotation a rotated object applies: converts a point given in
 * the object's *unrotated* local frame into the parent space, and vice versa.
 * Used by resize handles so dragging a handle on a rotated box feels correct.
 */
export function toLocalSpace<S extends CoordinateSpace>(
  p: Point<S>,
  box: Rect<S>,
  degrees: number,
): Point<S> {
  return rotatePointAround(p, rectCenter(box), -degrees);
}
