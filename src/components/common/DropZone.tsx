'use client';

import {
  useCallback,
  useId,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { FileUp, FolderOpen, X } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { presentationFor } from '@/lib/utils/errors';
import { PDF_ACCEPT, filesFromDataTransfer, validatePdfFile } from '@/lib/utils/files';
import { Button, IconButton } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Feedback';

/**
 * The shared PDF intake target.
 *
 * Everything that arrives here - dropped or browsed - is sniffed by
 * `validatePdfFile` before it is handed on, so a renamed `.exe` never reaches
 * pdf.js. Files that fail are listed by name with the reason from the shared
 * error taxonomy rather than being silently swallowed, which is the difference
 * between "nothing happened" and "this one file was not a PDF".
 */

export interface RejectedFile {
  readonly name: string;
  readonly title: string;
  readonly description: string;
}

export interface DropZoneProps {
  /** Called with the files that passed validation. Never called with an empty array. */
  onFiles: (files: File[]) => void;
  /** Also notified about the files that did not pass, if the caller wants to react. */
  onRejected?: (rejected: readonly RejectedFile[]) => void;
  /** Replaces the built-in body. The zone stays keyboard operable either way. */
  children?: ReactNode;
  className?: string;
  /** Accessible name for the region. */
  label?: string;
  /** Headline of the built-in body. */
  title?: string;
  /** Supporting line of the built-in body. */
  description?: string;
  /** Label of the browse control. */
  browseLabel?: string;
  disabled?: boolean;
}

/** Clicks that land on one of these belong to that control, not to the zone. */
const INTERACTIVE = 'a, button, input, select, textarea, [role="button"], [role="link"]';

export function DropZone({
  onFiles,
  onRejected,
  children,
  className,
  label = 'Drop PDF files here or browse for them',
  title = 'Drop PDFs here',
  description = 'They are opened in this browser tab. Nothing is uploaded.',
  browseLabel = 'Choose PDFs',
  disabled = false,
}: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [checking, setChecking] = useState(false);
  const [rejected, setRejected] = useState<readonly RejectedFile[]>([]);
  const statusId = useId();

  // Dragging over a child fires dragleave on the parent, so a boolean flag
  // flickers. Counting enter/leave pairs is the only reliable way to know
  // whether the pointer is still somewhere inside the zone.
  const depth = useRef(0);
  // Only the most recent intake may report; an earlier, slower validation pass
  // must not overwrite the results of the drop that superseded it.
  const run = useRef(0);

  const accept = useCallback(
    async (candidates: readonly File[]) => {
      if (candidates.length === 0) return;
      const ticket = ++run.current;
      setChecking(true);
      setRejected([]);

      const good: File[] = [];
      const bad: RejectedFile[] = [];
      for (const file of candidates) {
        try {
          const validated = await validatePdfFile(file);
          good.push(validated.file);
        } catch (err) {
          const presentation = presentationFor(err);
          bad.push({
            name: file.name,
            title: presentation.title,
            description: presentation.description,
          });
        }
      }

      if (ticket !== run.current) return;
      setChecking(false);
      setRejected(bad);
      if (bad.length > 0) onRejected?.(bad);
      if (good.length > 0) onFiles(good);
    },
    [onFiles, onRejected],
  );

  const browse = useCallback(() => {
    if (disabled) return;
    inputRef.current?.click();
  }, [disabled]);

  const onDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    depth.current += 1;
    if (!disabled) setDragging(true);
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    // Without preventDefault on dragover the browser refuses the drop and
    // navigates to the file instead.
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.stopPropagation();
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    // The editor shell also listens for drops on the window; letting this one
    // bubble would open every dropped file twice.
    event.stopPropagation();
    depth.current = 0;
    setDragging(false);
    if (disabled) return;
    void accept(filesFromDataTransfer(event.dataTransfer));
  };

  const onZoneClick = (event: MouseEvent<HTMLDivElement>) => {
    if (disabled) return;
    const target = event.target;
    if (target instanceof Element && target.closest(INTERACTIVE)) return;
    browse();
  };

  return (
    <div
      className={cn('relative', className)}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <input
        ref={inputRef}
        type="file"
        accept={PDF_ACCEPT}
        multiple
        disabled={disabled}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const picked = Array.from(event.currentTarget.files ?? []);
          // Reset first, so picking the same file twice in a row still fires.
          event.currentTarget.value = '';
          void accept(picked);
        }}
      />

      <div
        role="group"
        aria-label={label}
        aria-busy={checking || undefined}
        onClick={onZoneClick}
        className={cn(
          'relative rounded-card border-2 border-dashed px-6 py-8 text-center transition-colors',
          disabled
            ? 'cursor-not-allowed border-border opacity-60'
            : 'cursor-pointer border-border-strong hover:border-accent',
          dragging && 'border-accent bg-accent-soft/40',
        )}
      >
        {children ? (
          <>
            {children}
            {/*
              The caller supplies its own visible affordance, but the zone must
              stay reachable by keyboard on its own account, so it keeps a real
              browse button that reveals itself on focus - the same pattern as
              a skip link.
            */}
            <Button
              variant="secondary"
              size="lg"
              className="sr-only-focusable absolute left-1/2 top-3 z-overlay -translate-x-1/2 touch-target"
              onClick={browse}
              disabled={disabled}
            >
              {browseLabel}
            </Button>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <FileUp
              className={cn('h-8 w-8', dragging ? 'text-accent' : 'text-content-faint')}
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-content">{title}</p>
              <p className="mx-auto max-w-sm text-xs leading-relaxed text-content-muted">
                {description}
              </p>
            </div>
            <Button
              variant="primary"
              size="lg"
              className="touch-target"
              icon={<FolderOpen className="h-4 w-4" aria-hidden="true" />}
              onClick={browse}
              disabled={disabled}
            >
              {browseLabel}
            </Button>
          </div>
        )}

        {checking && (
          <div className="mt-4 flex justify-center">
            <Spinner label="Checking files" />
          </div>
        )}
      </div>

      {/* Kept mounted so the rejection list is announced when it appears. */}
      <div id={statusId} aria-live="polite" className="empty:hidden">
        {rejected.length > 0 && (
          <div className="mt-3 rounded-lg border border-danger/40 bg-danger-soft/60 p-3 text-left">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-semibold text-content">
                {rejected.length === 1 ? '1 file was not opened' : `${rejected.length} files were not opened`}
              </p>
              <IconButton
                label="Dismiss the list of files that could not be opened"
                icon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
                size="sm"
                onClick={() => setRejected([])}
              />
            </div>
            <ul className="mt-2 space-y-2">
              {rejected.map((entry, index) => (
                <li key={`${entry.name}-${index}`}>
                  <p className="break-all font-mono text-2xs text-content">{entry.name}</p>
                  <p className="text-xs font-medium text-content">{entry.title}</p>
                  <p className="mt-0.5 text-2xs leading-relaxed text-content-muted">
                    {entry.description}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
