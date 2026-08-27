import { PdfStudioError, asStudioError } from '@/lib/utils/errors';
import { readFileBytes, sniffType, validateImageFile } from '@/lib/utils/files';

/**
 * Image intake and normalisation.
 *
 * PDF can only embed two raster formats directly: JPEG (DCTDecode) and PNG
 * (FlateDecode after pdf-lib unpacks it). Everything else - WebP, AVIF, a PNG
 * with an unusual bit depth - has to be re-encoded first. Doing that here, once,
 * at import time means the export pipeline never has to think about formats: by
 * the time bytes reach `embedImage` they are guaranteed to be PNG or JPEG.
 */

export type EmbeddableMime = 'image/png' | 'image/jpeg';

export interface DecodedImage {
  /** Bytes in a format pdf-lib can embed directly. */
  readonly bytes: Uint8Array;
  readonly mimeType: EmbeddableMime;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  /** True when the source had to be re-encoded (e.g. it was WebP). */
  readonly converted: boolean;
}

/**
 * Very large images are downscaled on import.
 *
 * A 12 MP phone photo dropped onto a page is ~48 MB of RGBA while it is being
 * decoded, and embedding it at full resolution produces a PDF far larger than
 * anyone wants for something that will be displayed at 400 points wide.
 */
const MAX_EMBED_EDGE_PX = 4096;

export async function decodeImageFile(file: File): Promise<DecodedImage> {
  const { type } = await validateImageFile(file);
  const bytes = await readFileBytes(file);
  return normalizeImageBytes(bytes, type === 'jpeg' ? 'image/jpeg' : type === 'png' ? 'image/png' : 'image/webp');
}

/**
 * Ensures bytes are embeddable, converting and/or downscaling if needed.
 *
 * PNG is preserved rather than converted to JPEG even when it would be smaller,
 * because PNG is the only one of the two that carries an alpha channel - and
 * transparency is exactly what a signature or a logo needs.
 */
export async function normalizeImageBytes(
  bytes: Uint8Array,
  declaredMime: string,
): Promise<DecodedImage> {
  const sniffed = sniffType(bytes);
  const actualMime =
    sniffed === 'png'
      ? 'image/png'
      : sniffed === 'jpeg'
        ? 'image/jpeg'
        : sniffed === 'webp'
          ? 'image/webp'
          : declaredMime;

  const size = await readImageSize(bytes, actualMime);
  const needsDownscale = Math.max(size.width, size.height) > MAX_EMBED_EDGE_PX;
  const needsConversion = actualMime !== 'image/png' && actualMime !== 'image/jpeg';

  if (!needsConversion && !needsDownscale) {
    return {
      bytes,
      mimeType: actualMime === 'image/jpeg' ? 'image/jpeg' : 'image/png',
      naturalWidth: size.width,
      naturalHeight: size.height,
      converted: false,
    };
  }

  // Re-encode as PNG to preserve any alpha; JPEG sources stay JPEG so a photo
  // does not balloon in size.
  const targetMime: EmbeddableMime = actualMime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  const scale = needsDownscale ? MAX_EMBED_EDGE_PX / Math.max(size.width, size.height) : 1;
  const re = await reencode(bytes, actualMime, {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
    mimeType: targetMime,
    quality: targetMime === 'image/jpeg' ? 0.9 : undefined,
  });

  return {
    bytes: re.bytes,
    mimeType: targetMime,
    naturalWidth: re.width,
    naturalHeight: re.height,
    converted: true,
  };
}

/** Decodes just enough to learn the intrinsic pixel dimensions. */
export async function readImageSize(
  bytes: Uint8Array,
  mimeType: string,
): Promise<{ width: number; height: number }> {
  // `createImageBitmap` decodes off the main thread where available and does not
  // need a DOM element or an object URL round-trip.
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(new Blob([toArrayBuffer(bytes)], { type: mimeType }));
      return { width: bitmap.width, height: bitmap.height };
    } catch (err) {
      throw asStudioError(err, 'IMAGE_DECODE_FAILED');
    } finally {
      bitmap?.close();
    }
  }
  const img = await loadHtmlImage(bytes, mimeType);
  try {
    return { width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

interface ReencodeOptions {
  readonly width: number;
  readonly height: number;
  readonly mimeType: EmbeddableMime;
  readonly quality?: number;
}

async function reencode(
  bytes: Uint8Array,
  sourceMime: string,
  options: ReencodeOptions,
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const { width, height, mimeType, quality } = options;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // `alpha: false` would flatten transparency onto black; PNG output must keep it.
  const ctx = canvas.getContext('2d', { alpha: mimeType === 'image/png' });
  if (!ctx) throw new PdfStudioError('IMAGE_DECODE_FAILED', { detail: 'No 2D context' });

  if (mimeType === 'image/jpeg') {
    // JPEG has no alpha; compose onto white so transparent areas do not turn black.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }

  let drawn = false;
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(new Blob([toArrayBuffer(bytes)], { type: sourceMime }));
      ctx.drawImage(bitmap, 0, 0, width, height);
      drawn = true;
    } catch {
      drawn = false;
    } finally {
      bitmap?.close();
    }
  }

  if (!drawn) {
    const img = await loadHtmlImage(bytes, sourceMime);
    try {
      ctx.drawImage(img, 0, 0, width, height);
    } finally {
      URL.revokeObjectURL(img.src);
    }
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, mimeType, quality),
  );
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new PdfStudioError('IMAGE_DECODE_FAILED', { detail: 'Re-encode produced no data' });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}

