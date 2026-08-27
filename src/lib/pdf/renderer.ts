import type { Rotation } from '@/types/geometry';
import { type CancellationToken, createLimiter } from '@/lib/utils/async';
import { PdfStudioError, asStudioError } from '@/lib/utils/errors';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from './pdfjs';

/**
 * Page rasterisation.
 *
 * Three rules govern everything in this file, all of them learned from the ways
 * a PDF viewer normally falls over:
 *
 *  1. RENDERS ARE CANCELLED, NOT ABANDONED. Scrolling a 300-page document
 *     starts and discards renders constantly. A discarded `RenderTask` that is
 *     not explicitly cancelled keeps decoding images in the worker and still
 *     writes into a canvas the UI has moved on from.
 *
 *  2. CONCURRENCY IS BOUNDED. Each in-flight render holds a full-page canvas
 *     (an A4 page at 2x DPR is ~11 MB of RGBA). Unbounded fan-out is the
 *     fastest route to an out-of-memory tab.
 *
 *  3. CANVASES ARE ZEROED WHEN RELEASED. Dropping the DOM reference is not
 *     enough on WebKit, where the backing store is retained until the element
 *     is resized to 0x0. This is the single biggest source of "memory keeps
 *     climbing while I scroll" in browser PDF viewers.
 */

/** At most this many pages rasterise at once. */
const RENDER_CONCURRENCY = 3;
const limitRender = createLimiter(RENDER_CONCURRENCY);

export interface RenderRequest {
  readonly doc: PDFDocumentProxy;
  /** 1-based, as pdf.js counts pages. */
  readonly pageNumber: number;
  /** Extra rotation applied by the user, on top of the page's own /Rotate. */
  readonly userRotation: Rotation;
  /** CSS pixels per PDF point. */
  readonly scale: number;
  /** Device pixel ratio for the backing store. */
  readonly dpr: number;
  readonly token?: CancellationToken;
  /** Painted before the page; white matches what a printer would produce. */
  readonly background?: string;
}

export interface RenderResult {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
}

/**
 * Renders a page into an existing canvas.
 *
 * The canvas is sized here rather than by the caller because the backing-store
 * size, the CSS size and the viewport scale have to agree exactly or the page
 * renders blurry or clipped.
 */
export async function renderPageToCanvas(
  canvas: HTMLCanvasElement,
  request: RenderRequest,
): Promise<RenderResult> {
  const { doc, pageNumber, userRotation, scale, dpr, token, background = '#ffffff' } = request;
  token?.throwIfCancelled();

  return limitRender(async () => {
    token?.throwIfCancelled();
    let page: PDFPageProxy | null = null;
    let task: RenderTask | null = null;
    let unsubscribe: (() => void) | undefined;

    try {
      page = await doc.getPage(pageNumber);
      token?.throwIfCancelled();

      // pdf.js treats `rotation` as the page's TOTAL rotation, not an offset, so
      // the intrinsic /Rotate has to be added back in explicitly.
      const totalRotation = (page.rotate + userRotation) % 360;
      const viewport = page.getViewport({ scale: scale * dpr, rotation: totalRotation });

      const widthPx = Math.max(1, Math.floor(viewport.width));
      const heightPx = Math.max(1, Math.floor(viewport.height));

      canvas.width = widthPx;
      canvas.height = heightPx;
      canvas.style.width = `${Math.round(widthPx / dpr)}px`;
      canvas.style.height = `${Math.round(heightPx / dpr)}px`;

      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new PdfStudioError('RENDER_FAILED', { detail: 'No 2D context' });

      ctx.fillStyle = background;
      ctx.fillRect(0, 0, widthPx, heightPx);

      task = page.render({ canvasContext: ctx, viewport, background });
      const renderTask = task;
      unsubscribe = token?.onCancel(() => renderTask.cancel());

      await task.promise;

      return {
        widthPx,
        heightPx,
        cssWidth: widthPx / dpr,
        cssHeight: heightPx / dpr,
      };
    } catch (err) {
      throw asStudioError(err, 'RENDER_FAILED');
    } finally {
      unsubscribe?.();
      // Releasing the page drops its operator list and decoded image cache.
      // Without this, scrolling through a document only ever grows memory.
      page?.cleanup();
    }
  });
}

