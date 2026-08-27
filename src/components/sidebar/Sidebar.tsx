'use client';

import { useCallback, useId, useRef, type ComponentType } from 'react';
import { FileStack, Info, Layers, PanelLeftClose, Search, TextCursorInput } from 'lucide-react';
import type { SidebarPanel } from '@/types/editor';
import { cn } from '@/lib/utils/cn';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { useIsMobile } from '@/hooks/useElementSize';
import { IconButton } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Dialog';
import { FormsPanel } from './FormsPanel';
import { InspectorPanel } from './InspectorPanel';
import { ObjectsPanel } from './ObjectsPanel';
import { SearchPanel } from './SearchPanel';
import { ThumbnailPanel } from './ThumbnailPanel';

/**
 * The sidebar.
 *
 * One tab rail, five panels, two shells. On a desktop it is a column beside the
 * stage; on a phone it is a bottom sheet, because a 320px column on a 390px
 * screen leaves nothing for the document. The panels themselves are identical in
 * both - only the container changes, so there is no second implementation of the
 * page organiser to keep in sync.
 *
 * The rail is a real ARIA tablist with roving tabindex: arrow keys move between
 * panels, Tab moves out of the rail and into the panel. A row of buttons that
 * merely looks like tabs would force a keyboard user to tab past every panel
 * they did not want.
 */

type PanelId = Exclude<SidebarPanel, null>;

type PanelIcon = ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;

interface PanelDefinition {
  readonly id: PanelId;
  /** Shown as the panel heading and as the tab's accessible name. */
  readonly label: string;
  readonly Icon: PanelIcon;
}

const PANELS: readonly PanelDefinition[] = [
  { id: 'thumbnails', label: 'Pages', Icon: FileStack },
  { id: 'search', label: 'Search', Icon: Search },
  { id: 'objects', label: 'Layers', Icon: Layers },
  { id: 'forms', label: 'Form', Icon: TextCursorInput },
  { id: 'inspector', label: 'Document', Icon: Info },
];

function PanelBody({ panel }: { panel: PanelId }) {
  switch (panel) {
    case 'thumbnails':
      return <ThumbnailPanel />;
    case 'search':
      return <SearchPanel />;
    case 'objects':
      return <ObjectsPanel />;
    case 'forms':
      return <FormsPanel />;
    case 'inspector':
      return <InspectorPanel />;
  }
}

export function Sidebar() {
  const isMobile = useIsMobile();
  const baseId = useId();

  const sidebar = useUiStore((s) => s.view.sidebar);
  const setSidebar = useUiStore((s) => s.setSidebar);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);

  const objectCount = useDocumentStore((s) => s.objects.length);
  const formFieldCount = useDocumentStore((s) => s.formFields.length);
  const matchCount = useUiStore((s) => s.searchMatches.length);

  // `sidebar` can legitimately be null (the panel was closed by id), but the
  // container is only mounted when it is open, so something must be shown.
  const active: PanelId = sidebar ?? 'thumbnails';
  const activeDefinition = PANELS.find((panel) => panel.id === active) ?? PANELS[0];

  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const countFor = useCallback(
    (id: PanelId): number | null => {
      if (id === 'objects') return objectCount;
      if (id === 'forms') return formFieldCount;
      if (id === 'search') return matchCount;
      return null;
    },
    [objectCount, formFieldCount, matchCount],
  );

  const onTabKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      const forward = isMobile ? 'ArrowRight' : 'ArrowDown';
      const backward = isMobile ? 'ArrowLeft' : 'ArrowUp';
      let target = -1;
      if (event.key === forward) target = (index + 1) % PANELS.length;
      else if (event.key === backward) target = (index - 1 + PANELS.length) % PANELS.length;
      else if (event.key === 'Home') target = 0;
      else if (event.key === 'End') target = PANELS.length - 1;
      if (target < 0) return;

      const definition = PANELS[target];
      if (!definition) return;
      event.preventDefault();
      setSidebar(definition.id);
      tabRefs.current[target]?.focus();
    },
    [isMobile, setSidebar],
  );

  const tabs = (
    <div
      role="tablist"
      aria-label="Sidebar panels"
      aria-orientation={isMobile ? 'horizontal' : 'vertical'}
      className={cn(
        'flex gap-1',
        isMobile
          ? 'shrink-0 items-center justify-between border-b border-border px-1 pb-2'
          : 'w-12 shrink-0 flex-col border-r border-border bg-surface-sunken p-1.5',
      )}
    >
      {PANELS.map((definition, index) => {
        const selected = definition.id === active;
        const count = countFor(definition.id);
        const { Icon } = definition;
        return (
          <button
            key={definition.id}
            ref={(node) => {
              tabRefs.current[index] = node;
            }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${definition.id}`}
            aria-selected={selected}
            aria-controls={`${baseId}-panel-${definition.id}`}
            aria-label={definition.label}
            title={definition.label}
            tabIndex={selected ? 0 : -1}
            onClick={() => setSidebar(definition.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
            className={cn(
              'relative inline-flex items-center justify-center rounded-lg transition-colors touch-target',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              isMobile ? 'h-10 flex-1 gap-2 px-2' : 'h-9 w-9',
              selected
                ? 'bg-accent-soft text-accent'
                : 'text-content-muted hover:bg-surface hover:text-content',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {isMobile && <span className="text-xs font-medium">{definition.label}</span>}
            {count !== null && count > 0 && (
              <span
                // Purely a hint that the panel has something in it; the exact
                // number is repeated in the panel itself for screen readers.
                aria-hidden
                className={cn(
                  'rounded-full bg-accent px-1 text-2xs font-semibold leading-4 text-accent-contrast',
                  isMobile ? 'static' : 'absolute -right-0.5 -top-0.5 min-w-[1rem] text-center',
                )}
              >
                {count > 99 ? '99+' : count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const panel = (
    <div
      role="tabpanel"
      id={`${baseId}-panel-${active}`}
      aria-labelledby={`${baseId}-tab-${active}`}
      tabIndex={-1}
      className="flex min-h-0 min-w-0 flex-1 flex-col outline-none"
    >
      <PanelBody panel={active} />
    </div>
  );

  if (isMobile) {
    return (
      <Sheet open onClose={toggleSidebar} title={activeDefinition?.label ?? 'Pages'} height="full">
        <div className="flex h-full flex-col">
          {tabs}
          {panel}
        </div>
      </Sheet>
    );
  }

  return (
    <aside
      aria-label="Document sidebar"
      className="flex h-full w-80 shrink-0 border-r border-border bg-surface"
    >
      {tabs}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border pl-3 pr-1.5">
          <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-content-muted">
            {activeDefinition?.label ?? 'Pages'}
          </h2>
          <IconButton
            label="Collapse sidebar"
            icon={<PanelLeftClose className="h-4 w-4" />}
            size="sm"
            onClick={toggleSidebar}
          />
        </div>
        {panel}
      </div>
    </aside>
  );
}
