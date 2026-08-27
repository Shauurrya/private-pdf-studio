'use client';

import { useMemo } from 'react';
import type { WorkingPage } from '@/types/document';
import type { Size } from '@/types/geometry';
import { MAX_ZOOM, MIN_ZOOM, type ZoomMode } from '@/types/editor';
import {
  type PageLayout,
  displaySizeCss,
  fitPageScale,
  fitWidthScale,
  zoomToScale,
} from '@/lib/coordinates';

/**
 * Page layout and scroll geometry.
 *
 * Produces, for every page, the `PageLayout` the coordinate module needs plus
 * its vertical offset inside the scroll container. Offsets are computed here
 * rather than measured from the DOM so that:
 *
 *   - the scroll container has a known total height before anything renders,
 *     which is what makes virtualisation possible at all;
 *   - "scroll to page 87" is arithmetic rather than a search for a mounted
 *     element that may not exist yet;
 *   - mixed page sizes (an A3 landscape sheet in the middle of an A4 document)
 *     work without any special casing.
 */

export const PAGE_GAP = 16;
export const STAGE_PADDING = 24;

export interface PagePlacement {
  readonly pageId: WorkingPage['id'];
  readonly index: number;
  readonly layout: PageLayout;
  /** CSS size of the page box, after rotation and zoom. */
  readonly size: Size;
  /** Distance from the top of the scrollable content to this page's top edge. */
  readonly top: number;
}

export interface StageGeometry {
  readonly placements: readonly PagePlacement[];
  /** Total scrollable height, including padding and gaps. */
  readonly contentHeight: number;
  /** Widest page box; the content width when it exceeds the viewport. */
  readonly contentWidth: number;
  /** The scale actually in force, after resolving the zoom mode. */
  readonly scale: number;
  readonly effectiveZoom: number;
}

export interface UsePageLayoutsInput {
  readonly pages: readonly WorkingPage[];
  readonly viewport: Size;
  readonly zoom: number;
  readonly zoomMode: ZoomMode;
  readonly dpr: number;
}

export function usePageLayouts({
  pages,
  viewport,
  zoom,
  zoomMode,
  dpr,
}: UsePageLayoutsInput): StageGeometry {
  return useMemo(() => {
    if (pages.length === 0 || viewport.width === 0) {
      return { placements: [], contentHeight: 0, contentWidth: 0, scale: 1, effectiveZoom: zoom };
    }

    // Fit modes are resolved against the *widest* page rather than the current
    // one, so scrolling through a document with mixed page sizes does not
    // change the zoom underneath the user.
    const reference = widestPage(pages);
    const fitOptions = {
      viewport,
      padding: STAGE_PADDING,
      minZoom: zoomToScale(MIN_ZOOM),
      maxZoom: zoomToScale(MAX_ZOOM),
    };

    const scale =
      zoomMode === 'fit-width'
        ? fitWidthScale(reference, fitOptions)
        : zoomMode === 'fit-page'
          ? fitPageScale(reference, fitOptions)
          : zoomMode === 'actual'
            ? zoomToScale(1)
            : zoomToScale(zoom);

    const placements: PagePlacement[] = [];
    let top = STAGE_PADDING;
    let contentWidth = 0;

    for (let index = 0; index < pages.length; index++) {
      const page = pages[index] as WorkingPage;
      const layout: PageLayout = {
        baseSize: page.baseSize,
        rotation: page.rotation,
        scale,
        dpr,
        // Offsets are per-page-element, so anything converting a pointer
        // position subtracts the element's own client rect first.
        offset: { x: 0, y: 0 },
      };
      const size = displaySizeCss(layout);

      placements.push({ pageId: page.id, index, layout, size, top });
      top += size.height + PAGE_GAP;
      contentWidth = Math.max(contentWidth, size.width);
    }

    return {
      placements,
      contentHeight: top - PAGE_GAP + STAGE_PADDING,
      contentWidth,
      scale,
      effectiveZoom: scale / zoomToScale(1),
    };
  }, [pages, viewport, zoom, zoomMode, dpr]);
}

function widestPage(pages: readonly WorkingPage[]): { baseSize: Size; rotation: WorkingPage['rotation'] } {
  let best = pages[0] as WorkingPage;
  let bestWidth = 0;
  for (const page of pages) {
    const quarter = page.rotation === 90 || page.rotation === 270;
    const width = quarter ? page.baseSize.height : page.baseSize.width;
    if (width > bestWidth) {
      bestWidth = width;
      best = page;
    }
  }
  return { baseSize: best.baseSize, rotation: best.rotation };
}

/**
 * The slice of pages worth mounting.
 *
 * Pages outside the viewport plus an overscan margin are not rendered at all.
 * The margin is expressed in viewport heights so it adapts to the window: one
 * screen of pages either side is enough to hide the render latency during a
 * normal scroll without holding many full-resolution canvases at once.
 */
export function visibleRange(
  placements: readonly PagePlacement[],
  scrollTop: number,
  viewportHeight: number,
  overscanScreens = 1,
): { start: number; end: number } {
  if (placements.length === 0) return { start: 0, end: 0 };

  const margin = viewportHeight * overscanScreens;
  const from = scrollTop - margin;
  const to = scrollTop + viewportHeight + margin;

  let start = placements.length - 1;
  let end = 0;
  for (let i = 0; i < placements.length; i++) {
    const placement = placements[i] as PagePlacement;
    const bottom = placement.top + placement.size.height;
    if (bottom >= from && placement.top <= to) {
      if (i < start) start = i;
      if (i > end) end = i;
    }
  }

  // A scroll position past the end of a shrinking document would otherwise
  // yield an inverted range.
  if (start > end) return { start: 0, end: 0 };
  return { start, end };
}

/**
 * The page a user would say they are "on": the one covering the point a third
 * of the way down the viewport. Using the top edge instead makes the indicator
 * flip to the next page while most of the previous one is still on screen.
 */
export function pageAtScroll(
  placements: readonly PagePlacement[],
  scrollTop: number,
  viewportHeight: number,
): number {
  const probe = scrollTop + viewportHeight / 3;
  for (let i = placements.length - 1; i >= 0; i--) {
    const placement = placements[i] as PagePlacement;
    if (placement.top <= probe) return i;
  }
  return 0;
}

/** Scroll offset that brings a page to the top of the viewport. */
export function scrollTopForPage(placements: readonly PagePlacement[], index: number): number {
  const placement = placements[index];
  return placement ? Math.max(0, placement.top - STAGE_PADDING) : 0;
}
