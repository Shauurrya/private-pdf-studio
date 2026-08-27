import type { IDBPTransaction } from 'idb';

import type { FormValues, PdfMetadata, SourceId, WorkingPage } from '@/types/document';
import type { EditorObject, WatermarkSettings } from '@/types/objects';

import { withStorage, type PdfStudioDb, type StoredSourceBlob } from './db';

/**
 * Crash recovery.
 *
 * A snapshot is the whole editable state of a session minus the pixels: page
 * order and transforms, every object, metadata and watermark settings. Placed
 * images are referenced by AssetId (the asset store already holds their bytes)
 * and the imported PDFs are kept alongside in `sourceBlobs`, because a recovered
 * session with no file to reopen is a list of edits pointing at nothing.
 *
 * All of this is local-only - it is written to IndexedDB on this origin and read
 * back by the same tab or a later one. It is also exactly what "Clear local
 * data" erases: `clearSnapshots` empties both stores, and so does
 * `clearAllLocalData`.
 *
 * Writes are not throttled here. Snapshotting on every keystroke would be
 * absurd; deciding when a snapshot is worth taking belongs to the autosave hook
 * that knows what the user is doing.
 */

export interface SessionSnapshot {
  readonly sessionId: string;
  readonly updatedAt: number;
  readonly documentName: string;
  readonly pages: WorkingPage[];
  readonly objects: EditorObject[];
  readonly metadata: PdfMetadata | null;
  readonly watermark: WatermarkSettings | null;
  /** Filled AcroForm values, so a recovered session keeps what was typed. */
  readonly formValues: FormValues | null;
  readonly sources: { id: SourceId; name: string; pageCount: number; byteLength: number }[];
}

/** Snapshots older than this are assumed abandoned rather than recoverable. */
export const SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Keeping a handful covers "I crashed, then crashed again"; more is hoarding. */
export const SNAPSHOT_MAX_COUNT = 3;

/** The fields the pruning rules need, so they can be tested without blobs. */
export interface SnapshotOrder {
  readonly sessionId: string;
  readonly updatedAt: number;
}

export interface PruneOptions {
  readonly maxAgeMs?: number;
  readonly maxCount?: number;
}

/**
 * Session ids to drop: anything past its age limit, then the oldest of whatever
 * is left until at most `maxCount` remain. Age wins over count, so a run of
 * stale snapshots cannot keep a fresh one out.
 */
export function selectSnapshotsToPrune(
  entries: readonly SnapshotOrder[],
  now: number,
  options: PruneOptions = {},
): string[] {
  const maxAgeMs = options.maxAgeMs ?? SNAPSHOT_MAX_AGE_MS;
  const maxCount = options.maxCount ?? SNAPSHOT_MAX_COUNT;

  const expired = entries.filter((e) => now - e.updatedAt > maxAgeMs);
  const expiredIds = new Set(expired.map((e) => e.sessionId));

  const survivors = entries
    .filter((e) => !expiredIds.has(e.sessionId))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const overflow = maxCount > 0 ? survivors.slice(maxCount) : survivors;
  return [...expiredIds, ...overflow.map((e) => e.sessionId)];
}

/**
 * Source blobs referenced only by snapshots that are going away. Recovery PDFs
 * are the largest thing this app stores, so missing this leaves tens of
 * megabytes stranded with nothing left that can open them.
 */
export function orphanedSourceIds(
  removed: readonly SourceId[],
  stillReferenced: readonly SourceId[],
): SourceId[] {
  const keep = new Set<SourceId>(stillReferenced);
  const out = new Set<SourceId>();
  for (const id of removed) {
    if (!keep.has(id)) out.add(id);
  }
  return [...out];
}

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

/** Snapshots and the source PDFs they point at are always written together. */
const RECOVERY_STORES = ['recovery', 'sourceBlobs'] as const;

type RecoveryTransaction = IDBPTransaction<PdfStudioDb, typeof RECOVERY_STORES, 'readwrite'>;