function loadHtmlImage(bytes: Uint8Array, mimeType: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([toArrayBuffer(bytes)], { type: mimeType }));
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new PdfStudioError('IMAGE_DECODE_FAILED'));
    };
    img.src = url;
  });
}

/**
 * Applies a crop, expressed as fractions of the natural size, producing new
 * bytes. Cropping at export rather than at import keeps the operation
 * non-destructive - the original asset is untouched and the crop stays editable.
 */
export async function cropImage(
  bytes: Uint8Array,
  mimeType: string,
  crop: { x: number; y: number; width: number; height: number },
): Promise<DecodedImage> {
  const size = await readImageSize(bytes, mimeType);
  const sx = Math.round(crop.x * size.width);
  const sy = Math.round(crop.y * size.height);
  const sw = Math.max(1, Math.round(crop.width * size.width));
  const sh = Math.max(1, Math.round(crop.height * size.height));

  const targetMime: EmbeddableMime = mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d', { alpha: targetMime === 'image/png' });
  if (!ctx) throw new PdfStudioError('IMAGE_DECODE_FAILED', { detail: 'No 2D context' });
  if (targetMime === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sw, sh);
  }

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(new Blob([toArrayBuffer(bytes)], { type: mimeType }));
    try {
      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
    } finally {
      bitmap.close();
    }
  } else {
    const img = await loadHtmlImage(bytes, mimeType);
    try {
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    } finally {
      URL.revokeObjectURL(img.src);
    }
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, targetMime, targetMime === 'image/jpeg' ? 0.92 : undefined),
  );
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new PdfStudioError('IMAGE_DECODE_FAILED', { detail: 'Crop produced no data' });

  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    mimeType: targetMime,
    naturalWidth: sw,
    naturalHeight: sh,
    converted: true,
  };
}

/**
 * Trims fully transparent margins from a PNG.
 *
 * Applied to drawn signatures: a signature pad is a full-width canvas but the
 * ink usually occupies a fraction of it, and without trimming the placed
 * signature would come with a large invisible bounding box that is awkward to
 * position and resize.
 */
export async function trimTransparentEdges(
  bytes: Uint8Array,
): Promise<DecodedImage & { trimmed: boolean }> {
  const size = await readImageSize(bytes, 'image/png');
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
  if (!ctx) throw new PdfStudioError('IMAGE_DECODE_FAILED', { detail: 'No 2D context' });

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(new Blob([toArrayBuffer(bytes)], { type: 'image/png' }));
    try {
      ctx.drawImage(bitmap, 0, 0);
    } finally {
      bitmap.close();
    }
  } else {
    const img = await loadHtmlImage(bytes, 'image/png');
    try {
      ctx.drawImage(img, 0, 0);
    } finally {
      URL.revokeObjectURL(img.src);
    }
  }

  const data = ctx.getImageData(0, 0, size.width, size.height).data;
  let minX = size.width;
  let minY = size.height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const alpha = data[(y * size.width + x) * 4 + 3] ?? 0;
      if (alpha <= 8) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  canvas.width = 0;
  canvas.height = 0;

  if (maxX < 0 || maxY < 0) {
    // Fully transparent - nothing was drawn.
    return {
      bytes,
      mimeType: 'image/png',
      naturalWidth: size.width,
      naturalHeight: size.height,
      converted: false,
      trimmed: false,
    };
  }

  const pad = 2;
  const x = Math.max(0, minX - pad);
  const y = Math.max(0, minY - pad);
  const w = Math.min(size.width - x, maxX - minX + 1 + pad * 2);
  const h = Math.min(size.height - y, maxY - minY + 1 + pad * 2);

  if (x === 0 && y === 0 && w === size.width && h === size.height) {
    return {
      bytes,
      mimeType: 'image/png',
      naturalWidth: size.width,
      naturalHeight: size.height,
      converted: false,
      trimmed: false,
    };
  }

  const cropped = await cropImage(bytes, 'image/png', {
    x: x / size.width,
    y: y / size.height,
    width: w / size.width,
    height: h / size.height,
  });
  return { ...cropped, trimmed: true };
}

/**
 * Copies into a standalone ArrayBuffer.
 *
 * A `Uint8Array` can be a view onto a larger (or shared) buffer; handing
 * `bytes.buffer` straight to `Blob` would then include unrelated data. `slice()`
 * guarantees an exact, independent copy.
 */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer;
}
