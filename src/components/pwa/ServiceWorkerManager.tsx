'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { isNativeShell } from '@/lib/utils/platform';
import { Button, IconButton } from '@/components/ui/Button';

/**
 * Service worker lifecycle, and the one piece of UI it needs.
 *
 * `public/sw.js` deliberately parks a new worker in `waiting` and only takes
 * over when it receives `{ type: 'SKIP_WAITING' }`. That message is the whole
 * contract between this component and the worker: activating a new shell
 * reloads the tab, and reloading the tab discards a document that only exists
 * in memory. So the swap is offered, never imposed.
 */

const SW_URL = '/sw.js';

/**
 * How often a returning tab re-checks for a new worker. The browser also checks
 * on navigation; this covers the installed-PWA case, where a tab can stay open
 * for weeks without one.
 */
const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * If `controllerchange` has not arrived by now the new worker failed to
 * activate. Reloading anyway is what the user asked for by clicking, and the
 * old shell is still cached, so the worst case is an unchanged page.
 */
const ACTIVATION_TIMEOUT_MS = 5000;

function ServiceWorkerManager() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [applying, setApplying] = useState(false);

  // A single latch for every path that can reload. Without it, a worker that
  // activates while the page is still settling can fire `controllerchange`
  // more than once and put the tab in a reload loop.
  const reloaded = useRef(false);
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const lastUpdateCheck = useRef(0);

  useEffect(() => {
    // The dev server serves an unhashed, constantly changing bundle; a worker
    // caching it produces stale-asset bugs that look like build failures.
    if (process.env.NODE_ENV !== 'production') return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    // Inside the Capacitor shell every asset is already installed on the
    // device, so a cache of the same files buys nothing and adds a second
    // update path that can serve a stale shell after an app upgrade.
    if (isNativeShell()) return;

    const container = navigator.serviceWorker;
    let cancelled = false;

    const reloadOnce = () => {
      if (reloaded.current) return;
      reloaded.current = true;
      window.location.reload();
    };

    container.addEventListener('controllerchange', reloadOnce);

    const offerIfWaiting = (worker: ServiceWorker | null) => {
      // `controller` is null on a first-ever install. There is no previous
      // shell to replace, so there is nothing to interrupt the user about.
      if (worker && container.controller) setWaiting(worker);
    };

    container
      .register(SW_URL, { scope: '/' })
      .then((reg) => {
        if (cancelled) return;
        registration.current = reg;
        lastUpdateCheck.current = Date.now();
        offerIfWaiting(reg.waiting);

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed') offerIfWaiting(reg.waiting ?? installing);
          });
        });
      })
      .catch((error: unknown) => {
        // Registration is rejected on insecure origins and in some private
        // windows. Offline support is a bonus; the editor does not need it.
        console.warn('[sw] registration failed', error);
      });

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastUpdateCheck.current < UPDATE_CHECK_INTERVAL_MS) return;
      lastUpdateCheck.current = now;
      registration.current?.update().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      container.removeEventListener('controllerchange', reloadOnce);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    if (!waiting) return;
    setApplying(true);
    waiting.postMessage({ type: 'SKIP_WAITING' });
    window.setTimeout(() => {
      if (reloaded.current) return;
      reloaded.current = true;
      window.location.reload();
    }, ACTIVATION_TIMEOUT_MS);
  }, [waiting]);

  if (!waiting || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pb-safe fixed bottom-4 left-4 right-4 z-toast mx-auto max-w-sm sm:left-auto sm:right-4"
    >
      <div className="rounded-card border border-border bg-surface-overlay p-4 shadow-popover">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-content">Update available</p>
            <p className="mt-1 text-xs leading-relaxed text-content-muted">
              A newer version of the app has been downloaded. Reloading switches to it, and any
              document open in this tab that you have not exported will be closed.
            </p>
          </div>
          <IconButton
            label="Dismiss the update notice"
            icon={<X className="h-4 w-4" aria-hidden="true" />}
            size="sm"
            onClick={() => setDismissed(true)}
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="primary"
            size="sm"
            loading={applying}
            icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={applyUpdate}
          >
            Reload now
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setDismissed(true)}>
            Later
          </Button>
        </div>
      </div>
    </div>
  );
}

export default ServiceWorkerManager;
export { ServiceWorkerManager };
