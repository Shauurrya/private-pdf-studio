/**
 * The single source of truth for coordinate conversion.
 *
 * Four spaces are in play (see `src/types/geometry.ts` for the full definition):
 *
 *   SCREEN  CSS px, origin at the top-left of the *scroll container*.
 *   CANVAS  Device px inside a page's canvas backing store.
 *   PAGE    PDF points, top-left origin, y down, at user rotation 0.
 *   PDF     PDF user space: points, bottom-left origin, y up, unrotated media box.
 *
 * Two independent rotations exist and are easy to conflate, so they are named
 * apart throughout this file:
 *
 *   intrinsicRotation  the page's own /Rotate entry, as authored in the file.
 *                      pdf.js already accounts for it when it reports a page's
 *                      size, so PAGE space sits *after* it.
 *
 *   layout.rotation    extra rotation the user applied in the organiser. It is
 *                      NOT baked into PAGE space: at export we simply write
 *                      /Rotate = intrinsic + user, which rotates the original
 *                      content and our drawn objects together. That is why
 *                      rotating a page also rotates its annotations, for free.
 *
 * Consequently `pageToPdf` depends only on the intrinsic rotation, while
 * `pageToScreen` depends only on the user rotation.
 */

import {
  type PageRect,
  type PagePoint,
  type PdfPoint,
  type PdfRect,
  type Point,
  type Rect,
  type Rotation,
  type ScreenPoint,
  type ScreenRect,
  type Size,
  type CanvasPoint,
  clamp,
  isQuarterTurn,
} from '@/types/geometry';

// ---------------------------------------------------------------------------
// Descriptors
// ---------------------------------------------------------------------------

/** Everything needed to place a page on screen. */
export interface PageLayout {
  /** Page size in points at user rotation 0 (already post-/Rotate). */
  readonly baseSize: Size;
  /** Extra rotation applied by the user. */
  readonly rotation: Rotation;
  /** CSS pixels per PDF point. 1.0 means 72dpi, i.e. "actual size" at 96dpi/0.75. */
  readonly scale: number;
  /** devicePixelRatio used for the canvas backing store. */
  readonly dpr: number;
  /** Top-left corner of the page box inside the scroll container, in CSS px. */
  readonly offset: ScreenPoint;
}

/** The physical geometry of the underlying PDF page, as pdf-lib sees it. */
export interface PdfPageGeometry {
  /** Unrotated MediaBox size in points. */
  readonly mediaBox: Size;
  /** The page's authored /Rotate. */
  readonly intrinsicRotation: Rotation;
}

export function createPageLayout(init: Partial<PageLayout> & Pick<PageLayout, 'baseSize'>): PageLayout {
  return {
    baseSize: init.baseSize,
    rotation: init.rotation ?? 0,
    scale: init.scale ?? 1,
    dpr: init.dpr ?? 1,
    offset: init.offset ?? { x: 0, y: 0 },
  };
}

// ---------------------------------------------------------------------------
// Derived sizes
// ---------------------------------------------------------------------------

/** Page size in points as displayed, i.e. after the user rotation. */
export function displaySizePt(layout: Pick<PageLayout, 'baseSize' | 'rotation'>): Size {
  const { baseSize, rotation } = layout;
  return isQuarterTurn(rotation)
    ? { width: baseSize.height, height: baseSize.width }
    : { width: baseSize.width, height: baseSize.height };
}

/** Page box size in CSS pixels. */
export function displaySizeCss(layout: PageLayout): Size {
  const pt = displaySizePt(layout);
  return { width: pt.width * layout.scale, height: pt.height * layout.scale };
}

/**
 * Canvas backing-store size in device pixels. Rounded, because a fractional
 * backing store produces a blurry page and a 1px seam at the bottom edge.
 */
export function canvasSizePx(layout: PageLayout): Size {
  const css = displaySizeCss(layout);
  return {
    width: Math.max(1, Math.round(css.width * layout.dpr)),
    height: Math.max(1, Math.round(css.height * layout.dpr)),
  };
}

