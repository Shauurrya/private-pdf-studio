'use client';

import { useCallback, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  Command,
  Download,
  EyeOff,
  FolderOpen,
  Highlighter,
  ImagePlus,
  Monitor,
  Moon,
  MousePointer2,
  PanelLeft,
  PanelLeftClose,
  PenLine,
  Percent,
  Redo2,
  Scan,
  Search,
  Signature,
  Square,
  StickyNote,
  StretchHorizontal,
  Sun,
  TextSelect,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ThemePreference, ToolId, ZoomMode } from '@/types/editor';
import { MAX_ZOOM, MIN_ZOOM } from '@/types/editor';
import { createImageObject } from '@/lib/editor/factories';
import { importImageFile } from '@/lib/pdf/assetBridge';
import { releaseAsset } from '@/lib/storage/assets';
import { presentationFor } from '@/lib/utils/errors';
import { IMAGE_ACCEPT } from '@/lib/utils/files';
import { modifierLabel } from '@/lib/utils/platform';
import { redoLabel, undoLabel } from '@/store/history';
import { selectCanRedo, selectCanUndo, useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { useIsMounted } from '@/hooks/useElementSize';
import { useTheme } from '@/hooks/useTheme';
import { Button, IconButton, Segmented, type SegmentedOption } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Feedback';
import { TextInput } from '@/components/ui/Fields';

/**
 * The desktop top bar.
 *
 * Holds no state beyond the in-progress rename: every control reads and writes
 * the stores directly, so the same action taken from the command palette, a
 * shortcut or this bar goes through exactly one code path.
 *
 * Two of the "tools" are not tools at all. Image and signature produce an object
 * immediately rather than arming a drag on the canvas, so they never call
 * `setTool` - a mode the user cannot get out of by drawing something would be a
 * lie about how the tool behaves.
 */

export interface ToolbarProps {
  /** Opens the file picker. Owned by the shell, which also handles drops. */
  onOpen: () => void;
  onExport: () => void;
}

export interface ToolDefinition {
  readonly id: ToolId;
  readonly label: string;
  /** Single-key shortcut; mirrors the tool keys handled in `useShortcuts`. */
  readonly hint: string;
  readonly icon: ReactNode;
}

const ICON = 'h-4 w-4';

export const TOOLS: readonly ToolDefinition[] = [
  { id: 'select', label: 'Select', hint: 'V', icon: <MousePointer2 className={ICON} /> },
  { id: 'text', label: 'Text', hint: 'T', icon: <Type className={ICON} /> },
  { id: 'draw', label: 'Pen', hint: 'P', icon: <PenLine className={ICON} /> },
  { id: 'highlight', label: 'Highlighter', hint: 'H', icon: <Highlighter className={ICON} /> },
  { id: 'markup', label: 'Text markup', hint: 'M', icon: <TextSelect className={ICON} /> },
  { id: 'shape', label: 'Shape', hint: 'S', icon: <Square className={ICON} /> },
  { id: 'note', label: 'Sticky note', hint: 'N', icon: <StickyNote className={ICON} /> },
  { id: 'redact', label: 'Redact', hint: 'R', icon: <EyeOff className={ICON} /> },
];

export interface ActionToolDefinition {
  readonly id: 'image' | 'signature';
  readonly label: string;
  readonly icon: ReactNode;
}

export const ACTION_TOOLS: readonly ActionToolDefinition[] = [
  { id: 'image', label: 'Place an image', icon: <ImagePlus className={ICON} /> },
  { id: 'signature', label: 'Signature', icon: <Signature className={ICON} /> },
];

export const THEME_META: Record<ThemePreference, { label: string; icon: ReactNode }> = {
  light: { label: 'Light', icon: <Sun className={ICON} /> },
  dark: { label: 'Dark', icon: <Moon className={ICON} /> },
  system: { label: 'System', icon: <Monitor className={ICON} /> },
};

const ZOOM_MODES: readonly SegmentedOption<ZoomMode>[] = [
  {
    value: 'fit-width',
    label: 'Fit width',
    title: 'Fit the page width to the window',
    icon: <StretchHorizontal className={ICON} />,
  },
  {
    value: 'fit-page',
    label: 'Fit page',
    title: 'Fit the whole page in the window',
    icon: <Scan className={ICON} />,
  },
  {
    value: 'actual',
    label: 'Actual size',
    title: 'Actual size (100%)',
    icon: <Percent className={ICON} />,
  },
];

const ZOOM_STEP = 1.2;

/**
 * Imports an image file and places it on the current page.
 *
 * Exported because the phone toolbar offers the same action from its tool
 * sheet, and duplicating the storage/placement sequence in two components is
 * how the two would eventually disagree about pinning.
 */
export function useImagePlacement() {
  const inputRef = useRef<HTMLInputElement>(null);
  const notify = useUiStore((s) => s.notify);
  const setBusy = useUiStore((s) => s.setBusy);

  const promptForImage = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const onImageChosen = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0];
      // Reset before any await, so choosing the same file twice still fires.
      event.currentTarget.value = '';
      if (!file) return;

      setBusy(`Preparing ${file.name}`);
      try {
        const stored = await importImageFile(file);
        const doc = useDocumentStore.getState();
        const ui = useUiStore.getState();
        const page = doc.pages[ui.view.currentPageIndex] ?? doc.pages[0];
        if (!page) {
          notify('error', 'No page to place the image on', 'Open a PDF first.');
          return;
        }

        const object = createImageObject(page.id, stored, page.baseSize);
        doc.addObject(object);
        ui.selectObjects([object.id], 'replace');
        // Placing leaves the user with something selected, so hand them the
        // tool that can move it.
        ui.setTool('select');

        // The object now references the asset, so the import-time pin has done
        // its job; leaving it on would keep the bytes forever after a delete.
        await releaseAsset(stored.assetId);

        if (stored.converted) {
          notify(
            'info',
            'Image re-encoded',
            'PDF can only embed PNG and JPEG, so it was converted here on your device.',
          );
        }
      } catch (err) {
        const presentation = presentationFor(err);
        notify('error', presentation.title, presentation.description);
      } finally {
        setBusy(null);
      }
    },
    [notify, setBusy],
  );

  return { inputRef, promptForImage, onImageChosen };
}

