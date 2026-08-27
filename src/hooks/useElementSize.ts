'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Size } from '@/types/geometry';
import { cappedDevicePixelRatio } from '@/lib/utils/platform';

/**
 * Observes an element's content-box size.
 *
 * `ResizeObserver` rather than a window resize listener, because the viewport
 * is not the only thing that changes the stage: opening the sidebar, rotating
 * the device, and the Android keyboard appearing all resize the container
 * without a window resize event.
 */
export function useElementSize<T extends HTMLElement>(): [
  React.RefObject<T | null>,
  Size,
] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });

  useIsomorphicLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    const apply = (width: number, height: number) => {
      setSize((prev) =>
        Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5
          ? prev
          : { width, height },
      );
    };

    // Measure once, synchronously, before paint.
    //
    // ResizeObserver callbacks are delivered as part of the rendering
    // lifecycle, so a document laid out in a tab that is not currently
    // producing frames - a background tab, a hidden pane, a headless capture -
    // would never receive its first observation and the stage would stay empty.
    // Reading the box here also removes a frame of latency on the normal path,
    // where the alternative is rendering one empty frame before the observer
    // reports.
    const rect = element.getBoundingClientRect();
    apply(rect.width, rect.height);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      // `contentRect` is already the content box and is cheaper than a layout
      // read via getBoundingClientRect on every frame of a drag-resize.
      apply(entry.contentRect.width, entry.contentRect.height);
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, size];
}

/**
 * `useLayoutEffect` on the client, `useEffect` on the server.
 *
 * A bare `useLayoutEffect` warns during SSR because it cannot run there; this
 * keeps the synchronous pre-paint measurement on the client without the noise.
 */
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * The device pixel ratio, kept current across monitor changes.
 *
 * `devicePixelRatio` does not fire a change event; the documented technique is
 * a one-shot media query at the current ratio, re-armed each time it fires.
 * Dragging a window between a laptop screen and an external monitor otherwise
 * leaves every page canvas rendered at the wrong resolution.
 */
export function useDevicePixelRatio(max = 2): number {
  const [dpr, setDpr] = useState(() => cappedDevicePixelRatio(max));

  useEffect(() => {
    let media: MediaQueryList | null = null;
    let cancelled = false;

    const arm = () => {
      if (cancelled) return;
      const current = window.devicePixelRatio || 1;
      setDpr(cappedDevicePixelRatio(max));
      media?.removeEventListener('change', arm);
      media = window.matchMedia(`(resolution: ${current}dppx)`);
      media.addEventListener('change', arm);
    };

    arm();
    return () => {
      cancelled = true;
      media?.removeEventListener('change', arm);
    };
  }, [max]);

  return dpr;
}

/** True once the component has mounted on the client. */
export function useIsMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

/**
 * Tracks a media query.
 *
 * Returns `false` during SSR and on the first client render so the markup
 * matches, then updates. Components that would look wrong in the interim
 * should gate on `useIsMounted` as well.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(query);
    setMatches(media.matches);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}

/** The app's single breakpoint between the phone layout and the desktop one. */
export function useIsMobile(): boolean {
  return useMediaQuery('(max-width: 767px)');
}

export function useIsCoarsePointer(): boolean {
  return useMediaQuery('(pointer: coarse)');
}

/**
 * A ref whose `.current` always holds the latest value.
 * Lets an effect or event handler read fresh state without listing it as a
 * dependency, which is what keeps pointer handlers from being torn down and
 * rebuilt on every frame of a drag.
 */
export function useLatest<T>(value: T): React.MutableRefObject<T> {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** A stable callback that always invokes the latest function passed in. */
export function useEventCallback<A extends unknown[], R>(
  fn: (...args: A) => R,
): (...args: A) => R {
  const ref = useLatest(fn);
  return useCallback((...args: A) => ref.current(...args), [ref]);
}
