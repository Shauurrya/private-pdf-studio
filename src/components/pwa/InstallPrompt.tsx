'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { isNativeShell, isStandaloneDisplay } from '@/lib/utils/platform';
import { SETTINGS_PREFIX } from '@/lib/storage/settings';
import { Button, IconButton } from '@/components/ui/Button';

/**
 * The "add to home screen" offer.
 *
 * Chromium fires `beforeinstallprompt` and then waits: the banner only appears
 * if the page asks for it, and the deferred event is single-use. So it is
 * captured, suppressed, and re-offered as an ordinary dismissible card - which
 * also means the offer can be declined without the browser deciding to bother
 * the user again on the next visit.
 *
 * Safari and Firefox never fire the event, so this renders nothing there. That
 * is the correct outcome: inventing a fake "Install" button that opens a page
 * of manual instructions is worse than staying quiet.
 */

/**
 * Not part of lib.dom: `beforeinstallprompt` is a Chromium extension to the
 * spec, so the shape it actually dispatches is declared here rather than
 * reached for through a cast.
 */
interface BeforeInstallPromptEvent extends Event {
  readonly platforms: readonly string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent;
  }
}

const DISMISSED_KEY = `${SETTINGS_PREFIX}installPromptDismissedAt`;

/**
 * A declined offer stays declined for a month. Permanent would be wrong - the
 * app becomes far more useful offline once someone has actually used it - and
 * asking again next session would be nagging.
 */
const DISMISSAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function wasRecentlyDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    if (!raw) return false;
    const at = Number.parseInt(raw, 10);
    if (!Number.isFinite(at)) return false;
    return Date.now() - at < DISMISSAL_TTL_MS;
  } catch {
    // Private windows reject storage access outright. Treat that as "never
    // dismissed" rather than letting a preference failure hide the control.
    return false;
  }
}

function rememberDismissal(): void {
  try {
    window.localStorage.setItem(DISMISSED_KEY, String(Date.now()));
  } catch {
    // Nothing depends on this sticking; at worst the card is offered again.
  }
}

export interface InstallPromptProps {
  className?: string;
}

export function InstallPrompt({ className }: InstallPromptProps) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const deferred = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    // Already installed: there is nothing left to offer.
    if (isStandaloneDisplay() || isNativeShell()) return;

    const onBeforeInstallPrompt = (event: BeforeInstallPromptEvent) => {
      // Suppresses the browser's own mini-infobar so there is exactly one
      // install affordance on the page, and keeps the event usable later.
      event.preventDefault();
      deferred.current = event;
      if (!wasRecentlyDismissed()) setVisible(true);
    };

    const onInstalled = () => {
      deferred.current = null;
      setVisible(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    const event = deferred.current;
    if (!event) return;
    setBusy(true);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      // Declining the browser's own dialog is a decision too, and re-offering
      // the card immediately afterwards would be obnoxious.
      if (choice.outcome === 'dismissed') rememberDismissal();
    } catch (error: unknown) {
      // The event is single-use; a second call rejects. Nothing to recover.
      console.warn('[pwa] install prompt failed', error);
    } finally {
      // Consumed either way - the deferred event cannot be prompted twice.
      deferred.current = null;
      setBusy(false);
      setVisible(false);
    }
  }, []);

  const dismiss = useCallback(() => {
    rememberDismissal();
    setVisible(false);
  }, []);

  if (!visible) return null;

  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-card border border-border bg-surface-raised p-4',
        className,
      )}
    >
      <Download className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-content">Install Private PDF Studio</p>
        <p className="mt-1 text-xs leading-relaxed text-content-muted">
          Adds it to your device and keeps the app shell on disk, so it opens in its own window and
          works with no connection.
        </p>
        <div className="mt-3">
          <Button
            variant="primary"
            size="sm"
            loading={busy}
            icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void install()}
          >
            Install
          </Button>
        </div>
      </div>
      <IconButton
        label="Dismiss the install offer"
        icon={<X className="h-4 w-4" aria-hidden="true" />}
        size="sm"
        onClick={dismiss}
      />
    </div>
  );
}

export default InstallPrompt;
