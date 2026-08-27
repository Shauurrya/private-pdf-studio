'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { restrictToVerticalAxis, restrictToParentElement } from '@dnd-kit/modifiers';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Check,
  Copy,
  FilePlus2,
  GripVertical,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
} from 'lucide-react';
import type { PageId, WorkingPage } from '@/types/document';
import { cn } from '@/lib/utils/cn';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { useBitmapCanvas, useThumbnails } from '@/hooks/useThumbnails';
import { Button, IconButton } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Feedback';

/**
 * The page organiser.
 *
 * Reordering uses dnd-kit with both a pointer sensor and a keyboard sensor, so
 * a page can be moved with the keyboard alone - drag-only reordering locks out
 * anyone not using a mouse, and there is no other way to reorder pages in this
 * app.
 *
 * Thumbnails are requested lazily as rows scroll into view. Opening a 400-page
 * document renders the handful of thumbnails on screen, not four hundred.
 *
 * Selection state is never conveyed by colour alone: a selected page carries a
 * ring, a tick badge, and `aria-selected`.
 */

export function ThumbnailPanel() {
  const pages = useDocumentStore((s) => s.pages);
  const objects = useDocumentStore((s) => s.objects);
  const reorderPageIds = useDocumentStore((s) => s.reorderPageIds);
  const rotatePages = useDocumentStore((s) => s.rotatePages);
  const duplicatePages = useDocumentStore((s) => s.duplicatePages);
  const deletePages = useDocumentStore((s) => s.deletePages);

  const selectedPageIds = useUiStore((s) => s.selection.pageIds);
  const anchorId = useUiStore((s) => s.selection.pageAnchorId);
  const currentPageIndex = useUiStore((s) => s.view.currentPageIndex);
  const selectPages = useUiStore((s) => s.selectPages);
  const setPageAnchor = useUiStore((s) => s.setPageAnchor);
  const setCurrentPage = useUiStore((s) => s.setCurrentPage);
  const openDialog = useUiStore((s) => s.openDialog);
  const notify = useUiStore((s) => s.notify);

  const { request, get, prune } = useThumbnails();
  const selected = useMemo(() => new Set(selectedPageIds), [selectedPageIds]);

  // Drop thumbnails for pages that no longer exist, so deleting 300 pages does
  // not leave 300 bitmaps resident.
  useEffect(() => {
    prune(pages);
  }, [pages, prune]);

  const objectCounts = useMemo(() => {
    const counts = new Map<PageId, number>();
    for (const object of objects) counts.set(object.pageId, (counts.get(object.pageId) ?? 0) + 1);
    return counts;
  }, [objects]);

  const sensors = useSensors(
    // A small activation distance keeps a click from being read as a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const from = pages.findIndex((p) => p.id === active.id);
      const to = pages.findIndex((p) => p.id === over.id);
      if (from === -1 || to === -1) return;

      const next = [...pages];
      const [moved] = next.splice(from, 1);
      if (!moved) return;
      next.splice(to, 0, moved);
      reorderPageIds(next.map((p) => p.id));
    },
    [pages, reorderPageIds],
  );

  const onSelect = useCallback(
    (page: WorkingPage, index: number, event: React.MouseEvent | React.KeyboardEvent) => {
      const additive = event.metaKey || event.ctrlKey;
      const range = event.shiftKey;

      if (range && anchorId) {
        const anchorIndex = pages.findIndex((p) => p.id === anchorId);
        if (anchorIndex !== -1) {
          const [from, to] = anchorIndex < index ? [anchorIndex, index] : [index, anchorIndex];
          selectPages(
            pages.slice(from, to + 1).map((p) => p.id),
            additive ? 'add' : 'replace',
          );
          setCurrentPage(index);
          return;
        }
      }

      if (additive) {
        selectPages([page.id], 'toggle');
        setPageAnchor(page.id);
      } else {
        selectPages([page.id], 'replace');
      }
      setCurrentPage(index);
    },
    [anchorId, pages, selectPages, setPageAnchor, setCurrentPage],
  );

  // Memoised because the two callbacks below depend on it; a fresh array each
  // render would rebuild them on every keystroke elsewhere in the app.
  const targets = useMemo(
    () => (selectedPageIds.length > 0 ? selectedPageIds : []),
    [selectedPageIds],
  );

  const withTargets = useCallback(
    (action: (ids: readonly PageId[]) => void) => () => {
      const ids =
        targets.length > 0
          ? targets
          : [pages[currentPageIndex]?.id].filter((id): id is PageId => id !== undefined);
      if (ids.length > 0) action(ids);
    },
    [targets, pages, currentPageIndex],
  );

  const onDelete = useCallback(() => {
    const ids =
      targets.length > 0
        ? targets
        : [pages[currentPageIndex]?.id].filter((id): id is PageId => id !== undefined);
    if (ids.length === 0) return;
    if (ids.length >= pages.length) {
      // The store refuses to empty the document; say why rather than appearing
      // to do nothing.
      notify(
        'warning',
        'Cannot delete every page',
        'A document needs at least one page. Close the document instead.',
      );
      return;
    }
    deletePages(ids);
    selectPages([], 'replace');
  }, [targets, pages, currentPageIndex, deletePages, selectPages, notify]);

  if (pages.length === 0) return null;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-2">
        <span className="mr-auto pl-1 text-2xs text-content-muted" aria-live="polite">
          {selectedPageIds.length > 0
            ? `${selectedPageIds.length} of ${pages.length} selected`
            : `${pages.length} page${pages.length === 1 ? '' : 's'}`}
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            selectPages(
              selectedPageIds.length === pages.length ? [] : pages.map((p) => p.id),
              'replace',
            )
          }
        >
          {selectedPageIds.length === pages.length ? 'Clear' : 'Select all'}
        </Button>
      </div>

      <div className="flex items-center gap-0.5 border-b border-border px-2 py-1.5">
        <IconButton
          label="Rotate anti-clockwise"
          icon={<RotateCcw className="h-4 w-4" />}
          size="sm"
          onClick={withTargets((ids) => rotatePages(ids, -90))}
        />
        <IconButton
          label="Rotate clockwise"
          icon={<RotateCw className="h-4 w-4" />}
          size="sm"
          onClick={withTargets((ids) => rotatePages(ids, 90))}
        />
        <IconButton
          label="Duplicate page"
          icon={<Copy className="h-4 w-4" />}
          size="sm"
          onClick={withTargets((ids) => duplicatePages(ids))}
        />
        <IconButton
          label="Insert a blank page"
          icon={<FilePlus2 className="h-4 w-4" />}
          size="sm"
          onClick={() => openDialog('insert-page', { index: currentPageIndex + 1 })}
        />
        <IconButton
          label="Extract selected pages"
          icon={<Scissors className="h-4 w-4" />}
          size="sm"
          onClick={() => openDialog('split', { pageIds: targets })}
        />
        <div className="ml-auto">
          <IconButton
            label="Delete page"
            icon={<Trash2 className="h-4 w-4" />}
            size="sm"
            variant="ghost"
            className="text-danger"
            onClick={onDelete}
          />
        </div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        modifiers={[restrictToVerticalAxis, restrictToParentElement]}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up page ${indexOf(pages, active.id) + 1}.`,
            onDragOver: ({ active, over }) =>
              over
                ? `Page ${indexOf(pages, active.id) + 1} is over position ${indexOf(pages, over.id) + 1}.`
                : undefined,
            onDragEnd: ({ active, over }) =>
              over
                ? `Page ${indexOf(pages, active.id) + 1} dropped at position ${indexOf(pages, over.id) + 1}.`
                : 'Page returned to its original position.',
            onDragCancel: ({ active }) =>
              `Dragging cancelled. Page ${indexOf(pages, active.id) + 1} returned to its position.`,
          },
        }}
      >
        <SortableContext items={pages.map((p) => p.id)} strategy={verticalListSortingStrategy}>
          <ul
            className="scrollbar-slim min-h-0 flex-1 space-y-2 overflow-y-auto p-2"
            aria-label="Pages"
            aria-multiselectable="true"
            role="listbox"
          >
            {pages.map((page, index) => (
              <ThumbnailRow
                key={page.id}
                page={page}
                index={index}
                total={pages.length}
                selected={selected.has(page.id)}
                current={index === currentPageIndex}
                objectCount={objectCounts.get(page.id) ?? 0}
                request={request}
                get={get}
                onSelect={onSelect}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </div>
  );
}

function indexOf(pages: readonly WorkingPage[], id: string | number): number {
  return pages.findIndex((p) => p.id === id);
}

interface ThumbnailRowProps {
  readonly page: WorkingPage;
  readonly index: number;
  readonly total: number;
  readonly selected: boolean;
  readonly current: boolean;
  readonly objectCount: number;
  readonly request: (page: WorkingPage) => void;
  readonly get: (page: WorkingPage) => { bitmap: ImageBitmap; width: number; height: number } | null;
  readonly onSelect: (page: WorkingPage, index: number, event: React.MouseEvent | React.KeyboardEvent) => void;
}

function ThumbnailRow({
  page,
  index,
  total,
  selected,
  current,
  objectCount,
  request,
  get,
  onSelect,
}: ThumbnailRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.id,
  });
  const rowRef = useRef<HTMLLIElement>(null);
  const [visible, setVisible] = useState(false);

  // Only ask for a thumbnail once the row is actually near the viewport.
  useEffect(() => {
    const element = rowRef.current;
    if (!element || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (visible) request(page);
  }, [visible, page, request]);

  const thumbnail = get(page);
  const paint = useBitmapCanvas(thumbnail?.bitmap ?? null);

  const aspect = page.rotation === 90 || page.rotation === 270
    ? page.baseSize.width / Math.max(page.baseSize.height, 1)
    : page.baseSize.height / Math.max(page.baseSize.width, 1);

  return (
    <li
      ref={(node) => {
        setNodeRef(node);
        rowRef.current = node;
      }}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      role="option"
      aria-selected={selected}
      aria-label={`Page ${index + 1} of ${total}${page.blank ? ', blank inserted page' : ''}`}
      tabIndex={0}
      onClick={(event) => onSelect(page, index, event)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(page, index, event);
        }
      }}
      className={cn(
        'group relative flex cursor-pointer items-stretch gap-2 rounded-lg border p-1.5 transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        selected
          ? 'border-accent bg-accent-soft/40'
          : 'border-transparent hover:border-border hover:bg-surface-sunken',
        current && !selected && 'border-border-strong',
        isDragging && 'z-overlay opacity-80 shadow-popover',
      )}
    >
      <button
        type="button"
        aria-label={`Reorder page ${index + 1}`}
        className="touch-target -my-1.5 flex w-6 shrink-0 cursor-grab items-center justify-center rounded text-content-faint opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 active:cursor-grabbing"
        {...attributes}
        {...listeners}
        onClick={(event) => event.stopPropagation()}
      >
        <GripVertical className="h-4 w-4" aria-hidden="true" />
      </button>

      <div
        className="relative w-20 shrink-0 overflow-hidden rounded border border-border bg-white"
        style={{ aspectRatio: `1 / ${Math.max(aspect, 0.2)}` }}
      >
        {page.blank ? (
          <div className="grid h-full w-full place-items-center bg-white">
            <span className="text-[9px] font-medium uppercase tracking-wide text-slate-400">
              Blank
            </span>
          </div>
        ) : thumbnail ? (
          <canvas ref={paint} className="h-full w-full object-contain" aria-hidden="true" />
        ) : (
          <Skeleton className="h-full w-full" />
        )}

        {selected && (
          <span
            className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-accent text-accent-contrast"
            aria-hidden="true"
          >
            <Check className="h-3 w-3" />
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-col justify-center gap-0.5">
        <span className="text-xs font-medium tabular-nums text-content">{index + 1}</span>
        <span className="text-2xs text-content-faint">
          {Math.round(page.baseSize.width)} x {Math.round(page.baseSize.height)} pt
        </span>
        {page.rotation !== 0 && (
          <span className="text-2xs text-content-muted">Rotated {page.rotation}</span>
        )}
        {objectCount > 0 && (
          <span className="text-2xs text-accent">
            {objectCount} annotation{objectCount === 1 ? '' : 's'}
          </span>
        )}
      </div>
    </li>
  );
}
