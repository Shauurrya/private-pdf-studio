import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

import { PdfStudioError } from '@/lib/utils/errors';
import type { SourceId } from '@/types/document';
import type { AssetId } from '@/types/objects';

import type { SessionSnapshot } from './recovery';
import { clearSettings } from './settings';

/**
 * The local database.
 *
 * Every byte this app remembers lives here, in IndexedDB, on the device. There
 * is no server to upload to and no code path in this layer that opens a socket.
 * That is the entire product promise, so connections are opened in exactly one
 * place and `clearAllLocalData` is the single switch that undoes all of it.
 *
 * Blobs, not ArrayBuffers, are stored for binary payloads: browsers can spill a
 * Blob to disk instead of pinning it in the tab's heap, which matters when a
 * recovery snapshot holds a 60 MB source PDF.
 */

export const DB_NAME = 'private-pdf-studio';
export const DB_VERSION = 1;

export interface StoredAsset {
  readonly id: AssetId;
  readonly blob: Blob;
  readonly mimeType: string;
  /** Intrinsic pixel dimensions, so a placed object can keep its aspect ratio. */
  readonly width: number;
  readonly height: number;
  readonly byteLength: number;
  readonly createdAt: number;
  /**
   * Pins held outside the object model (clipboard, an image chosen in the picker
   * but not yet placed). The sweep in `assets.ts` keeps a pinned asset even when
   * no object references it; see `shouldKeepAsset`.
   */
  readonly refCount: number;
}

export interface StoredSignature {
  readonly id: string;
  readonly name: string;
  readonly blob: Blob;
  readonly width: number;
  readonly height: number;
  readonly createdAt: number;
  readonly lastUsedAt: number;
}

export interface StoredRecent {
  /** SHA-256 of the original file, so re-opening the same document updates in place. */
  readonly fingerprint: string;
  readonly fileName: string;
  readonly pageCount: number;
  readonly byteLength: number;
  readonly thumbnail: Blob | null;
  readonly openedAt: number;
}

export interface StoredSourceBlob {
  readonly id: SourceId;
  readonly blob: Blob;
  readonly fileName: string;
  readonly createdAt: number;
}

export interface PdfStudioDb extends DBSchema {
  assets: { key: AssetId; value: StoredAsset };
  signatures: { key: string; value: StoredSignature };
  recovery: { key: string; value: SessionSnapshot; indexes: { byUpdatedAt: number } };
  recent: { key: string; value: StoredRecent; indexes: { byOpenedAt: number } };
  sourceBlobs: { key: SourceId; value: StoredSourceBlob };
}

export type StoreName = keyof PdfStudioDb & string;

export const STORE_NAMES = [
  'assets',
  'signatures',
  'recovery',
  'recent',
  'sourceBlobs',
] as const satisfies readonly StoreName[];

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

let dbPromise: Promise<IDBPDatabase<PdfStudioDb>> | null = null;
let openHandle: IDBPDatabase<PdfStudioDb> | null = null;

/**
 * True when IndexedDB can be reached at all. False during SSR and in the
 * Firefox private windows that expose the API but reject every open request.
 */
