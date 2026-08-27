'use client';

import { useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  EyeOff,
  Highlighter,
  Image as ImageIcon,
  Layers,
  Lock,
  PenLine,
  Signature as SignatureIcon,
  Square,
  StickyNote,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import type { EditorObject, ObjectKind } from '@/types/objects';
import { describeObject } from '@/types/objects';
import { cn } from '@/lib/utils/cn';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Feedback';

/**
 * The layer list for the current page.
 *
 * Ordering here is the export's painter order: the last item in the document
 * store's object array is drawn last and therefore sits on top. The list is
 * shown top-most-first, which is what every design tool does and the opposite
 * of the array order - so it is reversed for display only.
 */

const KIND_ICONS: Record<ObjectKind, typeof Type> = {
  text: Type,
  image: ImageIcon,
  signature: SignatureIcon,
  shape: Square,
  ink: PenLine,
  markup: Highlighter,
  note: StickyNote,
  redaction: EyeOff,
};

export function ObjectsPanel() {
  const pages = useDocumentStore((s) => s.pages);
  const objects = useDocumentStore((s) => s.objects);
  const updateObject = useDocumentStore((s) => s.updateObject);
  const deleteObjects = useDocumentStore((s) => s.deleteObjects);
  const reorderObject = useDocumentStore((s) => s.reorderObject);

  const currentPageIndex = useUiStore((s) => s.view.currentPageIndex);
  const selectedIds = useUiStore((s) => s.selection.objectIds);
  const selectObjects = useUiStore((s) => s.selectObjects);

  const currentPage = pages[currentPageIndex];
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Reversed so the topmost object is the first row.
  const pageObjects = useMemo(
    () => (currentPage ? objects.filter((o) => o.pageId === currentPage.id).reverse() : []),
    [objects, currentPage],
  );

  if (!currentPage) return null;

  if (pageObjects.length === 0) {
    return (
      <EmptyState
        icon={<Layers className="h-8 w-8" aria-hidden="true" />}
        title="Nothing on this page yet"
        description="Text, drawings, signatures and redactions you add appear here in stacking order."
      />
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-3 py-2">
        <p className="text-2xs text-content-muted">
          Page {currentPageIndex + 1} - {pageObjects.length} object
          {pageObjects.length === 1 ? '' : 's'}
        </p>
      </div>

      <ul className="scrollbar-slim min-h-0 flex-1 overflow-y-auto p-1" aria-label="Objects on this page">
        {pageObjects.map((object) => (
          <ObjectRow
            key={object.id}
            object={object}
            selected={selected.has(object.id)}
            onSelect={(additive) => selectObjects([object.id], additive ? 'toggle' : 'replace')}
            onToggleLock={() =>
              updateObject(object.id, { locked: !object.locked }, object.locked ? 'Unlock object' : 'Lock object')
            }
            onDelete={() => deleteObjects([object.id])}
            onForward={() => reorderObject(object.id, 'forward')}
            onBackward={() => reorderObject(object.id, 'backward')}
          />
        ))}
      </ul>
    </div>
  );
}

interface ObjectRowProps {
  readonly object: EditorObject;
  readonly selected: boolean;
  readonly onSelect: (additive: boolean) => void;
  readonly onToggleLock: () => void;
  readonly onDelete: () => void;
  readonly onForward: () => void;
  readonly onBackward: () => void;
}

function ObjectRow({
  object,
  selected,
  onSelect,
  onToggleLock,
  onDelete,
  onForward,
  onBackward,
}: ObjectRowProps) {
  const Icon = KIND_ICONS[object.kind];
  const isPermanentRedaction = object.kind === 'redaction' && object.mode === 'remove';

  return (
    <li
      className={cn(
        'group flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors',
        selected ? 'bg-accent-soft' : 'hover:bg-surface-sunken',
      )}
    >
      <button
        type="button"
        onClick={(event) => onSelect(event.metaKey || event.ctrlKey || event.shiftKey)}
        aria-pressed={selected}
        className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <Icon
          className={cn('h-3.5 w-3.5 shrink-0', isPermanentRedaction ? 'text-danger' : 'text-content-muted')}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate text-xs text-content">{describeObject(object)}</span>
        {object.locked && <Lock className="h-3 w-3 shrink-0 text-content-faint" aria-hidden="true" />}
      </button>

      <div className="flex items-center gap-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        <IconButton
          label={`Bring ${describeObject(object)} forward`}
          icon={<ArrowUp className="h-3 w-3" />}
          size="sm"
          onClick={onForward}
        />
        <IconButton
          label={`Send ${describeObject(object)} backward`}
          icon={<ArrowDown className="h-3 w-3" />}
          size="sm"
          onClick={onBackward}
        />
        <IconButton
          label={object.locked ? `Unlock ${describeObject(object)}` : `Lock ${describeObject(object)}`}
          icon={object.locked ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
          size="sm"
          onClick={onToggleLock}
        />
        <IconButton
          label={`Delete ${describeObject(object)}`}
          icon={<Trash2 className="h-3 w-3" />}
          size="sm"
          className="text-danger"
          onClick={onDelete}
        />
      </div>
    </li>
  );
}
