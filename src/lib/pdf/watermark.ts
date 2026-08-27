import {
  PDFContentStream,
  type PDFDocument,
  type PDFImage,
  type PDFName,
  type PDFPage,
  degrees,
  drawImage as drawImageOperators,
  drawText as drawTextOperators,
  rgb,
} from 'pdf-lib';
import type { AssetId, ImageWatermark, TextWatermark, Watermark, WatermarkPosition, WatermarkSettings } from '@/types/objects';
import type { PageRect } from '@/types/geometry';
import {
  type PdfPageGeometry,
  localTopLeftToPdf,
  objectRotationToPdfDegrees,
  pageRectToPdf,
  rotatedOriginBottomLeft,
  rotatedOriginTopLeft,
} from '@/lib/coordinates';
import { toRgb } from '@/lib/utils/color';
import type { AssetResolver } from './draw';
import { getStandardFont, measureText, sanitizeForStandardFont } from './fonts';

/**
 * Watermarking.
 *
 * Placement is computed in PAGE space (top-left origin, points) and converted
 * once, so a watermark lands in the same visual place regardless of the page's
 * /Rotate - which is the whole reason the coordinates module exists.
 *
 * The interesting part is `onTop: false`. pdf-lib's drawing methods append to
 * the page's content stream, so anything they draw is necessarily *over* the
 * existing content. To put a mark underneath it, the operators are built with
 * pdf-lib's own operator builders, packed into a separate content stream, and
 * spliced in front of the page's existing streams with `wrapContentStreams`.
 * That keeps the page's real content intact - unlike the common workaround of
 * flattening the page into a Form XObject, which would silently destroy its
 * links and form fields.
 */

export interface WatermarkContext {
  readonly doc: PDFDocument;
  readonly page: PDFPage;
  readonly geom: PdfPageGeometry;
  /** Page size in PAGE space (points, post-/Rotate, pre-user-rotation). */
  readonly baseSize: { width: number; height: number };
  readonly resolveAsset: AssetResolver;
  readonly imageCache: Map<AssetId, PDFImage>;
}

export async function applyWatermark(
  ctx: WatermarkContext,
  settings: WatermarkSettings,
): Promise<void> {
  if (!settings.enabled || !settings.watermark) return;
  const mark = settings.watermark;
  return mark.type === 'text' ? applyTextWatermark(ctx, mark, settings.onTop) : applyImageWatermark(ctx, mark, settings.onTop);
}

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

/**
 * Where a mark of the given size sits on the page.
 *
 * Tiling ignores `position` by design: a tiled mark covers the page, so an
 * anchor would only shift the phase of the grid. The grid is inset by half a
 * cell so the pattern reads as deliberate rather than clipped at the edges.
 */
function placements(
  page: { width: number; height: number },
  markWidth: number,
  markHeight: number,
  position: WatermarkPosition,
  tile: boolean,
  tileGap: number,
): PageRect[] {
  if (!tile) {
    return [{ ...anchorPoint(page, markWidth, markHeight, position), width: markWidth, height: markHeight }];
  }

  const stepX = Math.max(markWidth + tileGap, 24);
  const stepY = Math.max(markHeight + tileGap, 24);
  const cols = Math.ceil(page.width / stepX) + 1;
  const rows = Math.ceil(page.height / stepY) + 1;

  const out: PageRect[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      out.push({
        x: c * stepX - stepX / 2,
        y: r * stepY - stepY / 2,
        width: markWidth,
        height: markHeight,
      });
    }
  }
  return out;
}

function anchorPoint(
  page: { width: number; height: number },
  w: number,
  h: number,
  position: WatermarkPosition,
): { x: number; y: number } {
  const margin = 28;
  const left = margin;
  const centerX = (page.width - w) / 2;
  const right = page.width - w - margin;
  const top = margin;
  const middleY = (page.height - h) / 2;
  const bottom = page.height - h - margin;

  switch (position) {
    case 'top-left':
      return { x: left, y: top };
    case 'top-center':
      return { x: centerX, y: top };
    case 'top-right':
      return { x: right, y: top };
    case 'middle-left':
      return { x: left, y: middleY };
    case 'middle-right':
      return { x: right, y: middleY };
    case 'bottom-left':
      return { x: left, y: bottom };
    case 'bottom-center':
      return { x: centerX, y: bottom };
    case 'bottom-right':
      return { x: right, y: bottom };
    case 'center':
    default:
      return { x: centerX, y: middleY };
  }
}

