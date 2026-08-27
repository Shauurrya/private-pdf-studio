'use client';

import { useState } from 'react';
import {
  Download,
  FilePlus2,
  FileStack,
  FolderOpen,
  MoreHorizontal,
  Search,
  Undo2,
  Wrench,
} from 'lucide-react';
import { IMAGE_ACCEPT } from '@/lib/utils/files';
import { cn } from '@/lib/utils/cn';
import { selectCanUndo, useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { useTheme } from '@/hooks/useTheme';
import { Sheet } from '@/components/ui/Dialog';
import { ACTION_TOOLS, THEME_META, TOOLS, useImagePlacement } from './Toolbar';

/**
 * The phone toolbar.
 *
 * Deliberately not a shrunken desktop toolbar. Five thumb-sized actions sit on
 * the bottom bar where a thumb can reach them, and everything else lives in a
 * bottom sheet. Every target is at least 44px, and the bar clears the Android
 * gesture area with `pb-safe`.
 */

export interface MobileToolbarProps {
  readonly onOpen: () => void;
  readonly onExport: () => void;
}

export function MobileToolbar({ onOpen, onExport }: MobileToolbarProps) {
  const [sheet, setSheet] = useState<'tools' | 'more' | null>(null);

  const pages = useDocumentStore((s) => s.pages);
  const undo = useDocumentStore((s) => s.undo);
  const canUndo = useDocumentStore(selectCanUndo);

  const tool = useUiStore((s) => s.tool);
  const setTool = useUiStore((s) => s.setTool);
  const setSidebar = useUiStore((s) => s.setSidebar);
  const openDialog = useUiStore((s) => s.openDialog);
  const { theme, cycleTheme } = useTheme();

  const { inputRef, promptForImage, onImageChosen } = useImagePlacement();
  const hasDocument = pages.length > 0;

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => void onImageChosen(event)}
      />

      <nav
        className="flex shrink-0 items-stretch justify-around border-t border-border bg-surface pb-safe"
        aria-label="Editor actions"
      >
        {!hasDocument ? (
          <BarButton icon={<FolderOpen className="h-5 w-5" />} label="Open" onClick={onOpen} />
        ) : (
          <>
            <BarButton
              icon={<Wrench className="h-5 w-5" />}
              label="Tools"
              active={tool !== 'select'}
              onClick={() => setSheet('tools')}
            />
            <BarButton
              icon={<FileStack className="h-5 w-5" />}
              label="Pages"
              onClick={() => setSidebar('thumbnails')}
            />
            <BarButton
              icon={<Undo2 className="h-5 w-5" />}
              label="Undo"
              disabled={!canUndo}
              onClick={undo}
            />
            <BarButton
              icon={<Download className="h-5 w-5" />}
              label="Export"
              onClick={onExport}
            />
            <BarButton
              icon={<MoreHorizontal className="h-5 w-5" />}
              label="More"
              onClick={() => setSheet('more')}
            />
          </>
        )}
      </nav>

      <Sheet open={sheet === 'tools'} onClose={() => setSheet(null)} title="Tools">
        <div className="grid grid-cols-3 gap-2">
          {TOOLS.map((definition) => (
            <SheetTile
              key={definition.id}
              icon={definition.icon}
              label={definition.label}
              active={tool === definition.id}
              onClick={() => {
                setTool(definition.id);
                setSheet(null);
              }}
            />
          ))}
          {ACTION_TOOLS.map((definition) => (
            <SheetTile
              key={definition.id}
              icon={definition.icon}
              label={definition.label}
              onClick={() => {
                setSheet(null);
                if (definition.id === 'image') promptForImage();
                else openDialog('signature');
              }}
            />
          ))}
        </div>
      </Sheet>

      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} title="More">
        <div className="grid grid-cols-3 gap-2">
          <SheetTile
            icon={<FolderOpen className="h-5 w-5" />}
            label="Open PDF"
            onClick={() => {
              setSheet(null);
              onOpen();
            }}
          />
          <SheetTile
            icon={<Search className="h-5 w-5" />}
            label="Find"
            onClick={() => {
              setSheet(null);
              setSidebar('search');
            }}
          />
          <SheetTile
            icon={<FilePlus2 className="h-5 w-5" />}
            label="Insert page"
            onClick={() => {
              setSheet(null);
              openDialog('insert-page');
            }}
          />
          <SheetTile
            icon={THEME_META[theme].icon}
            label={`Theme: ${THEME_META[theme].label}`}
            onClick={cycleTheme}
          />
          {(
            [
              ['merge', 'Merge PDFs'],
              ['split', 'Split PDF'],
              ['watermark', 'Watermark'],
              ['metadata', 'Properties'],
              ['batch', 'Batch tools'],
              ['privacy', 'Privacy'],
              ['shortcuts', 'Shortcuts'],
              ['about', 'About'],
            ] as const
          ).map(([dialog, label]) => (
            <SheetTile
              key={dialog}
              icon={<MoreHorizontal className="h-5 w-5" />}
              label={label}
              onClick={() => {
                setSheet(null);
                openDialog(dialog);
              }}
            />
          ))}
        </div>
      </Sheet>
    </>
  );
}

function BarButton({
  icon,
  label,
  onClick,
  active = false,
  disabled = false,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active || undefined}
      className={cn(
        'flex min-h-touch flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 transition-colors',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
        disabled ? 'text-content-faint opacity-50' : active ? 'text-accent' : 'text-content-muted',
      )}
    >
      {icon}
      <span className="text-[10px] font-medium">{label}</span>
    </button>
  );
}

function SheetTile({
  icon,
  label,
  onClick,
  active = false,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active || undefined}
      className={cn(
        'flex min-h-touch flex-col items-center justify-center gap-1.5 rounded-lg border p-3 text-center transition-colors',
        active
          ? 'border-accent bg-accent-soft text-accent'
          : 'border-border text-content hover:bg-surface-sunken',
      )}
    >
      {icon}
      <span className="text-2xs font-medium leading-tight">{label}</span>
    </button>
  );
}
