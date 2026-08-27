'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SearchMatch } from '@/types/document';
import type { EditorObject } from '@/types/objects';
import { MAX_ZOOM, MIN_ZOOM } from '@/types/editor';
import { clamp } from '@/types/geometry';
import { type PageLayout, pageRectToScreen, scaleToZoom } from '@/lib/coordinates';
import { rafThrottle } from '@/lib/utils/async';
import { cn } from '@/lib/utils/cn';
import {
  PAGE_GAP,
  STAGE_PADDING,
  pageAtScroll,
  scrollTopForPage,
  usePageLayouts,
  visibleRange,
} from '@/hooks/usePageLayouts';
import { useDevicePixelRatio, useElementSize } from '@/hooks/useElementSize';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { PageCanvas } from './PageCanvas';
import { PageOverlay } from './PageOverlay';

/**
 * The document stage.
 *
 * Virtualised: only pages within one screen of the viewport are mounted, so a
 * 500-page document costs the same as a 5-page one in DOM nodes and canvases.
 * Page positions come from `usePageLayouts` rather than from measuring the DOM,
 * which is what allows the scroll height to be correct before anything has
 * rendered.
 *
 * The stage is deliberately dark in both themes. A white page needs a darker
 * surround to read as a sheet of paper, and judging contrast while editing is
 * much harder against a light grey background.
 */

