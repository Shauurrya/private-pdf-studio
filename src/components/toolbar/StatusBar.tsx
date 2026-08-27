'use client';

import { useEffect, useState } from 'react';
import { Check, CloudOff, HardDriveDownload } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { useAutosave } from '@/hooks/useAutosave';
import { usePdfSession } from '@/hooks/usePdfSession';
import { Button } from '@/components/ui/Button';
import { ProgressBar, Spinner } from '@/components/ui/Feedback';

/**
 * The status bar.
 *
 * Carries the three things a user checks mid-edit: where they are in the
 * document, whether their work is safe, and what the app is currently doing.
 * Long operations report progress here rather than behind a modal, so the
 * document stays visible while it exports.
 */

export function StatusBar() {
  const pages = useDocumentStore((s) => s.pages);
  const objects = useDocumentStore((s) => s.objects);
  const isDirty = useDocumentStore((s) => s.isDirty);

  const currentPageIndex = useUiStore((s) => s.view.currentPageIndex);
  const setCurrentPage = useUiStore((s) => s.setCurrentPage);
  const zoom = useUiStore((s) => s.view.zoom);
  const zoomMode = useUiStore((s) => s.view.zoomMode);
  const busyMessage = useUiStore((s) => s.busyMessage);
  const exportProgress = useUiStore((s) => s.exportProgress);

  const { enabled: autosaveEnabled, lastSavedAt } = useAutosave();
  const { cancelExport } = usePdfSession();

  const [pageField, setPageField] = useState(String(currentPageIndex + 1));

  // Follow the viewer unless the field is being typed into.
  useEffect(() => {
    setPageField(String(currentPageIndex + 1));
  }, [currentPageIndex]);

  const commitPage = () => {
    const parsed = Number.parseInt(pageField, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= pages.length) {
      setCurrentPage(parsed - 1);
    } else {
      setPageField(String(currentPageIndex + 1));
    }
  };

  return (
    <div className="flex h-9 shrink-0 items-center gap-3 border-t border-border bg-surface px-3 text-2xs text-content-muted">
      <div className="flex items-center gap-1.5">
        <label htmlFor="page-field" className="sr-only">
          Go to page
        </label>
        <input
          id="page-field"
          type="text"
          inputMode="numeric"
          value={pageField}
          onChange={(event) => setPageField(event.currentTarget.value)}
          onBlur={commitPage}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitPage();
              event.currentTarget.blur();
            }
          }}
          className="h-6 w-10 rounded border border-border bg-surface px-1 text-center font-mono tabular-nums text-content focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/40"
        />
        <span>of {pages.length}</span>
      </div>

      <span className="h-4 w-px bg-border" aria-hidden="true" />

      <span className="font-mono tabular-nums" aria-label="Current zoom">
        {zoomMode === 'fit-width' ? 'Fit width' : zoomMode === 'fit-page' ? 'Fit page' : `${Math.round(zoom * 100)}%`}
      </span>

      <span className="h-4 w-px bg-border" aria-hidden="true" />

      <span>
        {objects.length} annotation{objects.length === 1 ? '' : 's'}
      </span>

      {/* Progress takes the middle of the bar when something is running. */}
      <div className="min-w-0 flex-1 px-2">
        {exportProgress ? (
          <div className="flex items-center gap-2">
            <ProgressBar
              value={exportProgress.progress}
              label={exportProgress.message}
              {...(exportProgress.currentPage && exportProgress.totalPages
                ? { detail: `${exportProgress.currentPage} / ${exportProgress.totalPages}` }
                : {})}
              className="min-w-0 flex-1"
            />
            <Button size="sm" variant="ghost" onClick={cancelExport}>
              Cancel
            </Button>
          </div>
        ) : busyMessage ? (
          <Spinner label={busyMessage} />
        ) : null}
      </div>

      <AutosaveIndicator enabled={autosaveEnabled} lastSavedAt={lastSavedAt} isDirty={isDirty} />
    </div>
  );
}

function AutosaveIndicator({
  enabled,
  lastSavedAt,
  isDirty,
}: {
  enabled: boolean;
  lastSavedAt: number | null;
  isDirty: boolean;
}) {
  if (!enabled) {
    return (
      <span className="flex items-center gap-1.5" title="Autosave is off; recovery data is not stored">
        <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
        Autosave off
      </span>
    );
  }

  if (lastSavedAt === null) {
    return (
      <span className={cn('flex items-center gap-1.5', isDirty && 'text-content')}>
        <HardDriveDownload className="h-3.5 w-3.5" aria-hidden="true" />
        {isDirty ? 'Unsaved changes' : 'Ready'}
      </span>
    );
  }

  return (
    <span className="flex items-center gap-1.5" aria-live="polite">
      <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
      Saved locally
    </span>
  );
}