export function isStorageAvailable(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

/**
 * Opens (once) and returns the connection.
 *
 * Memoised on the promise rather than the database so concurrent first callers
 * share one open request. A rejected open clears the memo, because the usual
 * cause is transient (another tab mid-upgrade) and a poisoned cache would keep
 * the app broken for the rest of the session.
 */
export function getDb(): Promise<IDBPDatabase<PdfStudioDb>> {
  if (!isStorageAvailable()) {
    return Promise.reject(
      new PdfStudioError('STORAGE_FAILED', { detail: 'IndexedDB is not available in this context' }),
    );
  }
  if (!dbPromise) {
    dbPromise = openDB<PdfStudioDb>(DB_NAME, DB_VERSION, {
      upgrade(database) {
        createStores(database);
      },
      blocked(currentVersion) {
        // Another tab holds an older connection open. Nothing to do but say so:
        // the open request stays pending until that tab closes or navigates.
        console.warn(
          `[storage] waiting for another tab holding database version ${currentVersion} open`,
        );
      },
      blocking() {
        // A newer version wants to upgrade. Holding the connection would hang
        // that tab indefinitely, so let go and reopen lazily on the next call.
        closeDb();
      },
      terminated() {
        // The browser killed the connection (memory pressure, or the user wiped
        // site data from settings). Drop the memo so the next call reconnects.
        dbPromise = null;
        openHandle = null;
      },
    })
      .then((database) => {
        openHandle = database;
        return database;
      })
      .catch((err: unknown) => {
        dbPromise = null;
        throw toStorageError(err, 'opening the local database');
      });
  }
  return dbPromise;
}

function createStores(database: IDBPDatabase<PdfStudioDb>): void {
  // Guarded by `contains` so a future version can add stores by appending to
  // this function rather than by branching on `oldVersion` in two places.
  if (!database.objectStoreNames.contains('assets')) {
    database.createObjectStore('assets', { keyPath: 'id' });
  }
  if (!database.objectStoreNames.contains('signatures')) {
    // Capped at 20 entries, so the LRU ordering is cheaper to compute in memory
    // than to maintain as an index.
    database.createObjectStore('signatures', { keyPath: 'id' });
  }
  if (!database.objectStoreNames.contains('recovery')) {
    const store = database.createObjectStore('recovery', { keyPath: 'sessionId' });
    // Pruning walks this index as a key cursor, which never deserialises a
    // snapshot's page and object arrays.
    store.createIndex('byUpdatedAt', 'updatedAt');
  }
  if (!database.objectStoreNames.contains('recent')) {
    const store = database.createObjectStore('recent', { keyPath: 'fingerprint' });
    // Both the "12 most recent" listing and LRU eviction read this in order.
    store.createIndex('byOpenedAt', 'openedAt');
  }
  if (!database.objectStoreNames.contains('sourceBlobs')) {
    database.createObjectStore('sourceBlobs', { keyPath: 'id' });
  }
}

/** Releases the connection. Safe to call when none is open. */
export function closeDb(): void {
  openHandle?.close();
  openHandle = null;
  dbPromise = null;
}

/**
 * Runs `op` against the connection and normalises whatever it throws.
 *
 * IndexedDB reports a full disk as a bare `DOMException`, which is useless in
 * front of a user; every storage path funnels through here so the UI always
 * gets STORAGE_QUOTA or STORAGE_FAILED and can offer the right way out.
 */
export async function withStorage<T>(
  detail: string,
  op: (db: IDBPDatabase<PdfStudioDb>) => Promise<T>,
): Promise<T> {
  const db = await getDb();
  try {
    return await op(db);
  } catch (err) {
    throw toStorageError(err, detail);
  }
}

// ---------------------------------------------------------------------------
// Error mapping
// ---------------------------------------------------------------------------

function readProp(err: unknown, key: string): unknown {
  if (typeof err !== 'object' || err === null || !(key in err)) return undefined;
  return (err as Record<string, unknown>)[key];
}

/**
 * Recognises "you are out of space" across engines.
 *
 * Chrome throws QuotaExceededError, Firefox historically threw
 * NS_ERROR_DOM_QUOTA_REACHED, and older WebKit reported only the legacy numeric
 * codes (22 for IndexedDB, 1014 for localStorage) with an unhelpful name.
 */
export function isQuotaExceeded(err: unknown): boolean {
  const name = readProp(err, 'name');
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;

  const code = readProp(err, 'code');
  if (code === 22 || code === 1014) return true;

  const message = readProp(err, 'message');
  if (typeof message !== 'string') return false;
  const lower = message.toLowerCase();
  return lower.includes('quota') || lower.includes('storage is full');
}

export function toStorageError(err: unknown, detail?: string): PdfStudioError {
  if (PdfStudioError.is(err)) return err;
  const message = err instanceof Error ? err.message : String(err);
  const context = detail ? `${detail}: ${message}` : message;
  return new PdfStudioError(isQuotaExceeded(err) ? 'STORAGE_QUOTA' : 'STORAGE_FAILED', {
    cause: err,
    detail: context,
  });
}

// ---------------------------------------------------------------------------
// Usage and wipe
// ---------------------------------------------------------------------------

export interface LocalStorageUsage {
  readonly usageBytes: number;
  /** 0 when the browser declines to report a quota. */
  readonly quotaBytes: number;
  /** Fraction of the quota in use, 0..1. Zero when the quota is unknown. */
  readonly fraction: number;
  /** True when the origin has been granted persistent storage. */
  readonly persisted: boolean;
}

/**
 * Best-effort usage figures for the privacy panel. Null when the browser has no
 * Storage Manager; the numbers it does report cover the whole origin (including
 * the cached pdf.js worker), so the UI labels them as an estimate.
 */
export async function estimateUsage(): Promise<LocalStorageUsage | null> {
  if (typeof navigator === 'undefined') return null;
  const manager = navigator.storage;
  if (!manager || typeof manager.estimate !== 'function') return null;
  try {
    const estimate = await manager.estimate();
    const usageBytes = estimate.usage ?? 0;
    const quotaBytes = estimate.quota ?? 0;
    const persisted =
      typeof manager.persisted === 'function' ? await manager.persisted() : false;
    return {
      usageBytes,
      quotaBytes,
      fraction: quotaBytes > 0 ? Math.min(1, usageBytes / quotaBytes) : 0,
      persisted,
    };
  } catch {
    return null;
  }
}

/**
 * Erases everything: assets, signatures, recovery snapshots, recovery source
 * PDFs, the recent list and the "pps:" preferences. This is what the privacy
 * panel's "Clear local data" button calls, and afterwards nothing about any
 * document the user opened remains on the device.
 */
export async function clearAllLocalData(): Promise<void> {
  // Preferences first: they must go even when IndexedDB itself is unavailable.
  clearSettings();
  if (!isStorageAvailable()) return;

  // Imported lazily to keep the dependency one-way (assets.ts owns the object
  // URL cache and depends on this module). Stale blob: URLs would otherwise
  // outlive the data they point at.
  const { revokeAllAssetObjectUrls } = await import('./assets');
  revokeAllAssetObjectUrls();

  await withStorage('clearing local data', async (db) => {
    const tx = db.transaction(STORE_NAMES, 'readwrite');
    await Promise.all([
      tx.objectStore('assets').clear(),
      tx.objectStore('signatures').clear(),
      tx.objectStore('recovery').clear(),
      tx.objectStore('recent').clear(),
      tx.objectStore('sourceBlobs').clear(),
      tx.done,
    ]);
  });
}