/** Size in points of the underlying page as the *viewer* will display it. */
export function effectiveDisplaySizePt(geom: PdfPageGeometry): Size {
  return isQuarterTurn(geom.intrinsicRotation)
    ? { width: geom.mediaBox.height, height: geom.mediaBox.width }
    : { width: geom.mediaBox.width, height: geom.mediaBox.height };
}

// ---------------------------------------------------------------------------
// PAGE <-> DISPLAY (user rotation)
// ---------------------------------------------------------------------------
//
// Derivation, treating both spaces as top-left-origin y-down images. Rotating an
// image of size (w, h) clockwise by 90 sends a pixel at (x, y) to (h - y, x) in
// a destination of size (h, w). 180 sends it to (w - x, h - y). 270 sends it to
// (y, w - x) in a destination of size (h, w).

/** PAGE space -> displayed (rotated) space, both in points, top-left origin. */
export function pageToDisplay(p: PagePoint, layout: Pick<PageLayout, 'baseSize' | 'rotation'>): Point<'page'> {
  const { width: bw, height: bh } = layout.baseSize;
  switch (layout.rotation) {
    case 0:
      return { x: p.x, y: p.y };
    case 90:
      return { x: bh - p.y, y: p.x };
    case 180:
      return { x: bw - p.x, y: bh - p.y };
    case 270:
      return { x: p.y, y: bw - p.x };
  }
}

/** Displayed (rotated) space -> PAGE space. */
export function displayToPage(d: Point<'page'>, layout: Pick<PageLayout, 'baseSize' | 'rotation'>): PagePoint {
  const { width: bw, height: bh } = layout.baseSize;
  switch (layout.rotation) {
    case 0:
      return { x: d.x, y: d.y };
    case 90:
      return { x: d.y, y: bh - d.x };
    case 180:
      return { x: bw - d.x, y: bh - d.y };
    case 270:
      return { x: bw - d.y, y: d.x };
  }
}

// ---------------------------------------------------------------------------
// SCREEN <-> PAGE
// ---------------------------------------------------------------------------

/**
 * Container-relative CSS pixels -> PAGE space.
 * Pass `offset: {x:0, y:0}` in the layout when your point is already relative to
 * the page element itself (the common case inside a page component).
 */
export function screenToPage(p: ScreenPoint, layout: PageLayout): PagePoint {
  const local = {
    x: (p.x - layout.offset.x) / layout.scale,
    y: (p.y - layout.offset.y) / layout.scale,
  };
  return displayToPage(local, layout);
}

/** PAGE space -> container-relative CSS pixels. */
export function pageToScreen(p: PagePoint, layout: PageLayout): ScreenPoint {
  const d = pageToDisplay(p, layout);
  return {
    x: d.x * layout.scale + layout.offset.x,
    y: d.y * layout.scale + layout.offset.y,
  };
}

// ---------------------------------------------------------------------------
// PAGE <-> CANVAS
// ---------------------------------------------------------------------------

export function pageToCanvas(p: PagePoint, layout: PageLayout): CanvasPoint {
  const d = pageToDisplay(p, layout);
  const k = layout.scale * layout.dpr;
  return { x: d.x * k, y: d.y * k };
}

export function canvasToPage(p: CanvasPoint, layout: PageLayout): PagePoint {
  const k = layout.scale * layout.dpr;
  return displayToPage({ x: p.x / k, y: p.y / k }, layout);
}

// ---------------------------------------------------------------------------
// PAGE <-> PDF (intrinsic rotation + y flip)
// ---------------------------------------------------------------------------
//
// PAGE space is post-/Rotate, top-left origin, y down, size = displayed size.
// PDF space is the raw media box, bottom-left origin, y up.
//
// With W,H the *unrotated* media box and R the intrinsic rotation:
//   R=0    (px, py) = (dx,      H - dy)
//   R=90   (px, py) = (dy,      dx)
//   R=180  (px, py) = (W - dx,  dy)
//   R=270  (px, py) = (W - dy,  H - dx)
//
// Sanity check for R=90 with W=100, H=200 (so PAGE space is 200 x 100):
// the displayed top-left (0,0) maps to (0,0), the unrotated bottom-left - which
// is exactly the corner that a 90-degree clockwise turn brings to the top-left.

