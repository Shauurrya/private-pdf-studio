'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { FileUp, FolderOpen } from 'lucide-react';
import { PDF_ACCEPT } from '@/lib/utils/files';
import { cn } from '@/lib/utils/cn';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { useAutosave, useRecoveryPrompt } from '@/hooks/useAutosave';
import { useIsMobile } from '@/hooks/useElementSize';
import { usePdfSession } from '@/hooks/usePdfSession';
import { useShortcuts } from '@/hooks/useShortcuts';
import { useTheme } from '@/hooks/useTheme';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Feedback';
import { DropZone } from '@/components/common/DropZone';
import { CommandPalette } from '@/components/command/CommandPalette';
import { DialogHost } from '@/components/dialogs/DialogHost';
import { Sidebar } from '@/components/sidebar/Sidebar';
import { MobileToolbar } from '@/components/toolbar/MobileToolbar';
import { StatusBar } from '@/components/toolbar/StatusBar';
import { Toolbar } from '@/components/toolbar/Toolbar';
import { ToolOptions } from '@/components/toolbar/ToolOptions';
import { PdfViewer } from '@/components/viewer/PdfViewer';
import { consumePendingFiles } from '@/components/landing/openHandoff';

/**
 * The editor shell.
 *
 * Assembles the chrome around the viewer and owns the few concerns that are
 * genuinely application-wide: the file picker, global shortcuts, autosave, the
 * recovery prompt, and the window-level drop target.
 *
 * Everything else is delegated. The shell holds no document state of its own -
 * it reads the stores like any other component, which is what keeps it from
 * becoming the giant component the brief warns against.
 */

export function EditorShell() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragDepth, setDragDepth] = useState(0);

  const pages = useDocumentStore((s) => s.pages);
  const isDirty = useDocumentStore((s) => s.isDirty);
  const hasDocument = pages.length > 0;

  const sidebarOpen = useUiStore((s) => s.view.sidebarOpen);
  const openDialog = useUiStore((s) => s.openDialog);
  const hydrateFromStorage = useUiStore((s) => s.hydrateFromStorage);

  const { openFiles } = usePdfSession();
  const isMobile = useIsMobile();

  useTheme();
  useAutosave();
  useRecoveryPrompt();

  // Restore persisted preferences after mount, never during render, so the
  // server and first client render agree.
  useEffect(() => {
    hydrateFromStorage();
  }, [hydrateFromStorage]);

  // Files handed over from the landing page's "Open PDF" control.
  useEffect(() => {
    const pending = consumePendingFiles();
    if (pending.length > 0) void openFiles(pending);
  }, [openFiles]);

  const promptForFiles = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const onExport = useCallback(() => {
    if (useDocumentStore.getState().pages.length === 0) return;
    openDialog('export');
  }, [openDialog]);

  useShortcuts({ onOpen: promptForFiles, onExport });

  // Warn before losing unsaved edits. Browsers ignore custom text now, but the
  // prompt itself still fires, and an editor that lets a close discard an
  // hour's annotation without a word is simply broken.
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  // Window-level drop, so a PDF can be dropped anywhere rather than only on the
  // empty-state target.
  useEffect(() => {
    const onDragEnter = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      setDragDepth((depth) => depth + 1);
    };
    const onDragOver = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
    };
    const onDragLeave = () => setDragDepth((depth) => Math.max(0, depth - 1));
    const onDrop = (event: DragEvent) => {
      if (!event.dataTransfer) return;
      event.preventDefault();
      setDragDepth(0);
      const files = Array.from(event.dataTransfer.files);
      if (files.length > 0) {
        void openFiles(files, { append: useDocumentStore.getState().pages.length > 0 });
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [openFiles]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas">
      <input
        ref={fileInputRef}
        type="file"
        accept={PDF_ACCEPT}
        multiple
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          // Reset so choosing the same file twice in a row still fires.
          event.currentTarget.value = '';
          if (files.length > 0) {
            void openFiles(files, { append: useDocumentStore.getState().pages.length > 0 });
          }
        }}
      />

      {!isMobile && (
        <>
          <Toolbar onOpen={promptForFiles} onExport={onExport} />
          {hasDocument && <ToolOptions />}
        </>
      )}

      <div className="flex min-h-0 flex-1">
        {/* Rendered exactly once. `Sidebar` decides for itself whether to be a
            docked rail or a bottom sheet; mounting it from two places let the
            two branches disagree during a viewport change and put the 320px
            desktop rail inside the column flow, which starved the viewer of
            height. */}
        {hasDocument && sidebarOpen && <Sidebar />}

        <main id="main" className="relative min-w-0 flex-1">
          {hasDocument ? (
            <PdfViewer />
          ) : (
            <div className="grid h-full place-items-center bg-stage p-6">
              <DropZone onFiles={(files) => void openFiles(files)}>
                <EmptyState
                  icon={<FileUp className="h-10 w-10" aria-hidden="true" />}
                  title="Drop a PDF here"
                  description="Your file is opened in this browser tab and is not uploaded anywhere."
                  action={
                    <Button variant="primary" icon={<FolderOpen className="h-4 w-4" />} onClick={promptForFiles}>
                      Choose a PDF
                    </Button>
                  }
                  className="text-content-inverted"
                />
              </DropZone>
            </div>
          )}
        </main>
      </div>

      {hasDocument && !isMobile && <StatusBar />}
      {isMobile && <MobileToolbar onOpen={promptForFiles} onExport={onExport} />}

      <DialogHost />
      <CommandPalette onOpen={promptForFiles} onExport={onExport} />

      {/* Full-window drop affordance. Purely visual; the listeners are on the
          window so the drop works regardless of what is underneath. */}
      {dragDepth > 0 && (
        <div
          className={cn(
            'pointer-events-none fixed inset-0 z-overlay grid place-items-center',
            'bg-accent/10 backdrop-blur-[1px]',
          )}
          aria-hidden="true"
        >
          <div className="rounded-card border-2 border-dashed border-accent bg-surface-overlay px-8 py-6 text-center shadow-popover">
            <FileUp className="mx-auto h-8 w-8 text-accent" />
            <p className="mt-2 text-sm font-medium text-content">
              {hasDocument ? 'Drop to add these pages' : 'Drop to open'}
            </p>
            <p className="mt-1 text-xs text-content-muted">Processed on this device</p>
          </div>
        </div>
      )}
    </div>
  );
}
