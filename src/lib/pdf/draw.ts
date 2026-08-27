import {
  BlendMode,
  LineCapStyle,
  type PDFDocument,
  type PDFImage,
  type PDFPage,
  degrees,
  rgb,
} from 'pdf-lib';
import type { AssetId, EditorObject, InkObject, MarkupObject, ShapeObject, TextObject } from '@/types/objects';
import type { PageRect, PdfRect } from '@/types/geometry';
import {
  type PdfPageGeometry,
  localTopLeftToPdf,
  objectRotationToPdfDegrees,
  pageRectToPdf,
  rotatedOriginBottomLeft,
  rotatedOriginTopLeft,
} from '@/lib/coordinates';
import { arrowHead, roundedRectPath, strokeToSvgPath } from '@/lib/geometry/paths';
import { toRgb } from '@/lib/utils/color';
import {
  alignOffset,
  getStandardFont,
  measureText,
  sanitizeForStandardFont,
  wrapText,
} from './fonts';

/**
 * Draws editor objects onto pdf-lib pages.
 *
 * Two things make this less trivial than "call drawRectangle":
 *
 *  1. pdf-lib rotates about the *drawing origin*, never about a shape's centre.
 *     Every rotated object therefore needs its origin pre-rotated. The two
 *     helpers that do it (`rotatedOriginBottomLeft` / `rotatedOriginTopLeft`)
 *     live in the coordinates module alongside the derivation.
 *
 *  2. Objects live in PAGE space (top-left origin, y down, post-/Rotate) while
 *     pdf-lib draws in raw media-box space (bottom-left, y up, pre-/Rotate).
 *     `pageRectToPdf` and `objectRotationToPdfDegrees` bridge the two, and
 *     nothing in this file does its own flip arithmetic.
 */

export interface ResolvedAsset {
  readonly bytes: Uint8Array;
  readonly mimeType: 'image/png' | 'image/jpeg';
}

export type AssetResolver = (assetId: AssetId) => Promise<ResolvedAsset | null>;

export interface DrawContext {
  readonly doc: PDFDocument;
  readonly page: PDFPage;
  readonly geom: PdfPageGeometry;
  readonly resolveAsset: AssetResolver;
  /**
   * Per-export cache of embedded images. Placing one signature on twelve pages
   * must embed the bytes once, not twelve times.
   */
  readonly imageCache: Map<AssetId, PDFImage>;
}

export function createImageCache(): Map<AssetId, PDFImage> {
  return new Map();
}

async function embedAsset(ctx: DrawContext, assetId: AssetId): Promise<PDFImage | null> {
  const cached = ctx.imageCache.get(assetId);
  if (cached) return cached;

  const asset = await ctx.resolveAsset(assetId);
  if (!asset) return null;

  const image =
    asset.mimeType === 'image/jpeg'
      ? await ctx.doc.embedJpg(asset.bytes)
      : await ctx.doc.embedPng(asset.bytes);

  ctx.imageCache.set(assetId, image);
  return image;
}

/** Dispatches an object to the right drawing routine. */
export async function drawObject(ctx: DrawContext, obj: EditorObject): Promise<void> {
  switch (obj.kind) {
    case 'text':
      return drawTextObject(ctx, obj);
    case 'image':
    case 'signature':
      return drawRasterObject(ctx, obj);
    case 'shape':
      return drawShapeObject(ctx, obj);
    case 'ink':
      return drawInkObject(ctx, obj);
    case 'markup':
      return drawMarkupObject(ctx, obj);
    case 'note':
      return drawNoteObject(ctx, obj);
    case 'redaction':
      return drawRedactionBox(ctx, obj);
  }
}