export function pageToPdf(p: PagePoint, geom: PdfPageGeometry): PdfPoint {
  const { width: W, height: H } = geom.mediaBox;
  switch (geom.intrinsicRotation) {
    case 0:
      return { x: p.x, y: H - p.y };
    case 90:
      return { x: p.y, y: p.x };
    case 180:
      return { x: W - p.x, y: p.y };
    case 270:
      return { x: W - p.y, y: H - p.x };
  }
}

export function pdfToPage(p: PdfPoint, geom: PdfPageGeometry): PagePoint {
  const { width: W, height: H } = geom.mediaBox;
  switch (geom.intrinsicRotation) {
    case 0:
      return { x: p.x, y: H - p.y };
    case 90:
      return { x: p.y, y: p.x };
    case 180:
      return { x: W - p.x, y: p.y };
    case 270:
      return { x: H - p.y, y: W - p.x };
  }
}

// ---------------------------------------------------------------------------
// SCREEN <-> PDF (the composed conversions the tools actually call)
// ---------------------------------------------------------------------------

export function screenToPdf(p: ScreenPoint, layout: PageLayout, geom: PdfPageGeometry): PdfPoint {
  return pageToPdf(screenToPage(p, layout), geom);
}

export function pdfToScreen(p: PdfPoint, layout: PageLayout, geom: PdfPageGeometry): ScreenPoint {
  return pageToScreen(pdfToPage(p, geom), layout);
}

// ---------------------------------------------------------------------------
// Rectangle conversions
// ---------------------------------------------------------------------------
//
// Under a quarter turn a rect's corners swap roles, so every rect conversion
// goes through two opposite corners and re-normalises. Doing it any other way
// silently produces negative widths on rotated pages.