// ---------------------------------------------------------------------------
// Text watermark
// ---------------------------------------------------------------------------

async function applyTextWatermark(
  ctx: WatermarkContext,
  mark: TextWatermark,
  onTop: boolean,
): Promise<void> {
  const text = sanitizeForStandardFont(mark.text);
  if (!text.trim()) return;

  const font = await getStandardFont(ctx.doc, {
    family: mark.fontFamily,
    bold: mark.bold,
    italic: false,
  });

  const width = measureText(font, text, mark.fontSize);
  const height = mark.fontSize * 1.1;
  const rects = placements(ctx.baseSize, width, height, mark.position, mark.tile, mark.tileGap);
  const angle = objectRotationToPdfDegrees(mark.rotation, ctx.geom);
  const color = toRgb(mark.color, { r: 0.5, g: 0.5, b: 0.5 });

  // Baseline sits 80% down the notional line box, matching the text tool.
  const baselineY = mark.fontSize * 0.8;

  if (onTop) {
    for (const rect of rects) {
      const pdfRect = pageRectToPdf(rect, ctx.geom);
      const origin = rotatedOriginTopLeft(pdfRect, angle);
      const at = localTopLeftToPdf({ x: 0, y: baselineY }, origin, angle);
      ctx.page.drawText(text, {
        x: at.x,
        y: at.y,
        size: mark.fontSize,
        font,
        color: rgb(color.r, color.g, color.b),
        opacity: mark.opacity,
        rotate: degrees(angle),
      });
    }
    return;
  }

  const fontName = ctx.page.node.newFontDictionary('WMF', font.ref);
  const gsName = newOpacityState(ctx, mark.opacity);
  const encoded = font.encodeText(text);
  const operators = rects.flatMap((rect) => {
    const pdfRect = pageRectToPdf(rect, ctx.geom);
    const origin = rotatedOriginTopLeft(pdfRect, angle);
    const at = localTopLeftToPdf({ x: 0, y: baselineY }, origin, angle);
    return drawTextOperators(encoded, {
      x: at.x,
      y: at.y,
      font: fontName,
      size: mark.fontSize,
      color: rgb(color.r, color.g, color.b),
      rotate: degrees(angle),
      xSkew: degrees(0),
      ySkew: degrees(0),
      graphicsState: gsName,
    });
  });

  prependOperators(ctx, operators, () => {
    // Fallback: if the content streams cannot be spliced, draw over the top
    // rather than silently omitting the watermark.
    for (const rect of rects) {
      const pdfRect = pageRectToPdf(rect, ctx.geom);
      const origin = rotatedOriginTopLeft(pdfRect, angle);
      const at = localTopLeftToPdf({ x: 0, y: baselineY }, origin, angle);
      ctx.page.drawText(text, {
        x: at.x,
        y: at.y,
        size: mark.fontSize,
        font,
        color: rgb(color.r, color.g, color.b),
        opacity: mark.opacity,
        rotate: degrees(angle),
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Image watermark
// ---------------------------------------------------------------------------

async function applyImageWatermark(
  ctx: WatermarkContext,
  mark: ImageWatermark,
  onTop: boolean,
): Promise<void> {
  let image = ctx.imageCache.get(mark.assetId);
  if (!image) {
    const asset = await ctx.resolveAsset(mark.assetId);
    if (!asset) return;
    image =
      asset.mimeType === 'image/jpeg'
        ? await ctx.doc.embedJpg(asset.bytes)
        : await ctx.doc.embedPng(asset.bytes);
    ctx.imageCache.set(mark.assetId, image);
  }

  const width = Math.max(1, ctx.baseSize.width * mark.scale);
  const aspect = mark.naturalHeight / Math.max(1, mark.naturalWidth);
  const height = width * aspect;

  const rects = placements(ctx.baseSize, width, height, mark.position, mark.tile, mark.tileGap);
  const angle = objectRotationToPdfDegrees(mark.rotation, ctx.geom);

  if (onTop) {
    for (const rect of rects) {
      const pdfRect = pageRectToPdf(rect, ctx.geom);
      const origin = rotatedOriginBottomLeft(pdfRect, angle);
      ctx.page.drawImage(image, {
        x: origin.x,
        y: origin.y,
        width: pdfRect.width,
        height: pdfRect.height,
        rotate: degrees(angle),
        opacity: mark.opacity,
      });
    }
    return;
  }

  const xObjectName = ctx.page.node.newXObject('WMI', image.ref);
  const gsName = newOpacityState(ctx, mark.opacity);
  const embedded = image;
  const operators = rects.flatMap((rect) => {
    const pdfRect = pageRectToPdf(rect, ctx.geom);
    const origin = rotatedOriginBottomLeft(pdfRect, angle);
    return drawImageOperators(xObjectName, {
      x: origin.x,
      y: origin.y,
      width: pdfRect.width,
      height: pdfRect.height,
      rotate: degrees(angle),
      xSkew: degrees(0),
      ySkew: degrees(0),
      graphicsState: gsName,
    });
  });

  prependOperators(ctx, operators, () => {
    for (const rect of rects) {
      const pdfRect = pageRectToPdf(rect, ctx.geom);
      const origin = rotatedOriginBottomLeft(pdfRect, angle);
      ctx.page.drawImage(embedded, {
        x: origin.x,
        y: origin.y,
        width: pdfRect.width,
        height: pdfRect.height,
        rotate: degrees(angle),
        opacity: mark.opacity,
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Low-level plumbing
// ---------------------------------------------------------------------------

/** Registers an ExtGState carrying the watermark's alpha, returning its name. */
function newOpacityState(ctx: WatermarkContext, opacity: number): PDFName {
  return ctx.page.node.newExtGState(
    'WMGS',
    ctx.doc.context.obj({
      Type: 'ExtGState',
      ca: opacity,
      CA: opacity,
      BM: 'Normal',
    }),
  );
}

/**
 * Splices a content stream in front of the page's existing content.
 *
 * `wrapContentStreams` normalises /Contents into an array and inserts the
 * "start" stream first. The trailing stream is empty: pdf-lib requires both
 * arguments, and an empty stream is a well-formed no-op. If the page's contents
 * cannot be normalised (a damaged /Contents entry), the caller's fallback runs
 * instead so the watermark still appears, just over the content.
 */
function prependOperators(
  ctx: WatermarkContext,
  operators: ReturnType<typeof drawTextOperators>,
  fallback: () => void,
): void {
  if (operators.length === 0) return;
  try {
    const start = ctx.doc.context.register(
      PDFContentStream.of(ctx.doc.context.obj({}), operators),
    );
    const end = ctx.doc.context.register(PDFContentStream.of(ctx.doc.context.obj({}), []));
    if (!ctx.page.node.wrapContentStreams(start, end)) fallback();
  } catch {
    fallback();
  }
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

export const WATERMARK_POSITIONS: readonly { id: WatermarkPosition; label: string }[] = [
  { id: 'top-left', label: 'Top left' },
  { id: 'top-center', label: 'Top' },
  { id: 'top-right', label: 'Top right' },
  { id: 'middle-left', label: 'Left' },
  { id: 'center', label: 'Centre' },
  { id: 'middle-right', label: 'Right' },
  { id: 'bottom-left', label: 'Bottom left' },
  { id: 'bottom-center', label: 'Bottom' },
  { id: 'bottom-right', label: 'Bottom right' },
] as const;

/** True when this page index should receive the watermark. */
export function watermarkAppliesTo(settings: WatermarkSettings, pageIndex: number): boolean {
  if (!settings.enabled || !settings.watermark) return false;
  return settings.pageIndices.length === 0 || settings.pageIndices.includes(pageIndex);
}

export function describeWatermark(mark: Watermark | null): string {
  if (!mark) return 'None';
  if (mark.type === 'text') {
    return `${mark.tile ? 'Tiled text' : 'Text'}: ${mark.text.slice(0, 24)}`;
  }
  return mark.tile ? 'Tiled image' : 'Image';
}
