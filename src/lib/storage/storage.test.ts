import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { SourceId } from '@/types/document';
import type { AssetId } from '@/types/objects';

import { shouldKeepAsset } from './assets';
import { isQuotaExceeded, toStorageError, type StoredAsset, type StoredRecent } from './db';
import {
  MAX_RECENT,
  mergeRecentEntry,
  selectRecentEvictions,
  sortRecentNewestFirst,
} from './recent';
import {
  orphanedSourceIds,
  selectSnapshotsToPrune,
  SNAPSHOT_MAX_AGE_MS,
  SNAPSHOT_MAX_COUNT,
} from './recovery';
import {
  clearSettings,
  readSetting,
  removeSetting,
  SETTINGS_PREFIX,
  writeSetting,
} from './settings';
import { MAX_SIGNATURES, selectSignatureEvictions, sortSignaturesForDisplay } from './signatures';

/**
 * The eviction, LRU and pruning rules are exported as pure functions and tested
 * directly, with only thin IndexedDB calls left around them.
 *
 * That split is worth having on its own terms - the rules are where the bugs
 * live ("does a fresh snapshot get pruned when three older ones exist?") and
 * they are answerable in microseconds without a database, a transaction or a
 * cleanup step. It happens to also mean these tests need no IndexedDB
 * implementation in jsdom, but the factoring would be right either way.
 */

const asset = (id: string, refCount = 0): Pick<StoredAsset, 'id' | 'refCount'> => ({
  id: id as AssetId,
  refCount,
});

const src = (id: string): SourceId => id as SourceId;