export function PdfViewer() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [stageRef, viewport] = useElementSize<HTMLDivElement>();
  const dpr = useDevicePixelRatio(2);
  const [scrollTop, setScrollTop] = useState(0);

  const pages = useDocumentStore((s) => s.pages);
  const objects = useDocumentStore((s) => s.objects);

  const zoom = useUiStore((s) => s.view.zoom);
  const zoomMode = useUiStore((s) => s.view.zoomMode);
  const currentPageIndex = useUiStore((s) => s.view.currentPageIndex);
  const setCurrentPage = useUiStore((s) => s.setCurrentPage);
  const setZoom = useUiStore((s) => s.setZoom);
  const searchMatches = useUiStore((s) => s.searchMatches);
  const searchIndex = useUiStore((s) => s.searchIndex);

  const geometry = usePageLayouts({ pages, viewport, zoom, zoomMode, dpr });

  // Group objects by page once per change, rather than filtering the whole list
  // inside every mounted page.
  const objectsByPage = useMemo(() => {
    const map = new Map<string, EditorObject[]>();
    for (const object of objects) {
      const list = map.get(object.pageId);
      if (list) list.push(object);
      else map.set(object.pageId, [object]);
    }
    return map;
  }, [objects]);

  const matchesByPage = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    for (const match of searchMatches) {
      const list = map.get(match.pageId);
      if (list) list.push(match);
      else map.set(match.pageId, [match]);
    }
    return map;
  }, [searchMatches]);

  const range = visibleRange(geometry.placements, scrollTop, viewport.height, 1);

  // ---- scroll tracking -----------------------------------------------------

  const onScroll = useMemo(
    () =>
      rafThrottle((top: number, height: number) => {
        setScrollTop(top);
        const index = pageAtScroll(geometry.placements, top, height);
        setCurrentPage(index);
      }),
    [geometry.placements, setCurrentPage],
  );

  useEffect(() => () => onScroll.cancel(), [onScroll]);

  // ---- programmatic navigation --------------------------------------------

  const scrollToPage = useCallback(
    (index: number, behavior: ScrollBehavior = 'smooth') => {
      const element = scrollRef.current;
      if (!element) return;
      element.scrollTo({ top: scrollTopForPage(geometry.placements, index), behavior });
    },
    [geometry.placements],
  );

  // Jumping to a page from the thumbnail rail or the page field.
  const requestedPage = useUiStore((s) => s.view.currentPageIndex);
  const lastRequested = useRef(requestedPage);
  useEffect(() => {
    if (lastRequested.current === requestedPage) return;
    lastRequested.current = requestedPage;
    const placement = geometry.placements[requestedPage];
    if (!placement) return;
    // Only scroll when the target is not already comfortably in view, so
    // ordinary scrolling does not fight the indicator.
    const top = placement.top;
    const bottom = top + placement.size.height;
    if (top < scrollTop || bottom > scrollTop + viewport.height) {
      scrollToPage(requestedPage);
    }
  }, [requestedPage, geometry.placements, scrollTop, viewport.height, scrollToPage]);

  // Bring the active search match into view.
  useEffect(() => {
    const match = searchMatches[searchIndex];
    if (!match) return;
    const placement = geometry.placements[match.pageIndex];
    const element = scrollRef.current;
    if (!placement || !element) return;

    const first = match.rects[0];
    const offsetInPage = first ? first.y * geometry.scale : 0;
    element.scrollTo({
      top: Math.max(0, placement.top + offsetInPage - viewport.height / 3),
      behavior: 'smooth',
    });
  }, [searchIndex, searchMatches, geometry.placements, geometry.scale, viewport.height]);

  // ---- zoom gestures -------------------------------------------------------

  const onWheel = useCallback(
    (event: React.WheelEvent<HTMLDivElement>) => {
      // Ctrl+wheel is the browser's pinch-zoom signal on a trackpad, and the
      // convention for zoom in every document viewer.
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * 0.002);
      setZoom(clamp(scaleToZoom(geometry.scale) * factor, MIN_ZOOM, MAX_ZOOM));
    },
    [geometry.scale, setZoom],
  );

  // The wheel listener has to be non-passive to be able to preventDefault, and
  // React attaches wheel handlers passively.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const handler = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
    };
    element.addEventListener('wheel', handler, { passive: false });
    return () => element.removeEventListener('wheel', handler);
  }, []);

  const pinch = useRef<{ startDistance: number; startZoom: number } | null>(null);
  const activePointers = useRef(new Map<number, { x: number; y: number }>());

  const onPointerDown = useCallback((event: React.PointerEvent) => {
    if (event.pointerType !== 'touch') return;
    activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }, []);

  const onPointerMoveStage = useCallback(
    (event: React.PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      const pointers = activePointers.current;
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (pointers.size !== 2) return;
      const [a, b] = [...pointers.values()];
      if (!a || !b) return;
      const distance = Math.hypot(b.x - a.x, b.y - a.y);

      if (!pinch.current) {
        pinch.current = { startDistance: distance, startZoom: scaleToZoom(geometry.scale) };
        return;
      }
      const ratio = distance / Math.max(pinch.current.startDistance, 1);
      setZoom(clamp(pinch.current.startZoom * ratio, MIN_ZOOM, MAX_ZOOM));
    },
    [geometry.scale, setZoom],
  );

  const onPointerUpStage = useCallback((event: React.PointerEvent) => {
    activePointers.current.delete(event.pointerId);
    if (activePointers.current.size < 2) pinch.current = null;
  }, []);

  if (pages.length === 0) return null;

  return (
    <div
      ref={scrollRef}
      onScroll={(e) => onScroll(e.currentTarget.scrollTop, e.currentTarget.clientHeight)}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMoveStage}
      onPointerUp={onPointerUpStage}
      onPointerCancel={onPointerUpStage}
      className="scrollbar-slim relative h-full w-full overflow-auto bg-stage"
      // A labelled, focusable region so keyboard users can scroll the document
      // without first clicking inside it.
      tabIndex={0}
      role="region"
      aria-label="Document pages"
      style={{ overscrollBehavior: 'contain' }}
    >
      <div ref={stageRef} className="absolute inset-0 -z-10" aria-hidden="true" />

      <div
        style={{ height: geometry.contentHeight, width: Math.max(geometry.contentWidth + STAGE_PADDING * 2, viewport.width) }}
        className="relative mx-auto"
      >
        {geometry.placements.map((placement) => {
          const mounted = placement.index >= range.start && placement.index <= range.end;
          const page = pages[placement.index];
          if (!page) return null;

          return (
            <div
              key={placement.pageId}
              data-page-index={placement.index}
              style={{
                position: 'absolute',
                top: placement.top,
                left: '50%',
                marginLeft: -placement.size.width / 2,
                width: placement.size.width,
                height: placement.size.height,
              }}
              className={cn(
                'bg-white shadow-page ring-1 ring-black/20',
                placement.index === currentPageIndex && 'ring-2 ring-accent/60',
              )}
            >
              {mounted ? (
                <>
                  <PageCanvas
                    page={page}
                    layout={placement.layout}
                    pageNumber={placement.index + 1}
                    active
                  />
                  <SearchHighlights
                    matches={matchesByPage.get(placement.pageId) ?? []}
                    activeMatch={searchMatches[searchIndex] ?? null}
                    layout={placement.layout}
                  />
                  <PageOverlay
                    page={page}
                    layout={placement.layout}
                    pageNumber={placement.index + 1}
                    objects={objectsByPage.get(placement.pageId) ?? []}
                  />
                </>
              ) : (
                // Placeholder keeps the scroll height stable and gives the page
                // a visible identity while it is outside the mounted window.
                <div className="grid h-full w-full place-items-center bg-white">
                  <span className="text-xs text-slate-400">Page {placement.index + 1}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Spacer so the last page can scroll clear of a mobile bottom toolbar. */}
      <div className="h-24 md:h-0" aria-hidden="true" style={{ marginTop: -PAGE_GAP }} />
    </div>
  );
}

function SearchHighlights({
  matches,
  activeMatch,
  layout,
}: {
  matches: readonly SearchMatch[];
  activeMatch: SearchMatch | null;
  layout: PageLayout;
}) {
  if (matches.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {matches.map((match) =>
        match.rects.map((rect, i) => {
          const screen = pageRectToScreen(rect, layout);
          const isActive =
            activeMatch !== null &&
            activeMatch.pageId === match.pageId &&
            activeMatch.charStart === match.charStart;
          return (
            <div
              key={`${match.charStart}-${i}`}
              style={{
                position: 'absolute',
                left: screen.x,
                top: screen.y,
                width: screen.width,
                height: screen.height,
              }}
              className={cn(
                'rounded-[1px] mix-blend-multiply',
                isActive ? 'bg-orange-400/70 ring-1 ring-orange-600' : 'bg-yellow-300/60',
              )}
            />
          );
        }),
      )}
    </div>
  );
}
