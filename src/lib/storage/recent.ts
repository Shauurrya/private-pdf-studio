import { withStorage, type StoredRecent } from './db';

/**
 * The recent documents list on the start screen.
 *
 * What is stored is a name, a page count, a size, a timestamp and a small
 * thumbnail - never the document. Opening an entry re-prompts for the file
 * (there is no path a browser could reopen anyway), so this list is a memory
 * aid, not a cache of anyone's PDFs. Even the thumbnail stays on the device:
 * like everything else in this layer it is IndexedDB on this origin and it goes
 * with "Clear local data".
 */

/** Two dozen fits the "did I already work on this" question without hoarding. */
export const MAX_RECENT = 24;
export const DEFAULT_RECENT_LIMIT = 12;

export interface RecordRecentInput {
  /** SHA-256 of the file, so reopening the same document updates its entry. */
  readonly fingerprint: string;
  readonly fileName: string;
  readonly pageCount: number;
  readonly byteLength: number;
  /**
   * Already downscaled by the caller (the thumbnail pipeline renders at list
   * size). Storing a full-page render here would be several megabytes per row.
   * Omit or pass null to keep whatever thumbnail the entry already has.
   */
  readonly thumbnail?: Blob | null;
}

/** The fields the ordering rules need, so they can be tested without blobs. */
export type RecentOrder = Pick<StoredRecent, 'fingerprint' | 'openedAt'>;

export function sortRecentNewestFirst<T extends RecentOrder>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => b.openedAt - a.openedAt);
}

/** Fingerprints to evict so at most `cap` remain, least recently opened first. */
export function selectRecentEvictions(
  entries: readonly RecentOrder[],
  cap: number = MAX_RECENT,
): string[] {
  if (cap <= 0) return entries.map((e) => e.fingerprint);
  if (entries.length <= cap) return [];
  return sortRecentNewestFirst(entries)
    .slice(cap)
    .map((e) => e.fingerprint);
}

/**
 * Upsert rules in one place: reopening a document bumps it to the front and
 * refreshes the name and size (the same file can be reopened from a renamed
 * copy), but a re-open with no fresh render keeps the thumbnail it already has
 * rather than blanking the row.
 */
export function mergeRecentEntry(
  existing: StoredRecent | null,
  input: RecordRecentInput,
  now: number,
): StoredRecent {
  const thumbnail = input.thumbnail ?? existing?.thumbnail ?? null;
  return {
    fingerprint: input.fingerprint,
    fileName: input.fileName,
    pageCount: input.pageCount,
    byteLength: input.byteLength,
    thumbnail,
    openedAt: now,
  };
}

export async function recordRecent(input: RecordRecentInput): Promise<void> {
  await withStorage('updating the recent list', async (db) => {
    const tx = db.transaction('recent', 'readwrite');
    const existing = (await tx.store.get(input.fingerprint)) ?? null;
    await tx.store.put(mergeRecentEntry(existing, input, Date.now()));

    // A key cursor over the index avoids pulling every thumbnail blob into
    // memory just to work out which rows fell off the end.
    const order: RecentOrder[] = [];
    let cursor = await tx.store.index('byOpenedAt').openKeyCursor();
    while (cursor) {
      order.push({ fingerprint: cursor.primaryKey, openedAt: cursor.key });
      cursor = await cursor.continue();
    }
    for (const fingerprint of selectRecentEvictions(order)) {
      await tx.store.delete(fingerprint);
    }
    await tx.done;
  });
}

/** Newest first, capped at `limit`. */
export async function listRecent(limit: number = DEFAULT_RECENT_LIMIT): Promise<StoredRecent[]> {
  if (limit <= 0) return [];
  return withStorage('reading the recent list', async (db) => {
    const out: StoredRecent[] = [];
    let cursor = await db.transaction('recent').store.index('byOpenedAt').openCursor(null, 'prev');
    while (cursor && out.length < limit) {
      out.push(cursor.value);
      cursor = await cursor.continue();
    }
    return out;
  });
}

export async function removeRecent(fingerprint: string): Promise<void> {
  await withStorage('removing a recent document', async (db) => {
    await db.delete('recent', fingerprint);
  });
}

export async function clearRecent(): Promise<void> {
  await withStorage('clearing the recent list', async (db) => {
    await db.clear('recent');
  });
}
