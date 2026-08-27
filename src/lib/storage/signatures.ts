import { newAssetId } from '@/lib/utils/id';

import { withStorage, type StoredSignature } from './db';

/**
 * The saved signature library.
 *
 * A signature is about as personal as data gets, so it is worth being explicit:
 * these blobs never leave the device. They are written to IndexedDB on this
 * origin, read back into a canvas, and drawn into the exported PDF locally.
 * Nothing here serialises to a request body, and "Clear local data" erases the
 * whole store.
 */

/**
 * Hard cap. The picker is a horizontal strip of thumbnails, and past a couple
 * of dozen it stops being a list you scan and starts being one you search -
 * which is not a feature worth having for something most people use twice.
 */
export const MAX_SIGNATURES = 20;

export interface SaveSignatureInput {
  readonly name: string;
  readonly blob: Blob;
  readonly width: number;
  readonly height: number;
}

/** The fields the ordering rules need; keeps the pure helpers testable. */
export type SignatureOrder = Pick<StoredSignature, 'id' | 'createdAt' | 'lastUsedAt'>;

/**
 * Most recently used first.
 *
 * `lastUsedAt` starts equal to `createdAt`, so a signature just drawn sorts to
 * the front either way; after that the strip stays ordered by what the user
 * actually reaches for.
 */
export function sortSignaturesForDisplay<T extends SignatureOrder>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => b.lastUsedAt - a.lastUsedAt || b.createdAt - a.createdAt);
}

/**
 * Ids to evict so at most `cap` remain, least recently used first. Returns an
 * empty array when nothing needs evicting, which is the usual case.
 */
export function selectSignatureEvictions(
  entries: readonly SignatureOrder[],
  cap: number = MAX_SIGNATURES,
): string[] {
  if (cap <= 0) return entries.map((e) => e.id);
  const excess = entries.length - cap;
  if (excess <= 0) return [];
  return sortSignaturesForDisplay(entries)
    .slice(cap)
    .map((e) => e.id);
}

export async function saveSignature(input: SaveSignatureInput): Promise<StoredSignature> {
  const now = Date.now();
  const record: StoredSignature = {
    // A library id, not an AssetId: placing a saved signature copies its blob
    // into the asset store under a fresh AssetId, so deleting it from the
    // library later cannot pull the ink out of a document already using it.
    id: newAssetId(),
    name: input.name.trim() || 'Signature',
    blob: input.blob,
    width: input.width,
    height: input.height,
    createdAt: now,
    lastUsedAt: now,
  };

  await withStorage('saving a signature', async (db) => {
    const tx = db.transaction('signatures', 'readwrite');
    await tx.store.put(record);
    // Evicting inside the same transaction keeps the cap true even if two tabs
    // save at once: the second transaction sees the first one's row.
    const all = await tx.store.getAll();
    for (const id of selectSignatureEvictions(all)) {
      await tx.store.delete(id);
    }
    await tx.done;
  });

  return record;
}

export async function listSignatures(): Promise<StoredSignature[]> {
  return withStorage('reading saved signatures', async (db) =>
    sortSignaturesForDisplay(await db.getAll('signatures')),
  );
}

export async function deleteSignature(id: string): Promise<void> {
  await withStorage('deleting a signature', async (db) => {
    await db.delete('signatures', id);
  });
}

/** Records a use, which is what keeps the LRU ordering meaningful. */
export async function touchSignature(id: string): Promise<void> {
  await withStorage('updating a signature', async (db) => {
    const tx = db.transaction('signatures', 'readwrite');
    const existing = await tx.store.get(id);
    if (existing) {
      await tx.store.put({ ...existing, lastUsedAt: Date.now() });
    }
    await tx.done;
  });
}
