'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SessionSnapshot } from '@/lib/storage/recovery';
import {
  clearSnapshots,
  deleteSnapshot,
  loadLatestSnapshot,
  saveSnapshot,
} from '@/lib/storage/recovery';
import { readSetting, writeSetting } from '@/lib/storage/settings';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';

/**
 * Crash recovery.
 *
 * Snapshots the document slice to IndexedDB while the user works, so a crashed
 * tab, a killed Android process or an accidental close does not lose an hour of
 * annotation. Nothing leaves the device; this is the same local storage the
 * privacy panel lists and the "Clear local data" button erases.
 *
 * Writes are throttled on the store's `revision` counter rather than on a timer,
 * so an idle document costs nothing and a burst of edits produces one write
 * instead of fifty. The source PDFs themselves were already stashed when the
 * file was opened (see `usePdfSession`), which is what makes a recovered
 * session able to actually re-render its pages.
 */

const THROTTLE_MS = 2500;

export function useAutosave() {
  const revision = useDocumentStore((s) => s.revision);
  const [enabled, setEnabledState] = useState(() => readSetting('autosaveEnabled', true));
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef(false);

  const write = useCallback(async () => {
    const state = useDocumentStore.getState();
    if (!state.sessionId || state.pages.length === 0) return;

    const snapshot: SessionSnapshot = {
      sessionId: state.sessionId,
      updatedAt: Date.now(),
      documentName: state.documentName,
      pages: [...state.pages],
      objects: [...state.objects],
      metadata: state.metadata,
      watermark: state.watermark,
      formValues: state.formValues,
      sources: state.sources.map((s) => ({
        id: s.id,
        name: s.name,
        pageCount: s.pageCount,
        byteLength: s.byteLength,
      })),
    };

    try {
      await saveSnapshot(snapshot);
      setLastSavedAt(snapshot.updatedAt);
    } catch {
      // A full or unavailable store must never interrupt editing. The privacy
      // panel surfaces storage state; autosave itself stays quiet.
    }
  }, []);

  useEffect(() => {
    if (!enabled || revision === 0) return;

    pendingRef.current = true;
    if (timerRef.current) return;

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (!pendingRef.current) return;
      pendingRef.current = false;
      void write();
    }, THROTTLE_MS);
  }, [revision, enabled, write]);

  // A final write on unload catches the edits made inside the throttle window.
  // `visibilitychange` is the reliable signal on mobile, where a backgrounded
  // tab is often killed without ever firing `beforeunload`.
  useEffect(() => {
    if (!enabled) return;
    const flush = () => {
      if (pendingRef.current) {
        pendingRef.current = false;
        void write();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, write]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const setEnabled = useCallback((value: boolean) => {
    writeSetting('autosaveEnabled', value);
    setEnabledState(value);
    if (!value) void clearSnapshots().catch(() => undefined);
  }, []);

  return { enabled, setEnabled, lastSavedAt, saveNow: write };
}

/**
 * Offers a recoverable session on startup.
 *
 * Only surfaced when there is a snapshot AND no document is currently open, so
 * the prompt cannot interrupt work in progress. The user chooses; nothing is
 * restored silently.
 */
export function useRecoveryPrompt() {
  const openDialog = useUiStore((s) => s.openDialog);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (checked) return;
    setChecked(true);

    if (!readSetting('autosaveEnabled', true)) return;

    void loadLatestSnapshot()
      .then((snapshot) => {
        if (!snapshot) return;
        if (useDocumentStore.getState().pages.length > 0) return;
        openDialog('recover', snapshot);
      })
      .catch(() => undefined);
  }, [checked, openDialog]);
}

export async function discardRecovery(sessionId: string): Promise<void> {
  await deleteSnapshot(sessionId).catch(() => undefined);
}
