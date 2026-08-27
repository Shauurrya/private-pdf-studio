import type { AssetId } from '@/types/objects';
import { getAsset, putAsset } from '@/lib/storage/assets';
import type { AssetResolver, ResolvedAsset } from './draw';
import { type DecodedImage, decodeImageFile, normalizeImageBytes } from './images';

/**
 * Bridges the IndexedDB asset store to the export pipeline.
 *
 * The pipeline deliberately knows nothing about storage - it asks for bytes
 * through an `AssetResolver` callback. That keeps the exporter testable with a
 * plain in-memory map and keeps IndexedDB out of the PDF layer entirely.
 */

/** The resolver used by a real export. */
export const storedAssetResolver: AssetResolver = async (assetId: AssetId): Promise<ResolvedAsset | null> => {
  const record = await getAsset(assetId);
  if (!record) return null;

  const bytes = new Uint8Array(await record.blob.arrayBuffer());
  // Assets are normalised to PNG or JPEG on the way in, but an entry written by
  // an older build (or restored from a recovery snapshot) might not be, so it is
  // re-checked rather than trusted.
  if (record.mimeType === 'image/png' || record.mimeType === 'image/jpeg') {
    return { bytes, mimeType: record.mimeType };
  }
  const normalized = await normalizeImageBytes(bytes, record.mimeType);
  return { bytes: normalized.bytes, mimeType: normalized.mimeType };
};

export interface StoredImage {
  readonly assetId: AssetId;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly mimeType: 'image/png' | 'image/jpeg';
  /** True when the source format had to be converted (for instance WebP). */
  readonly converted: boolean;
}

/** Decodes, normalises and stores an image file, returning what an object needs. */
export async function importImageFile(file: File): Promise<StoredImage> {
  return storeDecodedImage(await decodeImageFile(file));
}

export async function storeDecodedImage(decoded: DecodedImage): Promise<StoredImage> {
  const record = await putAsset({
    blob: new Blob([decoded.bytes.slice().buffer as ArrayBuffer], { type: decoded.mimeType }),
    mimeType: decoded.mimeType,
    width: decoded.naturalWidth,
    height: decoded.naturalHeight,
    // Pinned on arrival: the user has chosen the image but has not placed it
    // yet, so nothing references it and the sweep would otherwise collect it.
    pinned: true,
  });

  return {
    assetId: record.id,
    naturalWidth: decoded.naturalWidth,
    naturalHeight: decoded.naturalHeight,
    mimeType: decoded.mimeType,
    converted: decoded.converted,
  };
}

/** Builds a resolver over an in-memory map. Used by the export tests. */
export function memoryAssetResolver(map: ReadonlyMap<AssetId, ResolvedAsset>): AssetResolver {
  return async (assetId) => map.get(assetId) ?? null;
}
