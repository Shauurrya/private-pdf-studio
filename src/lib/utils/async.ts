/**
 * Scheduling and cancellation helpers.
 *
 * The theme here is keeping the main thread responsive: every long PDF loop in
 * this app (thumbnail generation, export, batch processing) is written as an
 * async iteration that yields between items, so typing and scrolling never
 * block behind a 200-page render.
 */

export type Cancelled = { readonly cancelled: true };

/** A cooperative cancellation token. Cheaper than AbortController for hot loops. */
export class CancellationToken {
  private aborted = false;
  private readonly listeners = new Set<() => void>();

  cancel(): void {
    if (this.aborted) return;
    this.aborted = true;
    for (const fn of this.listeners) fn();
    this.listeners.clear();
  }

  get isCancelled(): boolean {
    return this.aborted;
  }

  onCancel(fn: () => void): () => void {
    if (this.aborted) {
      fn();
      return () => {};
    }
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Throws `CancelledError` if cancellation has been requested. */
  throwIfCancelled(): void {
    if (this.aborted) throw new CancelledError();
  }

  toAbortSignal(): AbortSignal {
    const ctrl = new AbortController();
    this.onCancel(() => ctrl.abort());
    return ctrl.signal;
  }
}

export class CancelledError extends Error {
  constructor() {
    super('Operation cancelled');
    this.name = 'AbortError';
  }
}

/** Resolves after the browser has had a chance to paint. */
export function nextFrame(): Promise<number> {
  if (typeof requestAnimationFrame !== 'function') {
    return new Promise((resolve) => setTimeout(() => resolve(0), 16));
  }
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

/**
 * Yields to the event loop so pending input can be processed.
 *
 * `scheduler.yield()` is the right primitive where it exists (Chrome 129+); it
 * keeps our continuation at high priority instead of dropping to the back of the
 * task queue the way `setTimeout(0)` does. MessageChannel is the fallback,
 * because `setTimeout(0)` is clamped to ~4ms after a few nested calls, which
 * would add ~0.4s to a 100-page loop for no reason.
 */
export function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (scheduler?.yield) return scheduler.yield();
  if (typeof MessageChannel === 'function') {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(undefined);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Runs `fn` over `items`, yielding to the main thread whenever a time slice is
 * exhausted. This is what keeps the UI interactive during long PDF work without
 * paying the cost of a yield per item.
 */
export async function forEachYielding<T>(
  items: readonly T[],
  fn: (item: T, index: number) => void | Promise<void>,
  options: { sliceMs?: number; token?: CancellationToken; onProgress?: (done: number, total: number) => void } = {},
): Promise<void> {
  const sliceMs = options.sliceMs ?? 12;
  let sliceStart = now();
  for (let i = 0; i < items.length; i++) {
    options.token?.throwIfCancelled();
    await fn(items[i] as T, i);
    options.onProgress?.(i + 1, items.length);
    if (now() - sliceStart >= sliceMs) {
      await yieldToMain();
      sliceStart = now();
    }
  }
}

export function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** Classic trailing-edge debounce. */
export function debounce<A extends unknown[]>(
  fn: (...args: A) => void,
  waitMs: number,
): ((...args: A) => void) & { cancel: () => void; flush: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: A | null = null;

  const wrapped = (...args: A) => {
    lastArgs = args;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const a = lastArgs;
      lastArgs = null;
      if (a) fn(...a);
    }, waitMs);
  };

  wrapped.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    lastArgs = null;
  };

  wrapped.flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const a = lastArgs;
    lastArgs = null;
    if (a) fn(...a);
  };

  return wrapped;
}

/** Leading-edge throttle with a trailing call. */
export function throttle<A extends unknown[]>(
  fn: (...args: A) => void,
  intervalMs: number,
): ((...args: A) => void) & { cancel: () => void } {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: A | null = null;

  const wrapped = (...args: A) => {
    const elapsed = now() - last;
    lastArgs = args;
    if (elapsed >= intervalMs) {
      last = now();
      fn(...args);
      return;
    }
    if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        last = now();
        if (lastArgs) fn(...lastArgs);
      }, intervalMs - elapsed);
    }
  };

  wrapped.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    lastArgs = null;
  };

  return wrapped;
}

/**
 * Coalesces rapid calls into one per animation frame. Used for pointer-driven
 * work (dragging an object, panning) where more than one update per frame is
 * wasted effort.
 */
export function rafThrottle<A extends unknown[]>(
  fn: (...args: A) => void,
): ((...args: A) => void) & { cancel: () => void } {
  let handle: number | null = null;
  let lastArgs: A | null = null;

  const wrapped = (...args: A) => {
    lastArgs = args;
    if (handle !== null) return;
    handle = requestAnimationFrame(() => {
      handle = null;
      if (lastArgs) fn(...lastArgs);
    });
  };

  wrapped.cancel = () => {
    if (handle !== null) cancelAnimationFrame(handle);
    handle = null;
    lastArgs = null;
  };

  return wrapped;
}

/**
 * A promise queue with a concurrency limit.
 *
 * Page rendering is bounded to a small number of concurrent tasks: pdf.js will
 * happily start 100 renders at once, and each holds a full-page canvas, so an
 * unbounded fan-out is the fastest way to hit the tab memory ceiling.
 */
export function createLimiter(concurrency: number) {
  let active = 0;
  const queue: (() => void)[] = [];

  const next = () => {
    if (active >= concurrency) return;
    const run = queue.shift();
    if (!run) return;
    active += 1;
    run();
  };

  return function limit<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        task()
          .then(resolve, reject)
          .finally(() => {
            active -= 1;
            next();
          });
      });
      next();
    });
  };
}

/** Promise that rejects after `ms`, used to bound worker round-trips. */
export function withTimeout<T>(promise: Promise<T>, ms: number, message = 'Timed out'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/** Deferred promise, used to bridge worker message handlers back to callers. */
export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

export function defer<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
