'use client';

import { ArrowDown, ArrowUp, FilePlus2, Info, Trash2 } from 'lucide-react';
import type { SourceId } from '@/types/document';
import { formatBytes } from '@/lib/utils/files';
import { useDocumentStore } from '@/store/documentStore';
import { usePdfSession } from '@/hooks/usePdfSession';
import { Button, IconButton } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/Feedback';
import type { DialogProps } from './DialogHost';

/**
 * Combine several PDFs.
 *
 * Merging is not a separate operation here: adding a file appends its pages to
 * the working document, and the export writes them out as one PDF. That means
 * the user can reorder, rotate and annotate across the whole combination before
 * committing to it, rather than merging blind and fixing it afterwards.
 */

export function MergeDialog({ onClose }: DialogProps) {
  const sources = useDocumentStore((s) => s.sources);
  const pages = useDocumentStore((s) => s.pages);
  const formFields = useDocumentStore((s) => s.formFields);
  const removeSource = useDocumentStore((s) => s.removeSource);
  const reorderPageIds = useDocumentStore((s) => s.reorderPageIds);
  const { openFiles } = usePdfSession();

  const pageCountFor = (sourceId: SourceId) =>
    pages.filter((page) => page.sourceId === sourceId).length;

  /** Moves every page belonging to one source above or below its neighbour. */
  const moveSource = (sourceId: SourceId, direction: -1 | 1) => {
    const order = sources.map((s) => s.id);
    const index = order.indexOf(sourceId);
    const target = index + direction;
    if (index === -1 || target < 0 || target >= order.length) return;

    const swapped = [...order];
    const [moved] = swapped.splice(index, 1);
    if (!moved) return;
    swapped.splice(target, 0, moved);

    // Rebuild the page order source-by-source, preserving each source's own
    // internal page order (which the user may have already rearranged).
    const grouped = new Map(swapped.map((id) => [id, pages.filter((p) => p.sourceId === id)]));
    const blanks = pages.filter((p) => p.sourceId === null);
    const next = [...swapped.flatMap((id) => grouped.get(id) ?? []), ...blanks];
    reorderPageIds(next.map((p) => p.id));
  };

  const onAdd = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.multiple = true;
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      if (files.length > 0) void openFiles(files, { append: true });
    };
    input.click();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Merge PDFs"
      description="Add documents, put them in order, then export to write them out as one file."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="primary" icon={<FilePlus2 className="h-4 w-4" />} onClick={onAdd}>
            Add PDFs
          </Button>
        </>
      }
    >
      {sources.length === 0 ? (
        <EmptyState
          title="No documents open"
          description="Add one or more PDFs to combine them."
          action={<Button onClick={onAdd}>Add PDFs</Button>}
        />
      ) : (
        <div className="space-y-3">
          <ol className="space-y-2">
            {sources.map((source, index) => (
              <li
                key={source.id}
                className="flex items-center gap-3 rounded-lg border border-border p-2.5"
              >
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-sunken text-2xs font-semibold tabular-nums text-content-muted">
                  {index + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-content" title={source.name}>
                    {source.name}
                  </p>
                  <p className="text-2xs text-content-muted">
                    {pageCountFor(source.id)} of {source.pageCount} pages in use -{' '}
                    {formatBytes(source.byteLength)}
                    {source.wasEncrypted && ' - opened with a password'}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <IconButton
                    label={`Move ${source.name} earlier`}
                    icon={<ArrowUp className="h-3.5 w-3.5" />}
                    size="sm"
                    disabled={index === 0}
                    onClick={() => moveSource(source.id, -1)}
                  />
                  <IconButton
                    label={`Move ${source.name} later`}
                    icon={<ArrowDown className="h-3.5 w-3.5" />}
                    size="sm"
                    disabled={index === sources.length - 1}
                    onClick={() => moveSource(source.id, 1)}
                  />
                  <IconButton
                    label={`Remove ${source.name}`}
                    icon={<Trash2 className="h-3.5 w-3.5" />}
                    size="sm"
                    className="text-danger"
                    disabled={sources.length === 1}
                    onClick={() => removeSource(source.id)}
                  />
                </div>
              </li>
            ))}
          </ol>

          <p className="text-xs text-content-muted">
            {pages.length} page{pages.length === 1 ? '' : 's'} in the combined document. Use the
            page panel to reorder individual pages.
          </p>

          {sources.length > 1 && formFields.length > 0 && (
            <div className="flex gap-2 rounded-lg border border-warn/40 bg-warn-soft/40 p-3">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-content">
                This document has interactive form fields. Combining pages from more than one file
                flattens them: the values stay visible but stop being editable. That is a PDF
                structure limitation, not a choice - a merged document can only carry one form.
              </p>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