/**
 * Renders a page into a detached canvas and returns an ImageBitmap.
 *
 * Used for thumbnails: an ImageBitmap is cheaper to keep around than a canvas
 * element, can be handed to `drawImage` directly, and - importantly - can be
 * explicitly `close()`d, which a canvas cannot.
 */
export async function renderPageToBitmap(
  request: RenderRequest & { readonly maxEdgePx: number },
): Promise<{ bitmap: ImageBitmap; width: number; height: number }> {
  const { doc, pageNumber, userRotation, maxEdgePx, token } = request;
  token?.throwIfCancelled();

  return limitRender(async () => {
    token?.throwIfCancelled();
    let page: PDFPageProxy | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let task: RenderTask | null = null;
    let unsubscribe: (() => void) | undefined;

    try {
      page = await doc.getPage(pageNumber);
      token?.throwIfCancelled();

      const totalRotation = (page.rotate + userRotation) % 360;
      const unit = page.getViewport({ scale: 1, rotation: totalRotation });
      // Fit the longest edge to `maxEdgePx` so portrait and landscape thumbnails
      // occupy a comparable amount of memory.
      const scale = Math.min(maxEdgePx / unit.width, maxEdgePx / unit.height);
      const viewport = page.getViewport({ scale, rotation: totalRotation });

      const width = Math.max(1, Math.floor(viewport.width));
      const height = Math.max(1, Math.floor(viewport.height));

      canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new PdfStudioError('RENDER_FAILED', { detail: 'No 2D context' });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);

      task = page.render({ canvasContext: ctx, viewport, background: '#ffffff' });
      const renderTask = task;
      unsubscribe = token?.onCancel(() => renderTask.cancel());
      await task.promise;

      const bitmap =
        typeof createImageBitmap === 'function'
          ? await createImageBitmap(canvas)
          : ((canvas as unknown) as ImageBitmap);

      return { bitmap, width, height };
    } catch (err) {
      throw asStudioError(err, 'RENDER_FAILED');
    } finally {
      unsubscribe?.();
      page?.cleanup();
      // The scratch canvas has served its purpose; zero it so WebKit frees the
      // backing store immediately rather than at the next GC.
      if (canvas && typeof createImageBitmap === 'function') releaseCanvas(canvas);
    }
  });
}

export interface RasterizedPage {
  readonly bytes: Uint8Array;
  readonly mimeType: 'image/png' | 'image/jpeg';
  readonly widthPx: number;
  readonly heightPx: number;
  /** Page size in points that this bitmap represents. */
  readonly widthPt: number;
  readonly heightPt: number;
}

export interface RasterizeOptions {
  readonly doc: PDFDocumentProxy;
  readonly pageNumber: number;
  readonly userRotation: Rotation;
  readonly dpi: number;
  /** null selects PNG (lossless, larger). A number selects JPEG at that quality. */
  readonly quality: number | null;
  readonly token?: CancellationToken;
  /**
   * Called after the page is drawn but before it is encoded, so the caller can
   * paint over regions. This is how permanent redaction removes content: the
   * boxes are filled on the bitmap, and the vector/text original is discarded.
   */
  readonly onAfterRender?: (
    ctx: CanvasRenderingContext2D,
    info: { widthPx: number; heightPx: number; pxPerPoint: number },
  ) => void;
}

/**
 * Renders a page to an encoded bitmap.
 *
 * This is the workhorse behind permanent redaction and behind flattening a page
 * that cannot be reproduced with vector operations. The result is deliberately
 * an encoded PNG/JPEG rather than raw pixels, because that is what pdf-lib can
 * embed and it keeps peak memory to one copy.
 */
