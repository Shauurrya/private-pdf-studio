/**
 * Platform and capability detection.
 *
 * Every function is safe to call during SSR (they all return a conservative
 * value when `window` is missing), because Next.js renders these components on
 * the server first and a `typeof window` slip here shows up as a hydration
 * mismatch rather than a crash.
 */

export const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';

/** True on Apple platforms, where the shortcut modifier is Cmd rather than Ctrl. */
export function isApplePlatform(): boolean {
  if (!isBrowser) return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform ?? navigator.platform ?? '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** The label to print in shortcut hints: the Command glyph or "Ctrl". */
export function modifierLabel(): string {
  return isApplePlatform() ? '⌘' : 'Ctrl';
}

/**
 * True when the event carries the platform's primary modifier.
 * Using `metaKey` on Apple and `ctrlKey` elsewhere is the difference between
 * shortcuts that feel native and shortcuts that feel ported.
 */
export function hasPrimaryModifier(e: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return isApplePlatform() ? e.metaKey : e.ctrlKey;
}

export function isAndroid(): boolean {
  return isBrowser && /android/i.test(navigator.userAgent);
}

/** True when the primary input is touch and there is no fine pointer. */
export function isTouchPrimary(): boolean {
  if (!isBrowser) return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

export function prefersReducedMotion(): boolean {
  if (!isBrowser) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Running inside a Capacitor native shell rather than a browser tab. */
export function isNativeShell(): boolean {
  if (!isBrowser) return false;
  const w = window as { Capacitor?: { isNativePlatform?: () => boolean } };
  return typeof w.Capacitor?.isNativePlatform === 'function' ? w.Capacitor.isNativePlatform() : false;
}

/** Running as an installed PWA rather than in a browser tab. */
export function isStandaloneDisplay(): boolean {
  if (!isBrowser) return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return window.matchMedia('(display-mode: standalone)').matches || iosStandalone;
}

/**
 * Device pixel ratio, capped.
 *
 * On a 3x phone screen an uncapped ratio makes an A4 page canvas about
 * 2500 x 3500 px = 35 MB of RGBA, per page. The visual gain past 2x on a
 * document is negligible; the memory cost is not.
 */
export function cappedDevicePixelRatio(max = 2): number {
  if (!isBrowser) return 1;
  return Math.min(max, Math.max(1, window.devicePixelRatio || 1));
}

export interface Capabilities {
  readonly offscreenCanvas: boolean;
  readonly workers: boolean;
  readonly indexedDb: boolean;
  readonly fileSystemAccess: boolean;
  readonly clipboardWrite: boolean;
  readonly createImageBitmap: boolean;
  readonly serviceWorker: boolean;
  readonly webShare: boolean;
  readonly memoryMeasurement: boolean;
}

export function detectCapabilities(): Capabilities {
  if (!isBrowser) {
    return {
      offscreenCanvas: false,
      workers: false,
      indexedDb: false,
      fileSystemAccess: false,
      clipboardWrite: false,
      createImageBitmap: false,
      serviceWorker: false,
      webShare: false,
      memoryMeasurement: false,
    };
  }
  return {
    offscreenCanvas:
      typeof OffscreenCanvas === 'function' &&
      // Safari exposes the constructor but not a usable 2d context.
      (() => {
        try {
          return new OffscreenCanvas(1, 1).getContext('2d') !== null;
        } catch {
          return false;
        }
      })(),
    workers: typeof Worker === 'function',
    indexedDb: typeof indexedDB !== 'undefined',
    fileSystemAccess: 'showOpenFilePicker' in window,
    clipboardWrite: typeof navigator.clipboard?.write === 'function',
    createImageBitmap: typeof createImageBitmap === 'function',
    serviceWorker: 'serviceWorker' in navigator,
    webShare: typeof navigator.share === 'function',
    memoryMeasurement:
      typeof (performance as Performance & { measureUserAgentSpecificMemory?: unknown })
        .measureUserAgentSpecificMemory === 'function',
  };
}

/**
 * Rough JS heap usage, when the browser exposes it. Chrome-only and imprecise,
 * so the inspector labels it as an estimate rather than a measurement.
 */
export function readHeapEstimate(): { usedBytes: number; limitBytes: number } | null {
  if (!isBrowser) return null;
  const mem = (performance as Performance & {
    memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
  }).memory;
  if (!mem) return null;
  return { usedBytes: mem.usedJSHeapSize, limitBytes: mem.jsHeapSizeLimit };
}
