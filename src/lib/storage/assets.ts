import { newAssetId } from '@/lib/utils/id';
import type { AssetId } from '@/types/objects';

import { withStorage, type StoredAsset } from './db';

/**
 * Binary payloads for image and signature objects.
 *
 * Objects in the document model carry an `AssetId`, never bytes, so undo/redo
 * stays cheap and a recovery snapshot stays serialisable. The bytes live here
 * once, no matter how many objects point at them.
 */

export interface PutAssetInput {
  readonly blob: Blob;
  readonly mimeType: string;
  /** Intrinsic pixel size, measured by the caller while decoding. */
  readonly width: number;
  readonly height: number;
  /** Supply an existing id to replace the bytes behind placed objects. */
  readonly id?: AssetId;
  /** Start pinned when nothing references the asset yet (see `retainAsset`). */
  readonly pinned?: boolean;
}

export async function putAsset(input: PutAssetInput): Promise<StoredAsset> {
  const record: StoredAsset = {
    id: input.id ?? newAssetId(),
    blob: input.blob,
    mimeType: input.mimeType,
    width: input.width,
    height: input.height,
    byteLength: input.blob.size,
    createdAt: Date.now(),
    refCount: input.pinned ? 1 : 0,
  };
  await withStorage('saving an image', async (db) => {
    await db.put('assets', record);
  });
  // Replacing the bytes behind an id invalidates the cached URL for it.
  revokeAssetObjectUrl(record.id);
  return record;
}

export async function getAsset(id: AssetId): Promise<StoredAsset | null> {
  return withStorage('reading an image', async (db) => (await db.get('assets', id)) ?? null);
}

export async function getAssetBytes(id: AssetId): Promise<Uint8Array | null> {
  const asset = await getAsset(id);
  if (!asset) return null;
  return new Uint8Array(await asset.blob.arrayBuffer());
}

export async function deleteAsset(id: AssetId): Promise<void> {
  revokeAssetObjectUrl(id);
  await withStorage('deleting an image', async (db) => {
    await db.delete('assets', id);
  });
}

/**
 * Adds a pin. Pins cover the window where an asset exists but no object refers
 * to it yet - an image sitting in the picker, or one on the clipboard - so a
 * sweep running in that window does not delete it out from under the user.
 */
export async function retainAsset(id: AssetId): Promise<void> {
  await adjustRefCount(id, 1);
}

export async function releaseAsset(id: AssetId): Promise<void> {
  await adjustRefCount(id, -1);
}

async function adjustRefCount(id: AssetId, delta: number): Promise<void> {
  await withStorage('updating an image reference', async (db) => {
    const tx = db.transaction('assets', 'readwrite');
    const existing = await tx.store.get(id);
    if (existing) {
      await tx.store.put({ ...existing, refCount: Math.max(0, existing.refCount + delta) });
    }
    await tx.done;
  });
}

// ---------------------------------------------------------------------------
// Object URL cache
// ---------------------------------------------------------------------------

/**
 * One blob: URL per asset, reused for the lifetime of the tab.
 *
 * `URL.createObjectURL` pins its blob in memory until the URL is revoked, and
 * nothing revokes it for you. Minting a fresh URL each time a placed image
 * re-renders is therefore a real leak: scroll a 40-image document a few times
 * and the tab is holding forty copies of every image with no way to reach them.
 * Caching by id means one URL per asset, and `revokeAssetObjectUrl` /
 * `revokeAllAssetObjectUrls` are the only ways they are released.
 */
const objectUrls = new Map<AssetId, string>();

/**
 * In-flight loads, so two components mounting in the same tick share a single
 * URL instead of racing to create two and leaking the loser.
 */
const pendingUrls = new Map<AssetId, Promise<string | null>>();

export function getAssetObjectUrl(id: AssetId): Promise<string | null> {
  const cached = objectUrls.get(id);
  if (cached) return Promise.resolve(cached);

  const pending = pendingUrls.get(id);
  if (pending) return pending;

  const load = (async (): Promise<string | null> => {
    try {
      const asset = await getAsset(id);
      if (!asset) return null;
      // A concurrent caller may have finished first while this awaited.
      const won = objectUrls.get(id);
      if (won) return won;
      const url = URL.createObjectURL(asset.blob);
      objectUrls.set(id, url);
      return url;
    } finally {
      pendingUrls.delete(id);
    }
  })();

  pendingUrls.set(id, load);
  return load;
}

export function revokeAssetObjectUrl(id: AssetId): void {
  const url = objectUrls.get(id);
  if (!url) return;
  objectUrls.delete(id);
  URL.revokeObjectURL(url);
}

/** Called when the document closes and by `clearAllLocalData`. */
export function revokeAllAssetObjectUrls(): void {
  for (const url of objectUrls.values()) URL.revokeObjectURL(url);
  objectUrls.clear();
}

// ---------------------------------------------------------------------------
// Sweep
// ---------------------------------------------------------------------------

/**
 * Deletion is driven by liveness, not by reference counting: undo and redo move
 * objects in and out of the document constantly, and a counter that has to stay
 * balanced across both is the classic way to end up deleting an asset that is
 * about to come back. `liveIds` is the authority; `refCount` only protects
 * assets the object model does not know about yet.
 */
export function shouldKeepAsset(
  asset: Pick<StoredAsset, 'id' | 'refCount'>,
  liveIds: ReadonlySet<AssetId>,
): boolean {
  return liveIds.has(asset.id) || asset.refCount > 0;
}

export interface AssetSweepResult {
  readonly deletedIds: readonly AssetId[];
  readonly freedBytes: number;
}

/**
 * Deletes every asset that no live object references and nothing pins.
 *
 * Only candidate records are read: IndexedDB cannot project a subset of fields,
 * so touching a live asset would deserialise its blob for nothing.
 */
export async function garbageCollectAssets(
  liveIds: Set<AssetId>,
): Promise<AssetSweepResult> {
  return withStorage('cleaning up unused images', async (db) => {
    const tx = db.transaction('assets', 'readwrite');
    const allIds = await tx.store.getAllKeys();
    const deletedIds: AssetId[] = [];
    let freedBytes = 0;

    for (const id of allIds) {
      if (liveIds.has(id)) continue;
      const asset = await tx.store.get(id);
      if (!asset || shouldKeepAsset(asset, liveIds)) continue;
      await tx.store.delete(id);
      deletedIds.push(id);
      freedBytes += asset.byteLength;
    }

    await tx.done;
    for (const id of deletedIds) revokeAssetObjectUrl(id);
    return { deletedIds, freedBytes };
  });
}