describe('quota detection', () => {
  it('recognises the name each engine uses', () => {
    expect(isQuotaExceeded({ name: 'QuotaExceededError' })).toBe(true);
    expect(isQuotaExceeded({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
  });

  it('recognises the legacy numeric codes', () => {
    expect(isQuotaExceeded({ name: 'Error', code: 22 })).toBe(true);
    expect(isQuotaExceeded({ name: 'Error', code: 1014 })).toBe(true);
  });

  it('falls back to the message', () => {
    expect(isQuotaExceeded(new Error('The quota has been exceeded.'))).toBe(true);
    expect(isQuotaExceeded(new Error('storage is full'))).toBe(true);
  });

  it('does not fire on unrelated failures', () => {
    expect(isQuotaExceeded(new Error('Invalid PDF structure'))).toBe(false);
    expect(isQuotaExceeded(null)).toBe(false);
    expect(isQuotaExceeded('quota')).toBe(false);
  });

  it('maps onto the two storage error codes', () => {
    expect(toStorageError({ name: 'QuotaExceededError' }).code).toBe('STORAGE_QUOTA');
    expect(toStorageError(new Error('database closed')).code).toBe('STORAGE_FAILED');
  });

  it('keeps an existing PdfStudioError untouched', () => {
    const original = toStorageError(new Error('boom'), 'writing');
    expect(toStorageError(original)).toBe(original);
  });
});

describe('asset sweep rule', () => {
  it('keeps assets a live object references', () => {
    const live = new Set<AssetId>([  'a' as AssetId ]);
    expect(shouldKeepAsset(asset('a'), live)).toBe(true);
    expect(shouldKeepAsset(asset('b'), live)).toBe(false);
  });

  it('keeps pinned assets nothing references yet', () => {
    const live = new Set<AssetId>();
    expect(shouldKeepAsset(asset('clipboard', 1), live)).toBe(true);
    expect(shouldKeepAsset(asset('clipboard', 0), live)).toBe(false);
  });
});

describe('signature eviction', () => {
  const entries = Array.from({ length: 25 }, (_, i) => ({
    id: `sig-${i}`,
    createdAt: 1_000 + i,
    lastUsedAt: 1_000 + i,
  }));

  it('does nothing below the cap', () => {
    expect(selectSignatureEvictions(entries.slice(0, MAX_SIGNATURES))).toEqual([]);
  });

  it('evicts the least recently used down to the cap', () => {
    const evicted = selectSignatureEvictions(entries);
    expect(evicted).toHaveLength(entries.length - MAX_SIGNATURES);
    expect(evicted).toEqual(['sig-4', 'sig-3', 'sig-2', 'sig-1', 'sig-0']);
  });

  it('spares an old signature that was used recently', () => {
    const revived = entries.map((e) =>
      e.id === 'sig-0' ? { ...e, lastUsedAt: 9_999 } : e,
    );
    expect(selectSignatureEvictions(revived)).not.toContain('sig-0');
    expect(selectSignatureEvictions(revived)).toContain('sig-5');
  });

  it('orders the picker most recently used first, newest wins a tie', () => {
    const sorted = sortSignaturesForDisplay([
      { id: 'old', createdAt: 1, lastUsedAt: 5 },
      { id: 'fresh', createdAt: 9, lastUsedAt: 9 },
      { id: 'tied', createdAt: 4, lastUsedAt: 9 },
    ]);
    expect(sorted.map((e) => e.id)).toEqual(['fresh', 'tied', 'old']);
  });

  it('evicts everything when the cap is zero', () => {
    expect(selectSignatureEvictions(entries.slice(0, 2), 0)).toEqual(['sig-0', 'sig-1']);
  });
});

describe('recent list', () => {
  const recent = (fingerprint: string, openedAt: number) => ({ fingerprint, openedAt });

  it('sorts newest first', () => {
    const sorted = sortRecentNewestFirst([recent('a', 1), recent('c', 3), recent('b', 2)]);
    expect(sorted.map((e) => e.fingerprint)).toEqual(['c', 'b', 'a']);
  });

  it('leaves the source array untouched', () => {
    const input = [recent('a', 1), recent('b', 2)];
    sortRecentNewestFirst(input);
    expect(input.map((e) => e.fingerprint)).toEqual(['a', 'b']);
  });

  it('evicts the oldest beyond the cap', () => {
    const entries = Array.from({ length: MAX_RECENT + 3 }, (_, i) => recent(`f-${i}`, i));
    expect(selectRecentEvictions(entries)).toEqual(['f-2', 'f-1', 'f-0']);
  });

  it('keeps the existing thumbnail when a re-open supplies none', () => {
    const thumbnail = new Blob(['thumb'], { type: 'image/webp' });
    const existing: StoredRecent = {
      fingerprint: 'abc',
      fileName: 'contract.pdf',
      pageCount: 12,
      byteLength: 4_096,
      thumbnail,
      openedAt: 100,
    };
    const merged = mergeRecentEntry(
      existing,
      { fingerprint: 'abc', fileName: 'contract (1).pdf', pageCount: 12, byteLength: 4_096 },
      500,
    );
    expect(merged.thumbnail).toBe(thumbnail);
    expect(merged.openedAt).toBe(500);
    expect(merged.fileName).toBe('contract (1).pdf');
  });

  it('accepts a fresh thumbnail and a first sighting', () => {
    const thumbnail = new Blob(['thumb']);
    const merged = mergeRecentEntry(
      null,
      { fingerprint: 'abc', fileName: 'a.pdf', pageCount: 1, byteLength: 10, thumbnail },
      42,
    );
    expect(merged).toEqual({
      fingerprint: 'abc',
      fileName: 'a.pdf',
      pageCount: 1,
      byteLength: 10,
      thumbnail,
      openedAt: 42,
    });
  });
});

describe('snapshot pruning', () => {
  const now = 1_700_000_000_000;
  const snap = (sessionId: string, ageMs: number) => ({ sessionId, updatedAt: now - ageMs });

  it('keeps a full but fresh set', () => {
    const entries = Array.from({ length: SNAPSHOT_MAX_COUNT }, (_, i) => snap(`s-${i}`, i * 1_000));
    expect(selectSnapshotsToPrune(entries, now)).toEqual([]);
  });

  it('drops anything past the age limit however few there are', () => {
    const entries = [snap('stale', SNAPSHOT_MAX_AGE_MS + 1_000)];
    expect(selectSnapshotsToPrune(entries, now)).toEqual(['stale']);
  });

  it('drops the oldest once the count is exceeded', () => {
    const entries = [snap('newest', 0), snap('middle', 1_000), snap('older', 2_000), snap('oldest', 3_000)];
    expect(selectSnapshotsToPrune(entries, now, { maxCount: 3 })).toEqual(['oldest']);
  });

  it('never prunes the newest snapshot to make room', () => {
    const entries = [snap('newest', 0), snap('a', 10), snap('b', 20), snap('c', 30)];
    expect(selectSnapshotsToPrune(entries, now, { maxCount: 1 })).toEqual(['a', 'b', 'c']);
  });

  it('lets a fresh snapshot survive a crowd of stale ones', () => {
    const entries = [
      snap('fresh', 0),
      snap('stale-1', SNAPSHOT_MAX_AGE_MS + 1),
      snap('stale-2', SNAPSHOT_MAX_AGE_MS + 2),
      snap('stale-3', SNAPSHOT_MAX_AGE_MS + 3),
      snap('stale-4', SNAPSHOT_MAX_AGE_MS + 4),
    ];
    const pruned = selectSnapshotsToPrune(entries, now);
    expect(pruned).not.toContain('fresh');
    expect(pruned).toHaveLength(4);
  });
});

describe('orphaned source blobs', () => {
  it('keeps sources another snapshot still points at', () => {
    expect(orphanedSourceIds([src('a'), src('b')], [src('b')])).toEqual([src('a')]);
  });

  it('de-duplicates sources shared by several removed snapshots', () => {
    expect(orphanedSourceIds([src('a'), src('a'), src('c')], [])).toEqual([src('a'), src('c')]);
  });

  it('returns nothing when everything is still referenced', () => {
    expect(orphanedSourceIds([src('a')], [src('a')])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// settings.ts against a stubbed localStorage
// ---------------------------------------------------------------------------

function memoryStorage(overrides: Partial<Storage> = {}): Storage {
  const map = new Map<string, string>();
  const api: Storage = {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
  return Object.assign(api, overrides);
}

function installStorage(descriptor: PropertyDescriptor): void {
  Object.defineProperty(window, 'localStorage', { configurable: true, ...descriptor });
}

describe('settings', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = memoryStorage();
    installStorage({ value: storage, writable: true });
  });

  afterEach(() => {
    installStorage({ value: memoryStorage(), writable: true });
  });

  it('round-trips a value under the pps namespace', () => {
    expect(writeSetting('theme', 'dark')).toBe(true);
    expect(storage.getItem(`${SETTINGS_PREFIX}theme`)).toBe('"dark"');
    expect(readSetting('theme', 'system')).toBe('dark');
  });

  it('returns the fallback when nothing is stored', () => {
    expect(readSetting('theme', 'system')).toBe('system');
    expect(readSetting('sidebarOpen', true)).toBe(true);
  });

  it('rejects a value of the wrong shape', () => {
    storage.setItem(`${SETTINGS_PREFIX}theme`, '"neon"');
    expect(readSetting('theme', 'system')).toBe('system');

    storage.setItem(`${SETTINGS_PREFIX}autosaveEnabled`, '"yes"');
    expect(readSetting('autosaveEnabled', false)).toBe(false);
  });

  it('rejects unparseable JSON without throwing', () => {
    storage.setItem(`${SETTINGS_PREFIX}zoomMode`, '{not json');
    expect(readSetting('zoomMode', 'fit-width')).toBe('fit-width');
  });

  it('distinguishes a stored null override from an absent one', () => {
    expect(writeSetting('reducedMotionOverride', null)).toBe(true);
    expect(readSetting('reducedMotionOverride', true)).toBe(null);
    expect(writeSetting('reducedMotionOverride', false)).toBe(true);
    expect(readSetting('reducedMotionOverride', true)).toBe(false);
  });

  it('validates the nested tool settings', () => {
    const valid = {
      text: {
        fontFamily: 'helvetica',
        fontSize: 14,
        bold: false,
        italic: false,
        underline: false,
        align: 'left',
        color: '#111111',
        lineHeight: 1.2,
        backgroundColor: null,
      },
      draw: { color: '#111111', strokeWidth: 2, highlighter: false },
      shape: {
        shape: 'rectangle',
        strokeColor: '#111111',
        strokeWidth: 1,
        fillColor: null,
        dash: [],
        cornerRadius: 0,
      },
      markup: { markup: 'highlight', color: '#fde047' },
      note: { color: '#fde047' },
      redact: { mode: 'cover', fillColor: '#000000', label: 'REDACTED' },
    };
    storage.setItem(`${SETTINGS_PREFIX}toolSettings`, JSON.stringify(valid));
    expect(readSetting('toolSettings', null as never)?.text.fontSize).toBe(14);

    // A build that dropped a tool section must not be handed back as valid.
    const { markup: _markup, ...incomplete } = valid;
    storage.setItem(`${SETTINGS_PREFIX}toolSettings`, JSON.stringify(incomplete));
    expect(readSetting('toolSettings', null as never)).toBe(null);
  });

  it('validates the persisted export options', () => {
    const options = {
      flattenAnnotations: true,
      flattenForms: false,
      removeMetadata: false,
      applyRedactions: true,
      applyWatermark: true,
      rasterDpi: 150 as const,
      rasterQuality: 0.92,
    };
    expect(writeSetting('lastExportOptions', options)).toBe(true);
    expect(readSetting('lastExportOptions', null as never)?.rasterDpi).toBe(150);

    storage.setItem(
      `${SETTINGS_PREFIX}lastExportOptions`,
      JSON.stringify({ ...options, rasterDpi: 72 }),
    );
    expect(readSetting('lastExportOptions', null as never)).toBe(null);
  });

  it('removes a single key', () => {
    writeSetting('theme', 'light');
    removeSetting('theme');
    expect(storage.getItem(`${SETTINGS_PREFIX}theme`)).toBe(null);
  });

  it('clears only its own namespace', () => {
    writeSetting('theme', 'dark');
    writeSetting('sidebarOpen', false);
    storage.setItem('unrelated', 'keep me');
    clearSettings();
    expect(storage.getItem(`${SETTINGS_PREFIX}theme`)).toBe(null);
    expect(storage.getItem(`${SETTINGS_PREFIX}sidebarOpen`)).toBe(null);
    expect(storage.getItem('unrelated')).toBe('keep me');
  });

  it('reports a failed write instead of throwing', () => {
    installStorage({
      value: memoryStorage({
        setItem: () => {
          throw Object.assign(new Error('exceeded the quota'), { name: 'QuotaExceededError' });
        },
      }),
      writable: true,
    });
    expect(writeSetting('theme', 'dark')).toBe(false);
  });

  it('degrades silently when localStorage itself is unreachable', () => {
    installStorage({
      get() {
        throw new Error('The operation is insecure.');
      },
    });
    expect(readSetting('theme', 'system')).toBe('system');
    expect(writeSetting('theme', 'dark')).toBe(false);
    expect(() => removeSetting('theme')).not.toThrow();
    expect(() => clearSettings()).not.toThrow();
  });
});
