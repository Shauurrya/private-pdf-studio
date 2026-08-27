import type { ObjectId, PageId, SourceId } from '@/types/document';
import type { AssetId } from '@/types/objects';

/**
 * Monotonic, collision-free-enough ids.
 *
 * `crypto.randomUUID` is preferred, but it is only exposed on secure origins;
 * `getRandomValues` covers the rest, and a counter-plus-timestamp is the last
 * resort so ids stay unique even in a jsdom test worker with neither.
 */
let counter = 0;

function randomSuffix(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID().replace(/-/g, '').slice(0, 16);
  }
  if (c && typeof c.getRandomValues === 'function') {
    const bytes = c.getRandomValues(new Uint8Array(8));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  counter += 1;
  return `${Date.now().toString(36)}${counter.toString(36)}`;
}

function makeId(prefix: string): string {
  counter += 1;
  return `${prefix}_${counter.toString(36)}_${randomSuffix()}`;
}

export const newSourceId = (): SourceId => makeId('src') as SourceId;
export const newPageId = (): PageId => makeId('pg') as PageId;
export const newObjectId = (): ObjectId => makeId('obj') as ObjectId;
export const newAssetId = (): AssetId => makeId('ast') as AssetId;
export const newToastId = (): string => makeId('tst');
export const newSessionId = (): string => makeId('ses');

/** SHA-256 of a byte buffer, hex-encoded. Used to fingerprint source files. */
export async function sha256Hex(bytes: Uint8Array | ArrayBuffer): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!subtle) {
    // Non-cryptographic fallback (FNV-1a over a sample) for insecure contexts.
    // Only ever used to dedupe recent-document entries, never for security.
    return fallbackFingerprint(view);
  }
  // `subtle.digest` needs a real ArrayBuffer view; slice() guarantees one that
  // is not a shared or offset view of a larger buffer.
  const copy = view.slice();
  const digest = await subtle.digest('SHA-256', copy.buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function fallbackFingerprint(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  const step = Math.max(1, Math.floor(bytes.length / 4096));
  for (let i = 0; i < bytes.length; i += step) {
    h ^= bytes[i] ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `fnv${(h >>> 0).toString(16)}${bytes.length.toString(16)}`;
}