export async function rasterizePage(options: RasterizeOptions): Promise<RasterizedPage> {
  const { doc, pageNumber, userRotation, dpi, quality, token, onAfterRender } = options;
  token?.throwIfCancelled();

  return limitRender(async () => {
    token?.throwIfCancelled();
    let page: PDFPageProxy | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let task: RenderTask | null = null;
    let unsubscribe: (() => void) | undefined;

    try {
      page = await doc.getPage(pageNumber);
      const totalRotation = (page.rotate + userRotation) % 360;

      const pxPerPoint = dpi / 72;
      const unit = page.getViewport({ scale: 1, rotation: totalRotation });
      const viewport = page.getViewport({ scale: pxPerPoint, rotation: totalRotation });

      const widthPx = Math.max(1, Math.floor(viewport.width));
      const heightPx = Math.max(1, Math.floor(viewport.height));

      // A 300 DPI A3 page is ~35 megapixels. Browsers cap canvas area (Chrome at
      // 268 MP, Safari far lower), and exceeding it yields a silently blank
      // canvas - which for redaction would mean shipping an empty page.
      const megapixels = (widthPx * heightPx) / 1_000_000;
      if (megapixels > 120) {
        throw new PdfStudioError('OUT_OF_MEMORY', {
          detail: `Rasterising page ${pageNumber} at ${dpi} DPI needs ${megapixels.toFixed(0)} MP`,
        });
      }

      canvas = document.createElement('canvas');
      canvas.width = widthPx;
      canvas.height = heightPx;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new PdfStudioError('RENDER_FAILED', { detail: 'No 2D context' });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, widthPx, heightPx);

      // `intent: 'print'` matters for more than fidelity here. pdf.js drives a
      // 'display' render forward with requestAnimationFrame, which a browser
      // stops delivering to a backgrounded tab - so an export started and then
      // left in the background would stall halfway with no error. Print intent
      // continues on microtasks instead, and finishes regardless of whether the
      // tab is visible. It is also the more faithful intent for producing an
      // output file, and it cannot weaken redaction: the whole page is being
      // replaced by this bitmap, so every annotation is discarded either way.
      task = page.render({ canvasContext: ctx, viewport, background: '#ffffff', intent: 'print' });
      const renderTask = task;
      unsubscribe = token?.onCancel(() => renderTask.cancel());
      await task.promise;
      token?.throwIfCancelled();

      onAfterRender?.(ctx, { widthPx, heightPx, pxPerPoint });

      const mimeType: 'image/png' | 'image/jpeg' = quality === null ? 'image/png' : 'image/jpeg';
      const blob = await canvasToBlob(canvas, mimeType, quality ?? undefined);
      const bytes = new Uint8Array(await blob.arrayBuffer());

      return {
        bytes,
        mimeType,
        widthPx,
        heightPx,
        widthPt: unit.width,
        heightPt: unit.height,
      };
    } catch (err) {
      throw asStudioError(err, 'RENDER_FAILED');
    } finally {
      unsubscribe?.();
      page?.cleanup();
      if (canvas) releaseCanvas(canvas);
    }
  });
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new PdfStudioError('RENDER_FAILED', { detail: 'canvas.toBlob returned null' }));
      },
      type,
      quality,
    );
  });
}

/**
 * Frees a canvas' backing store.
 *
 * Setting the dimensions to zero is what actually releases the pixels; simply
 * dropping the reference leaves them resident until GC, and on iOS WebKit the
 * per-tab canvas budget is small enough that this reliably causes blank pages.
 */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  try {
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
  } catch {
    /* a context may not exist; the resize below is what matters */
  }
  canvas.width = 0;
  canvas.height = 0;
}

/** Estimated resident bytes for a canvas backing store (RGBA, 4 bytes/px). */
export function canvasBytes(widthPx: number, heightPx: number): number {
  return widthPx * heightPx * 4;
}