/**
 * Moves focus into the search field once the panel has mounted.
 *
 * A macrotask rather than `requestAnimationFrame`: the panel is mounted during
 * React's commit, so no paint needs to happen first, and rAF is not delivered at
 * all to a tab that is not producing frames - which would leave the field
 * unfocused in a background tab or a headless capture.
 */
export function focusSearchField(): void {
  setTimeout(() => {
    document.querySelector<HTMLInputElement>('[data-search-input="true"]')?.focus();
  }, 0);
}

export function Toolbar({ onOpen, onExport }: ToolbarProps) {
  const pageCount = useDocumentStore((s) => s.pages.length);
  const documentName = useDocumentStore((s) => s.documentName);
  const setDocumentName = useDocumentStore((s) => s.setDocumentName);
  const history = useDocumentStore((s) => s.history);
  const canUndo = useDocumentStore(selectCanUndo);
  const canRedo = useDocumentStore(selectCanRedo);
  const undo = useDocumentStore((s) => s.undo);
  const redo = useDocumentStore((s) => s.redo);

  const tool = useUiStore((s) => s.tool);
  const setTool = useUiStore((s) => s.setTool);
  const zoom = useUiStore((s) => s.view.zoom);
  const zoomMode = useUiStore((s) => s.view.zoomMode);
  const sidebarOpen = useUiStore((s) => s.view.sidebarOpen);
  const setZoom = useUiStore((s) => s.setZoom);
  const setZoomMode = useUiStore((s) => s.setZoomMode);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const setSidebar = useUiStore((s) => s.setSidebar);
  const openDialog = useUiStore((s) => s.openDialog);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);

  const { theme, cycleTheme } = useTheme();
  const { inputRef, promptForImage, onImageChosen } = useImagePlacement();
  const mounted = useIsMounted();

  const [draftName, setDraftName] = useState<string | null>(null);

  const hasDocument = pageCount > 0;
  // Printing the platform modifier before mount would disagree with the server
  // render on Apple hardware, so hints stay generic for that first paint.
  const mod = mounted ? modifierLabel() : 'Ctrl';

  const commitName = useCallback(() => {
    setDraftName((draft) => {
      if (draft === null) return null;
      const next = draft.trim();
      if (next.length > 0) setDocumentName(next);
      return null;
    });
  }, [setDocumentName]);

  const undoName = undoLabel(history);
  const redoName = redoLabel(history);

  return (
    <header
      aria-label="Toolbar"
      className="z-toolbar flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface px-3"
    >
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => void onImageChosen(event)}
      />

      {/* ---- document ---------------------------------------------------- */}
      <div className="flex shrink-0 items-center gap-2">
        <Button
          size="sm"
          icon={<FolderOpen className={ICON} />}
          onClick={onOpen}
          title={`Open a PDF (${mod}+O)`}
        >
          Open
        </Button>

        {hasDocument ? (
          <>
            <div className="w-40 xl:w-56">
              <TextInput
                value={draftName ?? documentName}
                aria-label="Document name"
                title={documentName}
                spellCheck={false}
                onChange={(event) => setDraftName(event.currentTarget.value)}
                onBlur={commitName}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commitName();
                    event.currentTarget.blur();
                  } else if (event.key === 'Escape') {
                    setDraftName(null);
                    event.currentTarget.blur();
                  }
                }}
              />
            </div>
            <Badge>{pageCount === 1 ? '1 page' : `${pageCount} pages`}</Badge>
          </>
        ) : (
          <span className="text-sm text-content-muted">No document open</span>
        )}
      </div>

      {/* ---- tools ------------------------------------------------------- */}
      <div
        role="group"
        aria-label="Tools"
        className="scrollbar-slim flex min-w-0 flex-1 items-center justify-center gap-0.5 overflow-x-auto"
      >
        {TOOLS.map((definition) => (
          <IconButton
            key={definition.id}
            label={definition.label}
            title={`${definition.label} (${definition.hint})`}
            icon={definition.icon}
            active={tool === definition.id}
            disabled={!hasDocument}
            onClick={() => setTool(definition.id)}
          />
        ))}

        <Divider />

        <IconButton
          label="Place an image"
          title="Place an image on this page"
          icon={<ImagePlus className={ICON} />}
          disabled={!hasDocument}
          onClick={promptForImage}
        />
        <IconButton
          label="Signature"
          title="Draw, type or import a signature"
          icon={<Signature className={ICON} />}
          disabled={!hasDocument}
          onClick={() => openDialog('signature')}
        />
      </div>

      {/* ---- history, view, export --------------------------------------- */}
      <div className="flex shrink-0 items-center gap-0.5">
        <IconButton
          label={undoName ? `Undo ${undoName.toLowerCase()}` : 'Undo'}
          title={undoName ? `Undo ${undoName.toLowerCase()} (${mod}+Z)` : `Undo (${mod}+Z)`}
          icon={<Undo2 className={ICON} />}
          disabled={!canUndo}
          onClick={undo}
        />
        <IconButton
          label={redoName ? `Redo ${redoName.toLowerCase()}` : 'Redo'}
          title={
            redoName ? `Redo ${redoName.toLowerCase()} (${mod}+Shift+Z)` : `Redo (${mod}+Shift+Z)`
          }
          icon={<Redo2 className={ICON} />}
          disabled={!canRedo}
          onClick={redo}
        />

        <Divider />

        <IconButton
          label="Zoom out"
          title={`Zoom out (${mod}+-)`}
          icon={<ZoomOut className={ICON} />}
          disabled={!hasDocument || zoom <= MIN_ZOOM + 1e-6}
          onClick={() => setZoom(zoom / ZOOM_STEP)}
        />
        <span className="w-12 text-center font-mono text-xs tabular-nums text-content-muted">
          <span className="sr-only">Zoom </span>
          {Math.round(zoom * 100)}%
        </span>
        <IconButton
          label="Zoom in"
          title={`Zoom in (${mod}+=)`}
          icon={<ZoomIn className={ICON} />}
          disabled={!hasDocument || zoom >= MAX_ZOOM - 1e-6}
          onClick={() => setZoom(zoom * ZOOM_STEP)}
        />
        <Segmented<ZoomMode>
          label="Zoom mode"
          size="sm"
          iconOnly
          className="ml-1"
          value={zoomMode}
          options={ZOOM_MODES}
          onChange={(mode) => setZoomMode(mode, mode === 'actual' ? 1 : undefined)}
        />

        <Divider />

        <IconButton
          label="Find in document"
          title={`Find in document (${mod}+F)`}
          icon={<Search className={ICON} />}
          disabled={!hasDocument}
          className="hidden lg:inline-flex"
          onClick={() => {
            setSidebar('search');
            focusSearchField();
          }}
        />
        <IconButton
          label="Command palette"
          title={`Command palette (${mod}+K)`}
          icon={<Command className={ICON} />}
          className="hidden lg:inline-flex"
          onClick={() => setCommandPaletteOpen(true)}
        />
        <IconButton
          label={sidebarOpen ? 'Hide the sidebar' : 'Show the sidebar'}
          title={`${sidebarOpen ? 'Hide' : 'Show'} the sidebar (${mod}+B)`}
          icon={sidebarOpen ? <PanelLeftClose className={ICON} /> : <PanelLeft className={ICON} />}
          active={sidebarOpen}
          onClick={toggleSidebar}
        />
        <IconButton
          label={`Change theme (currently ${THEME_META[theme].label.toLowerCase()})`}
          title={`Theme: ${THEME_META[theme].label}`}
          icon={THEME_META[theme].icon}
          onClick={cycleTheme}
        />

        <Button
          variant="primary"
          size="sm"
          className="ml-1"
          icon={<Download className={ICON} />}
          disabled={!hasDocument}
          title={`Export the edited PDF (${mod}+S)`}
          onClick={onExport}
        >
          Export
        </Button>
      </div>
    </header>
  );
}

function Divider() {
  return <span className="mx-1 h-6 w-px shrink-0 bg-border" aria-hidden="true" />;
}