function toPdfRect(ctx: DrawContext, rect: PageRect): PdfRect {
  return pageRectToPdf(rect, ctx.geom);
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

async function drawTextObject(ctx: DrawContext, obj: TextObject): Promise<void> {
  const text = obj.text;
  if (!text.trim() && !obj.backgroundColor) return;

  const font = await getStandardFont(ctx.doc, {
    family: obj.fontFamily,
    bold: obj.bold,
    italic: obj.italic,
  });

  const pdfRect = toPdfRect(ctx, obj.rect);
  const angle = objectRotationToPdfDegrees(obj.rotation, ctx.geom);
  const origin = rotatedOriginTopLeft(pdfRect, angle);

  // Background first, so text sits on top of it.
  if (obj.backgroundColor) {
    const bg = toRgb(obj.backgroundColor);
    const bgOrigin = rotatedOriginBottomLeft(pdfRect, angle);
    ctx.page.drawRectangle({
      x: bgOrigin.x,
      y: bgOrigin.y,
      width: pdfRect.width,
      height: pdfRect.height,
      rotate: degrees(angle),
      color: rgb(bg.r, bg.g, bg.b),
      opacity: obj.opacity,
    });
  }

  const innerWidth = Math.max(1, obj.rect.width - obj.padding * 2);
  const lines = wrapText(text, font, obj.fontSize, innerWidth);
  const color = toRgb(obj.color);
  const leading = obj.fontSize * obj.lineHeight;

  // Layout happens in the object's own y-down frame: x rightwards from the
  // padded left edge, y downwards from the padded top edge. Each line's
  // baseline sits at (lineIndex + 1) * leading minus the descender slack, which
  // keeps the first line's cap height just below the top padding.
  const baselineOffset = obj.fontSize * 0.8;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.text.length === 0) continue;

    const localX = obj.padding + alignOffset(obj.align, line.width, innerWidth);
    const localY = obj.padding + i * leading + baselineOffset;

    // Stop drawing once we run past the bottom of the box rather than letting
    // text spill onto the rest of the page.
    if (localY - obj.fontSize > obj.rect.height) break;

    const at = localTopLeftToPdf({ x: localX, y: localY }, origin, angle);
    ctx.page.drawText(sanitizeForStandardFont(line.text), {
      x: at.x,
      y: at.y,
      size: obj.fontSize,
      font,
      color: rgb(color.r, color.g, color.b),
      opacity: obj.opacity,
      rotate: degrees(angle),
    });

    if (obj.underline) {
      // The standard-14 fonts have no underlined variant, so the rule is drawn
      // manually one tenth of an em below the baseline.
      const uy = localY + obj.fontSize * 0.12;
      const from = localTopLeftToPdf({ x: localX, y: uy }, origin, angle);
      const to = localTopLeftToPdf({ x: localX + line.width, y: uy }, origin, angle);
      ctx.page.drawLine({
        start: from,
        end: to,
        thickness: Math.max(0.5, obj.fontSize * 0.055),
        color: rgb(color.r, color.g, color.b),
        opacity: obj.opacity,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Images and signatures
// ---------------------------------------------------------------------------

async function drawRasterObject(
  ctx: DrawContext,
  obj: Extract<EditorObject, { kind: 'image' | 'signature' }>,
): Promise<void> {
  const image = await embedAsset(ctx, obj.assetId);
  if (!image) return;

  const pdfRect = toPdfRect(ctx, obj.rect);
  const angle = objectRotationToPdfDegrees(obj.rotation, ctx.geom);
  const origin = rotatedOriginBottomLeft(pdfRect, angle);

  ctx.page.drawImage(image, {
    x: origin.x,
    y: origin.y,
    width: pdfRect.width,
    height: pdfRect.height,
    rotate: degrees(angle),
    opacity: obj.opacity,
  });
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

function drawShapeObject(ctx: DrawContext, obj: ShapeObject): void {
  const pdfRect = toPdfRect(ctx, obj.rect);
  const angle = objectRotationToPdfDegrees(obj.rotation, ctx.geom);
  const stroke = toRgb(obj.strokeColor);
  const fill = obj.fillColor ? toRgb(obj.fillColor) : null;
  const dash = obj.dash.length > 0 ? [...obj.dash] : undefined;

  if (obj.shape === 'line' || obj.shape === 'arrow') {
    // Endpoints are stored as fractions of the box so resizing scales the line.
    const origin = rotatedOriginTopLeft(pdfRect, angle);
    const from = localTopLeftToPdf(
      { x: obj.from.x * obj.rect.width, y: obj.from.y * obj.rect.height },
      origin,
      angle,
    );
    const to = localTopLeftToPdf(
      { x: obj.to.x * obj.rect.width, y: obj.to.y * obj.rect.height },
      origin,
      angle,
    );

    ctx.page.drawLine({
      start: { x: from.x, y: from.y },
      end: { x: to.x, y: to.y },
      thickness: obj.strokeWidth,
      color: rgb(stroke.r, stroke.g, stroke.b),
      opacity: obj.opacity,
      lineCap: LineCapStyle.Round,
      ...(dash ? { dashArray: dash } : {}),
    });

    if (obj.shape === 'arrow') {
      drawArrowHead(ctx, from, to, obj.strokeWidth, stroke, obj.opacity);
    }
    return;
  }

  if (obj.shape === 'ellipse') {
    // drawEllipse takes the centre, and rotates about it - no origin fix needed.
    ctx.page.drawEllipse({
      x: pdfRect.x + pdfRect.width / 2,
      y: pdfRect.y + pdfRect.height / 2,
      xScale: pdfRect.width / 2,
      yScale: pdfRect.height / 2,
      rotate: degrees(angle),
      ...(fill ? { color: rgb(fill.r, fill.g, fill.b) } : {}),
      opacity: obj.opacity,
      borderColor: rgb(stroke.r, stroke.g, stroke.b),
      borderWidth: obj.strokeWidth,
      borderOpacity: obj.opacity,
      ...(dash ? { borderDashArray: dash } : {}),
    });
    return;
  }

  // Rectangle. pdf-lib's drawRectangle has no corner radius, so a rounded one is
  // emitted as an SVG path in the object's own y-down frame.
  if (obj.cornerRadius > 0) {
    const origin = rotatedOriginTopLeft(pdfRect, angle);
    const path = roundedRectPath(obj.rect.width, obj.rect.height, obj.cornerRadius);
    ctx.page.drawSvgPath(path, {
      x: origin.x,
      y: origin.y,
      rotate: degrees(angle),
      scale: 1,
      ...(fill ? { color: rgb(fill.r, fill.g, fill.b) } : {}),
      opacity: obj.opacity,
      borderColor: rgb(stroke.r, stroke.g, stroke.b),
      borderWidth: obj.strokeWidth,
      borderOpacity: obj.opacity,
      ...(dash ? { borderDashArray: dash } : {}),
    });
    return;
  }

  const origin = rotatedOriginBottomLeft(pdfRect, angle);
  ctx.page.drawRectangle({
    x: origin.x,
    y: origin.y,
    width: pdfRect.width,
    height: pdfRect.height,
    rotate: degrees(angle),
    ...(fill ? { color: rgb(fill.r, fill.g, fill.b) } : {}),
    opacity: obj.opacity,
    borderColor: rgb(stroke.r, stroke.g, stroke.b),
    borderWidth: obj.strokeWidth,
    borderOpacity: obj.opacity,
    ...(dash ? { borderDashArray: dash } : {}),
  });
}

function drawArrowHead(
  ctx: DrawContext,
  from: { x: number; y: number },
  to: { x: number; y: number },
  strokeWidth: number,
  color: { r: number; g: number; b: number },
  opacity: number,
): void {
  // Shared with the on-screen renderer so the head angle and length match.
  const head = arrowHead(from, to, strokeWidth);
  if (!head) return;

  for (const barb of head.barbs) {
    ctx.page.drawLine({
      start: { x: head.tip.x, y: head.tip.y },
      end: { x: barb.x, y: barb.y },
      thickness: strokeWidth,
      color: rgb(color.r, color.g, color.b),
      opacity,
      lineCap: LineCapStyle.Round,
    });
  }
}

// ---------------------------------------------------------------------------
// Freehand ink
// ---------------------------------------------------------------------------

function drawInkObject(ctx: DrawContext, obj: InkObject): void {
  if (obj.strokes.length === 0) return;

  const pdfRect = toPdfRect(ctx, obj.rect);
  const angle = objectRotationToPdfDegrees(obj.rotation, ctx.geom);
  const origin = rotatedOriginTopLeft(pdfRect, angle);
  const color = toRgb(obj.strokeColor);

  // Points are stored normalised to the box; multiplying by the box size here
  // (rather than relying on drawSvgPath's uniform `scale`) is what allows a
  // drawing to be stretched non-uniformly without shearing the stroke width.
  for (const stroke of obj.strokes) {
    if (stroke.points.length === 0) continue;
    const path = strokeToSvgPath(stroke.points, obj.rect.width, obj.rect.height);
    if (!path) continue;

    ctx.page.drawSvgPath(path, {
      x: origin.x,
      y: origin.y,
      scale: 1,
      rotate: degrees(angle),
      borderColor: rgb(color.r, color.g, color.b),
      borderWidth: obj.strokeWidth,
      borderOpacity: obj.opacity,
      borderLineCap: obj.highlighter ? LineCapStyle.Butt : LineCapStyle.Round,
      // Multiply makes overlapping highlighter passes darken the way a real
      // marker does, instead of stacking into an opaque slab.
      ...(obj.highlighter ? { blendMode: BlendMode.Multiply } : {}),
    });
  }
}

// ---------------------------------------------------------------------------
// Text markup
// ---------------------------------------------------------------------------

function drawMarkupObject(ctx: DrawContext, obj: MarkupObject): void {
  const color = toRgb(obj.color);

  for (const quad of obj.quads) {
    const r = toPdfRect(ctx, quad);

    if (obj.markup === 'highlight') {
      ctx.page.drawRectangle({
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        color: rgb(color.r, color.g, color.b),
        opacity: obj.opacity,
        // Without Multiply a highlight hides the text it is meant to emphasise.
        blendMode: BlendMode.Multiply,
      });
      continue;
    }

    const thickness = Math.max(0.6, r.height * 0.07);
    // Underline sits just below the glyph box; strikethrough through its middle.
    const y = obj.markup === 'underline' ? r.y + r.height * 0.06 : r.y + r.height * 0.42;
    ctx.page.drawLine({
      start: { x: r.x, y },
      end: { x: r.x + r.width, y },
      thickness,
      color: rgb(color.r, color.g, color.b),
      opacity: obj.opacity,
    });
  }
}

// ---------------------------------------------------------------------------
// Sticky note
// ---------------------------------------------------------------------------

async function drawNoteObject(
  ctx: DrawContext,
  obj: Extract<EditorObject, { kind: 'note' }>,
): Promise<void> {
  const pdfRect = toPdfRect(ctx, obj.rect);
  const angle = objectRotationToPdfDegrees(obj.rotation, ctx.geom);
  const origin = rotatedOriginBottomLeft(pdfRect, angle);
  const fill = toRgb(obj.color);

  ctx.page.drawRectangle({
    x: origin.x,
    y: origin.y,
    width: pdfRect.width,
    height: pdfRect.height,
    rotate: degrees(angle),
    color: rgb(fill.r, fill.g, fill.b),
    opacity: obj.opacity,
    borderColor: rgb(fill.r * 0.7, fill.g * 0.7, fill.b * 0.7),
    borderWidth: 0.75,
    borderOpacity: obj.opacity,
  });

  if (!obj.text.trim()) return;

  const font = await getStandardFont(ctx.doc, { family: 'helvetica', bold: false, italic: false });
  const fontSize = 9;
  const padding = 6;
  const topLeft = rotatedOriginTopLeft(pdfRect, angle);
  const innerWidth = Math.max(1, obj.rect.width - padding * 2);
  const lines = wrapText(obj.text, font, fontSize, innerWidth);
  const leading = fontSize * 1.25;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.text) continue;
    const localY = padding + i * leading + fontSize * 0.8;
    if (localY > obj.rect.height - padding * 0.5) break;
    const at = localTopLeftToPdf({ x: padding, y: localY }, topLeft, angle);
    ctx.page.drawText(sanitizeForStandardFont(line.text), {
      x: at.x,
      y: at.y,
      size: fontSize,
      font,
      color: rgb(0.1, 0.1, 0.1),
      rotate: degrees(angle),
    });
  }
}

// ---------------------------------------------------------------------------
// Redaction box (the visible part; see redaction.ts for content removal)
// ---------------------------------------------------------------------------

async function drawRedactionBox(
  ctx: DrawContext,
  obj: Extract<EditorObject, { kind: 'redaction' }>,
): Promise<void> {
  const pdfRect = toPdfRect(ctx, obj.rect);
  const angle = objectRotationToPdfDegrees(obj.rotation, ctx.geom);
  const origin = rotatedOriginBottomLeft(pdfRect, angle);
  const fill = toRgb(obj.fillColor, { r: 0, g: 0, b: 0 });

  ctx.page.drawRectangle({
    x: origin.x,
    y: origin.y,
    width: pdfRect.width,
    height: pdfRect.height,
    rotate: degrees(angle),
    color: rgb(fill.r, fill.g, fill.b),
    // A redaction box is always fully opaque, whatever the object's opacity says.
    opacity: 1,
  });

  if (!obj.label.trim()) return;

  const font = await getStandardFont(ctx.doc, { family: 'helvetica', bold: true, italic: false });
  const label = sanitizeForStandardFont(obj.label);
  // Shrink the label to fit rather than letting it spill outside the box.
  let size = Math.min(12, pdfRect.height * 0.55);
  while (size > 3 && measureText(font, label, size) > pdfRect.width * 0.9) size -= 0.5;
  if (size <= 3) return;

  const labelColor = toRgb(obj.labelColor, { r: 1, g: 1, b: 1 });
  const topLeft = rotatedOriginTopLeft(pdfRect, angle);
  const textWidth = measureText(font, label, size);
  const at = localTopLeftToPdf(
    {
      x: (obj.rect.width - textWidth) / 2,
      y: obj.rect.height / 2 + size * 0.35,
    },
    topLeft,
    angle,
  );

  ctx.page.drawText(label, {
    x: at.x,
    y: at.y,
    size,
    font,
    color: rgb(labelColor.r, labelColor.g, labelColor.b),
    rotate: degrees(angle),
  });
}