function rectFromTwo<S extends 'screen' | 'page' | 'pdf' | 'canvas'>(
  a: Point<S>,
  b: Point<S>,
): Rect<S> {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

export function pageRectToScreen(r: PageRect, layout: PageLayout): ScreenRect {
  return rectFromTwo(
    pageToScreen({ x: r.x, y: r.y }, layout),
    pageToScreen({ x: r.x + r.width, y: r.y + r.height }, layout),
  );
}

export function screenRectToPage(r: ScreenRect, layout: PageLayout): PageRect {
  return rectFromTwo(
    screenToPage({ x: r.x, y: r.y }, layout),
    screenToPage({ x: r.x + r.width, y: r.y + r.height }, layout),
  );
}

export function pageRectToPdf(r: PageRect, geom: PdfPageGeometry): PdfRect {
  return rectFromTwo(
    pageToPdf({ x: r.x, y: r.y }, geom),
    pageToPdf({ x: r.x + r.width, y: r.y + r.height }, geom),
  );
}

export function pdfRectToPage(r: PdfRect, geom: PdfPageGeometry): PageRect {
  return rectFromTwo(
    pdfToPage({ x: r.x, y: r.y }, geom),
    pdfToPage({ x: r.x + r.width, y: r.y + r.height }, geom),
  );
}

export function screenRectToPdf(r: ScreenRect, layout: PageLayout, geom: PdfPageGeometry): PdfRect {
  return pageRectToPdf(screenRectToPage(r, layout), geom);
}

export function pdfRectToScreen(r: PdfRect, layout: PageLayout, geom: PdfPageGeometry): ScreenRect {
  return pageRectToScreen(pdfRectToPage(r, geom), layout);
}

// ---------------------------------------------------------------------------
// Rotation of a drawn object, expressed in the destination space
// ---------------------------------------------------------------------------

/**
 * Converts an object's rotation into the angle pdf-lib should be given.
 *
 * Derivation. Objects store a rotation in PAGE space: clockwise, y down, as the
 * user sees it. pdf-lib angles are counter-clockwise in a y-up space, so a
 * PDF angle `t` renders as a visual *clockwise* rotation of `-t`. On top of that
 * the viewer applies the page's /Rotate, a further `R` degrees clockwise.
 *
 *     net visual clockwise = -t + R      and we want it to equal objectRotation
 *     =>  t = R - objectRotation
 *
 * Check: with R = 0 an object at 30 degrees clockwise gives t = -30, i.e. 30
 * degrees clockwise in PDF terms. With R = 90 an unrotated object gives t = 90,
 * which the viewer's own 90-degree clockwise turn cancels back to upright.
 */
export function objectRotationToPdfDegrees(
  objectRotation: number,
  geom: PdfPageGeometry,
): number {
  const value = geom.intrinsicRotation - objectRotation;
  return ((value % 360) + 360) % 360;
}

/**
 * Origin to hand pdf-lib for content authored in a y-UP local frame whose own
 * origin is the bottom-left of `r`, when the whole thing should end up rotated
 * by `degrees` about the rect's centre.
 *
 * pdf-lib rotates about the drawing origin, not the centre, so the origin has to
 * be pre-rotated: origin = centre + R(t) . (-w/2, -h/2).
 * Applies to drawRectangle, drawEllipse and drawImage.
 */
export function rotatedOriginBottomLeft(r: PdfRect, degrees: number): { x: number; y: number } {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  const dx = -r.width / 2;
  const dy = -r.height / 2;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/**
 * Origin to hand pdf-lib for content authored in a y-DOWN local frame whose own
 * origin is the TOP-left of `r` - the frame `drawSvgPath` establishes, and the
 * natural frame for laying out lines of text.
 *
 * origin = centre + R(t) . (-w/2, +h/2)
 */
export function rotatedOriginTopLeft(r: PdfRect, degrees: number): { x: number; y: number } {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  const dx = -r.width / 2;
  const dy = r.height / 2;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/**
 * Maps a point from the y-DOWN local frame described above into PDF space.
 * Used to place each line of a text block inside a rotated box.
 */
export function localTopLeftToPdf(
  local: { x: number; y: number },
  origin: { x: number; y: number },
  degrees: number,
): PdfPoint {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lx = local.x;
  const ly = -local.y;
  return { x: origin.x + lx * cos - ly * sin, y: origin.y + lx * sin + ly * cos };
}

// ---------------------------------------------------------------------------
// Fit / zoom helpers
// ---------------------------------------------------------------------------

export interface FitOptions {
  /** Available viewport in CSS pixels. */
  readonly viewport: Size;
  /** Padding to leave around the page, in CSS pixels. */
  readonly padding: number;
  readonly minZoom: number;
  readonly maxZoom: number;
}

/** Scale that makes the page exactly fill the viewport width. */
export function fitWidthScale(
  page: Pick<PageLayout, 'baseSize' | 'rotation'>,
  { viewport, padding, minZoom, maxZoom }: FitOptions,
): number {
  const pt = displaySizePt(page);
  if (pt.width <= 0) return 1;
  return clamp((viewport.width - padding * 2) / pt.width, minZoom, maxZoom);
}

/** Scale that makes the whole page visible. */
export function fitPageScale(
  page: Pick<PageLayout, 'baseSize' | 'rotation'>,
  { viewport, padding, minZoom, maxZoom }: FitOptions,
): number {
  const pt = displaySizePt(page);
  if (pt.width <= 0 || pt.height <= 0) return 1;
  const sx = (viewport.width - padding * 2) / pt.width;
  const sy = (viewport.height - padding * 2) / pt.height;
  return clamp(Math.min(sx, sy), minZoom, maxZoom);
}

/**
 * CSS px per point at "actual size". A CSS pixel is 1/96", a PDF point is 1/72",
 * so 100% zoom means 96/72 CSS px per point.
 */
export const CSS_PX_PER_POINT = 96 / 72;

/** Converts a user-facing zoom percentage into a layout scale. */
export function zoomToScale(zoom: number): number {
  return zoom * CSS_PX_PER_POINT;
}

export function scaleToZoom(scale: number): number {
  return scale / CSS_PX_PER_POINT;
}

/** Points per pixel at a given raster DPI - used by the redaction rasteriser. */
export function dpiToScale(dpi: number): number {
  return dpi / 72;
}
