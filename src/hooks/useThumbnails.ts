'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PageId, WorkingPage } from '@/types/document';
import { CancellationToken, createLimiter } from '@/lib/utils/async';
import { getSource } from '@/lib/pdf/loader';
import { renderPageToBitmap } from '@/lib/pdf/renderer';

/**
 * Thumbnail rendering for the page organiser.
 *
 * Three things keep this cheap on a large document:
 *
 *   1. Thumbnails render at a fixed small edge, not at page resolution. A
 *      160px thumbnail is ~100 KB of pixels against ~11 MB for a full page.
 *   2. Only thumbnails the rail has actually asked for are produced, driven by
 *      an IntersectionObserver in the panel. Opening a 400-page document does
 *      not render 400 thumbnails.
 *   3. Results are cached by a key that includes the rotation, so rotating one
 *      page re-renders that page and nothing else.
 *
 * `ImageBitmap` is used rather than a data URL: it can be handed straight to
 * `drawImage`, costs no base64 inflation, and - the part that matters - can be
 * explicitly `close()`d when the cache evicts it.
 */

const THUMBNAIL_EDGE_PX = 220;
/** Bounded so a long scroll through a big document cannot grow without limit. */
const CACHE_LIMIT = 80;

interface CacheEntry {
  readonly key: string;
  readonly bitmap: ImageBitmap;
  readonly width: number;
  readonly height: number;
}

function thumbnailKey(page: WorkingPage): string {
  return `${page.id}:${page.sourceId ?? 'blank'}:${page.sourceIndex}:${page.rotation}`;
}

export interface Thumbnail {
  readonly bitmap: ImageBitmap;
  readonly width: number;
  readonly height: number;
}

export function useThumbnails() {
  const cacheRef = useRef(new Map<string, CacheEntry>());
  const pendingRef = useRef(new Map<string, Promise<void>>());
  const tokenRef = useRef(new CancellationToken());
  const limitRef = useRef(createLimiter(2));
  const [version, setVersion] = useState(0);

  // Everything is torn down on unmount: bitmaps are a real allocation and the
  // browser will not reclaim them just because React dropped the component.
  useEffect(() => {
    const cache = cacheRef.current;
    const token = tokenRef.current;
    return () => {
      token.cancel();
      for (const entry of cache.values()) entry.bitmap.close();
      cache.clear();
    };
  }, []);

  const request = useCallback((page: WorkingPage) => {
    const key = thumbnailKey(page);
    if (cacheRef.current.has(key) || pendingRef.current.has(key)) return;

    // A blank inserted page has nothing to rasterise; the panel draws its
    // placeholder directly.
    if (!page.sourceId) return;

    const source = getSource(page.sourceId);
    if (!source) return;

    const task = limitRef.current(async () => {
      if (tokenRef.current.isCancelled) return;
      const { bitmap, width, height } = await renderPageToBitmap({
        doc: source.doc,
        pageNumber: page.sourceIndex + 1,
        userRotation: page.rotation,
        scale: 1,
        dpr: 1,
        maxEdgePx: THUMBNAIL_EDGE_PX,
        token: tokenRef.current,
      });

      if (tokenRef.current.isCancelled) {
        bitmap.close();
        return;
      }

      evictIfNeeded(cacheRef.current);
      cacheRef.current.set(key, { key, bitmap, width, height });
      setVersion((v) => v + 1);
    })
      .catch(() => {
        // A page that will not render simply has no thumbnail; the panel shows
        // its placeholder and the document is otherwise unaffected.
      })
      .finally(() => {
        pendingRef.current.delete(key);
      });

    pendingRef.current.set(key, task);
  }, []);

  const get = useCallback(
    (page: WorkingPage): Thumbnail | null => {
      const entry = cacheRef.current.get(thumbnailKey(page));
      return entry ? { bitmap: entry.bitmap, width: entry.width, height: entry.height } : null;
    },
    // `version` is a dependency so consumers re-read the cache when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version],
  );

  /** Drops thumbnails for pages that no longer exist. */
  const prune = useCallback((pages: readonly WorkingPage[]) => {
    const live = new Set(pages.map(thumbnailKey));
    for (const [key, entry] of cacheRef.current) {
      if (live.has(key)) continue;
      entry.bitmap.close();
      cacheRef.current.delete(key);
    }
  }, []);

  return { request, get, prune, version };
}

function evictIfNeeded(cache: Map<string, CacheEntry>): void {
  if (cache.size < CACHE_LIMIT) return;
  // Map preserves insertion order, so the oldest entry is the first key.
  const oldest = cache.keys().next();
  if (oldest.done) return;
  const entry = cache.get(oldest.value);
  if (entry) {
    entry.bitmap.close();
    cache.delete(oldest.value);
  }
}

/**
 * Paints an ImageBitmap into a canvas element.
 *
 * A small component-level helper rather than an `<img>`: an ImageBitmap has no
 * URL to point an image element at, and converting it to one would undo the
 * memory advantage of using bitmaps in the first place.
 */
export function useBitmapCanvas(
  bitmap: ImageBitmap | null,
): (canvas: HTMLCanvasElement | null) => void {
  return useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas || !bitmap) return;
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0);
    },
    [bitmap],
  );
}

export type { PageId };
