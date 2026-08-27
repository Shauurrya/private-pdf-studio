import type { Metadata } from 'next';
import Link from 'next/link';
import { WifiOff } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Offline',
  description: 'You are offline. The editor still works on documents from your device.',
  robots: { index: false, follow: false },
};

/**
 * The service worker's navigation fallback.
 *
 * Reached only when a navigation cannot be served from the network or the
 * cache. The useful thing to say here is that editing does not need a
 * connection - the app shell is cached, and the work happens locally either
 * way.
 */
export default function OfflinePage() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-6 py-12">
      <div className="max-w-md text-center">
        <WifiOff className="mx-auto h-10 w-10 text-content-faint" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-content">You are offline</h1>
        <p className="mt-3 text-sm leading-relaxed text-content-muted">
          This page was not in the cache. The editor itself is cached and works without a
          connection, because your PDFs are processed on this device rather than on a server.
        </p>

        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/editor"
            className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-contrast hover:bg-accent-hover"
          >
            Open the editor
          </Link>
          <Link
            href="/"
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium text-content hover:bg-surface-sunken"
          >
            Try the home page
          </Link>
        </div>
      </div>
    </main>
  );
}
