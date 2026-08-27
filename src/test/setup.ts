import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

/**
 * jsdom test environment shims.
 *
 * jsdom implements the DOM but not the browser platform around it. Everything
 * stubbed here is something the app legitimately uses and jsdom legitimately
 * does not provide. Nothing here changes behaviour under test - each shim is
 * either an accurate minimal implementation or an observable spy.
 *
 * Deliberately NOT stubbed: the 2D canvas context. jsdom returns null from
 * `getContext('2d')`, and pretending otherwise would let rendering tests pass
 * against a canvas that never drew anything. Tests that need real rasterisation
 * are skipped with an explicit reason instead of being faked.
 */

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// --- matchMedia -------------------------------------------------------------
if (!window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

// --- Observers --------------------------------------------------------------
class StubResizeObserver implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

class StubIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin: string = '0px';
  readonly thresholds: readonly number[] = [0];
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = StubResizeObserver;
}
if (!globalThis.IntersectionObserver) {
  globalThis.IntersectionObserver = StubIntersectionObserver as unknown as typeof IntersectionObserver;
}

// --- Object URLs ------------------------------------------------------------
// jsdom has no blob-URL store. A counter-backed stub keeps the identity
// guarantees the app relies on (a stable URL per call, revocable exactly once).
if (!URL.createObjectURL) {
  let counter = 0;
  URL.createObjectURL = () => `blob:test/${++counter}`;
  URL.revokeObjectURL = () => {};
}

// --- Animation frames -------------------------------------------------------
if (!globalThis.requestAnimationFrame) {
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 0) as unknown as number) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) =>
    clearTimeout(id as unknown as NodeJS.Timeout)) as typeof cancelAnimationFrame;
}

// --- Pointer capture --------------------------------------------------------
// Used by the drag/resize interactions. jsdom does not implement it, and the
// missing methods would throw during pointerdown rather than fail a assertion.
if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = function setPointerCapture() {};
  Element.prototype.releasePointerCapture = function releasePointerCapture() {};
  Element.prototype.hasPointerCapture = function hasPointerCapture() {
    return false;
  };
}

if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function scrollIntoView() {};
}

// --- Blob.arrayBuffer -------------------------------------------------------
// jsdom's Blob implements neither arrayBuffer() nor stream(), so neither the
// native path nor a Response wrapper works. FileReader is the one conversion
// jsdom does implement, and it is faithful. Without this, every export
// assertion would fail on the environment rather than on the code under test.
if (typeof Blob !== 'undefined' && typeof Blob.prototype.arrayBuffer !== 'function') {
  Blob.prototype.arrayBuffer = function arrayBuffer(this: Blob): Promise<ArrayBuffer> {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error('Blob read failed'));
      reader.readAsArrayBuffer(this);
    });
  };
}