export async function saveSnapshot(snapshot: SessionSnapshot): Promise<void> {
  await withStorage('saving recovery data', async (db) => {
    const tx = db.transaction(RECOVERY_STORES, 'readwrite');
    await tx.objectStore('recovery').put(snapshot);

    // A key cursor over the index reads ids and timestamps without
    // deserialising any snapshot's page and object arrays.
    const order: SnapshotOrder[] = [];
    let cursor = await tx.objectStore('recovery').index('byUpdatedAt').openKeyCursor();
    while (cursor) {
      order.push({ sessionId: cursor.primaryKey, updatedAt: cursor.key });
      cursor = await cursor.continue();
    }

    const doomed = selectSnapshotsToPrune(order, Date.now()).filter(
      (id) => id !== snapshot.sessionId,
    );
    if (doomed.length > 0) {
      await pruneWithinTransaction(tx, doomed);
    }
    await tx.done;
  });
}

export async function loadLatestSnapshot(): Promise<SessionSnapshot | null> {
  return withStorage('reading recovery data', async (db) => {
    const cursor = await db
      .transaction('recovery')
      .store.index('byUpdatedAt')
      .openCursor(null, 'prev');
    return cursor?.value ?? null;
  });
}

/** Newest first. */
export async function listSnapshots(): Promise<SessionSnapshot[]> {
  return withStorage('reading recovery data', async (db) => {
    const all = await db.getAllFromIndex('recovery', 'byUpdatedAt');
    return all.reverse();
  });
}

export async function deleteSnapshot(sessionId: string): Promise<void> {
  await withStorage('discarding recovery data', async (db) => {
    const tx = db.transaction(RECOVERY_STORES, 'readwrite');
    await pruneWithinTransaction(tx, [sessionId]);
    await tx.done;
  });
}

/**
 * Empties both recovery stores. The source PDFs are kept for recovery and
 * nothing else, so they go with the snapshots rather than outliving them.
 */
export async function clearSnapshots(): Promise<void> {
  await withStorage('clearing recovery data', async (db) => {
    const tx = db.transaction(RECOVERY_STORES, 'readwrite');
    await Promise.all([
      tx.objectStore('recovery').clear(),
      tx.objectStore('sourceBlobs').clear(),
      tx.done,
    ]);
  });
}

async function pruneWithinTransaction(
  tx: RecoveryTransaction,
  sessionIds: readonly string[],
): Promise<void> {
  const recovery = tx.objectStore('recovery');
  const doomed = new Set(sessionIds);

  const removedSources: SourceId[] = [];
  for (const id of doomed) {
    const snapshot = await recovery.get(id);
    if (!snapshot) continue;
    for (const source of snapshot.sources) removedSources.push(source.id);
    await recovery.delete(id);
  }
  if (removedSources.length === 0) return;

  // Whatever is left is at most `SNAPSHOT_MAX_COUNT` records, so reading them
  // in full to find the sources still in use stays cheap.
  const survivingSources: SourceId[] = [];
  for (const snapshot of await recovery.getAll()) {
    for (const source of snapshot.sources) survivingSources.push(source.id);
  }

  const blobs = tx.objectStore('sourceBlobs');
  for (const id of orphanedSourceIds(removedSources, survivingSources)) {
    await blobs.delete(id);
  }
}

// ---------------------------------------------------------------------------
// Source blobs
// ---------------------------------------------------------------------------

export async function putSourceBlob(
  id: SourceId,
  blob: Blob,
  fileName: string,
): Promise<void> {
  const record: StoredSourceBlob = { id, blob, fileName, createdAt: Date.now() };
  await withStorage('saving a document for recovery', async (db) => {
    await db.put('sourceBlobs', record);
  });
}

export async function getSourceBlob(id: SourceId): Promise<StoredSourceBlob | null> {
  return withStorage(
    'reading a document for recovery',
    async (db) => (await db.get('sourceBlobs', id)) ?? null,
  );
}

export async function deleteSourceBlobs(ids: readonly SourceId[]): Promise<void> {
  if (ids.length === 0) return;
  await withStorage('discarding recovery documents', async (db) => {
    const tx = db.transaction('sourceBlobs', 'readwrite');
    for (const id of ids) await tx.store.delete(id);
    await tx.done;
  });
}
