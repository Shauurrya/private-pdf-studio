'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { PageId } from '@/types/document';
import { CancellationToken } from '@/lib/utils/async';
import { getSource } from '@/lib/pdf/loader';
import { DEFAULT_SEARCH_OPTIONS, extractPageText, searchTextLayers } from '@/lib/pdf/text';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';

/**
 * Document search.
 *
 * Text layers are extracted lazily and cached in the document store, so the
 * first search on a large document does the work and every later one is a
 * string scan over data already in memory. Extraction runs page by page with
 * yields between pages, which keeps typing in the search box responsive on a
 * 300-page file.
 *
 * A document with no extractable text is reported as such rather than as "no
 * results". That distinction matters: "not found" implies the text is not
 * there, when in fact the page is a scan and nothing has been searched at all.
 */

const DEBOUNCE_MS = 180;

export function useSearch() {
  const pages = useDocumentStore((s) => s.pages);
  const textLayers = useDocumentStore((s) => s.textLayers);
  const setTextLayer = useDocumentStore((s) => s.setTextLayer);

  const query = useUiStore((s) => s.searchQuery);
  const setSearchResults = useUiStore((s) => s.setSearchResults);
  const setSearching = useUiStore((s) => s.setSearching);

  const tokenRef = useRef<CancellationToken | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Ensures every page has a text layer, extracting the missing ones. */
  const ensureTextLayers = useCallback(
    async (token: CancellationToken) => {
      for (const page of pages) {
        token.throwIfCancelled();
        if (useDocumentStore.getState().textLayers.has(page.id)) continue;

        // A blank inserted page has no source and therefore no text.
        if (!page.sourceId) {
          setTextLayer(page.id, { pageId: page.id, text: '', runs: [], isEmpty: true });
          continue;
        }

        const source = getSource(page.sourceId);
        if (!source) continue;

        try {
          const layer = await extractPageText(source.doc, page.sourceIndex + 1, page.id, token);
          setTextLayer(page.id, layer);
        } catch {
          // One unreadable page must not abort the search across the rest.
          setTextLayer(page.id, { pageId: page.id, text: '', runs: [], isEmpty: true });
        }
      }
    },
    [pages, setTextLayer],
  );

  const run = useCallback(
    async (value: string) => {
      tokenRef.current?.cancel();
      if (value.trim().length === 0) {
        setSearchResults([]);
        return;
      }

      const token = new CancellationToken();
      tokenRef.current = token;
      setSearching(true);

      try {
        await ensureTextLayers(token);
        token.throwIfCancelled();

        const layers = useDocumentStore.getState().textLayers;
        const ordered = pages
          .map((page, pageIndex) => {
            const layer = layers.get(page.id);
            return layer ? { pageIndex, layer } : null;
          })
          .filter((entry): entry is { pageIndex: number; layer: NonNullable<ReturnType<typeof layers.get>> } => entry !== null);

        setSearchResults(searchTextLayers(ordered, value, DEFAULT_SEARCH_OPTIONS));
      } catch {
        // Cancellation is the normal path when the user keeps typing.
        if (!token.isCancelled) setSearchResults([]);
      } finally {
        if (tokenRef.current === token) {
          tokenRef.current = null;
          setSearching(false);
        }
      }
    },
    [ensureTextLayers, pages, setSearchResults, setSearching],
  );

  // Debounced so a fast typist does not queue one full document scan per
  // keystroke.
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void run(query), DEBOUNCE_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [query, run]);

  useEffect(() => () => tokenRef.current?.cancel(), []);

  /**
   * True when the document yielded no text on any page that has been scanned -
   * the signature of a scanned document that would need OCR.
   */
  const looksScanned =
    textLayers.size > 0 && [...textLayers.values()].every((layer) => layer.isEmpty);

  return { run, looksScanned, scannedPages: countScanned(textLayers) };
}

function countScanned(layers: ReadonlyMap<PageId, { isEmpty: boolean }>): number {
  let count = 0;
  for (const layer of layers.values()) if (layer.isEmpty) count += 1;
  return count;
}
