'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Combine,
  Download,
  FilePlus2,
  FolderOpen,
  Info,
  Keyboard,
  Layers,
  Moon,
  PenTool,
  Scissors,
  Search,
  ShieldOff,
  Stamp,
  Tags,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MAX_ZOOM, MIN_ZOOM } from '@/types/editor';
import { cn } from '@/lib/utils/cn';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { Kbd } from '@/components/ui/Feedback';
import { focusSearchField } from '@/components/toolbar/Toolbar';

/**
 * The command palette.
 *
 * A combobox with an owned listbox, driven entirely from the keyboard: arrows
 * move the active option, Enter runs it, Escape closes. `aria-activedescendant`
 * is used rather than moving DOM focus, so the input keeps focus and typing
 * continues to filter while the highlight moves - the pattern every palette
 * uses and the only one that works for screen readers here.
 *
 * Commands that need an open document are disabled with a stated reason rather
 * than hidden, so the palette stays a reliable map of what the app can do.
 */

interface Command {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly icon: React.ReactNode;
  readonly keys?: string;
  readonly needsDocument?: boolean;
  readonly run: () => void;
}

export interface CommandPaletteProps {
  readonly onOpen: () => void;
  readonly onExport: () => void;
}

const ICON = 'h-4 w-4';

export function CommandPalette({ onOpen, onExport }: CommandPaletteProps) {
  const open = useUiStore((s) => s.commandPaletteOpen);
  const setOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const hasDocument = useDocumentStore((s) => s.pages.length > 0);

  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const commands = useCommands({ onOpen, onExport });

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands;
    // Subsequence matching, so "spl" finds "Split PDF" and "tdm" finds
    // "Toggle dark mode" - cheap, predictable, and no dependency.
    return commands.filter((command) => isSubsequence(needle, `${command.group} ${command.label}`.toLowerCase()));
  }, [commands, query]);

  useEffect(() => {
    setActive(0);
  }, [query, open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      // The input mounts with the portal, so focus has to wait a frame.
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const isDisabled = (command: Command) => command.needsDocument === true && !hasDocument;

  const runActive = () => {
    const command = filtered[active];
    if (!command || isDisabled(command)) return;
    setOpen(false);
    command.run();
  };

  return createPortal(
    <div className="fixed inset-0 z-palette flex items-start justify-center p-4 pt-[12vh]">
      <div
        className="fixed inset-0 bg-black/50 animate-fade-in"
        aria-hidden="true"
        onClick={() => setOpen(false)}
      />

      <div className="relative w-full max-w-lg overflow-hidden rounded-card bg-surface-overlay shadow-popover animate-scale-in">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="h-4 w-4 shrink-0 text-content-faint" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={filtered[active] ? `${listId}-${filtered[active].id}` : undefined}
            aria-autocomplete="list"
            aria-label="Search commands"
            placeholder="Type a command..."
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((i) => (filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                runActive();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setOpen(false);
              }
            }}
            className="h-12 flex-1 bg-transparent text-sm text-content placeholder:text-content-faint focus:outline-none"
          />
          <Kbd keys="Escape" />
        </div>

        <ul id={listId} role="listbox" aria-label="Commands" className="scrollbar-slim max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-content-muted">
              No commands match &quot;{query}&quot;
            </li>
          )}

          {filtered.map((command, index) => {
            const disabled = isDisabled(command);
            return (
              <li
                key={command.id}
                id={`${listId}-${command.id}`}
                role="option"
                aria-selected={index === active}
                aria-disabled={disabled || undefined}
                onMouseEnter={() => setActive(index)}
                onClick={() => {
                  if (disabled) return;
                  setOpen(false);
                  command.run();
                }}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm',
                  index === active && !disabled && 'bg-accent-soft',
                  disabled && 'cursor-not-allowed opacity-50',
                )}
              >
                <span className="shrink-0 text-content-muted">{command.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-content">{command.label}</span>
                  <span className="block text-2xs text-content-faint">
                    {disabled ? 'Open a PDF first' : command.group}
                  </span>
                </span>
                {command.keys && <Kbd keys={command.keys} />}
              </li>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

function useCommands({ onOpen, onExport }: CommandPaletteProps): Command[] {
  const setTool = useUiStore((s) => s.setTool);
  const setSidebar = useUiStore((s) => s.setSidebar);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const openDialog = useUiStore((s) => s.openDialog);
  const setZoom = useUiStore((s) => s.setZoom);
  const setTheme = useUiStore((s) => s.setTheme);

  return useMemo(() => {
    const ui = () => useUiStore.getState();

    return [
      { id: 'open', label: 'Open PDF', group: 'File', icon: <FolderOpen className={ICON} />, keys: 'Mod+O', run: onOpen },
      {
        id: 'export',
        label: 'Export PDF',
        group: 'File',
        icon: <Download className={ICON} />,
        keys: 'Mod+S',
        needsDocument: true,
        run: onExport,
      },
      {
        id: 'merge',
        label: 'Merge PDFs',
        group: 'File',
        icon: <Combine className={ICON} />,
        run: () => openDialog('merge'),
      },
      {
        id: 'split',
        label: 'Split PDF',
        group: 'File',
        icon: <Scissors className={ICON} />,
        needsDocument: true,
        run: () => openDialog('split'),
      },
      {
        id: 'batch',
        label: 'Batch tools',
        group: 'File',
        icon: <Layers className={ICON} />,
        run: () => openDialog('batch'),
      },

      {
        id: 'text',
        label: 'Add text',
        group: 'Tools',
        icon: <Type className={ICON} />,
        keys: 'T',
        needsDocument: true,
        run: () => setTool('text'),
      },
      {
        id: 'signature',
        label: 'Add signature',
        group: 'Tools',
        icon: <PenTool className={ICON} />,
        needsDocument: true,
        run: () => openDialog('signature'),
      },
      {
        id: 'redact',
        label: 'Redact',
        group: 'Tools',
        icon: <ShieldOff className={ICON} />,
        keys: 'R',
        needsDocument: true,
        run: () => setTool('redact'),
      },
      {
        id: 'watermark',
        label: 'Watermark',
        group: 'Tools',
        icon: <Stamp className={ICON} />,
        needsDocument: true,
        run: () => openDialog('watermark'),
      },
      {
        id: 'insert-page',
        label: 'Insert blank page',
        group: 'Pages',
        icon: <FilePlus2 className={ICON} />,
        needsDocument: true,
        run: () => openDialog('insert-page'),
      },

      {
        id: 'search',
        label: 'Find in document',
        group: 'View',
        icon: <Search className={ICON} />,
        keys: 'Mod+F',
        needsDocument: true,
        run: () => {
          setSidebar('search');
          focusSearchField();
        },
      },
      {
        id: 'thumbnails',
        label: 'Toggle page panel',
        group: 'View',
        icon: <Layers className={ICON} />,
        keys: 'Mod+B',
        needsDocument: true,
        run: toggleSidebar,
      },
      {
        id: 'zoom-in',
        label: 'Zoom in',
        group: 'View',
        icon: <ZoomIn className={ICON} />,
        keys: 'Mod+=',
        needsDocument: true,
        run: () => setZoom(Math.min(MAX_ZOOM, ui().view.zoom * 1.2)),
      },
      {
        id: 'zoom-out',
        label: 'Zoom out',
        group: 'View',
        icon: <ZoomOut className={ICON} />,
        keys: 'Mod+-',
        needsDocument: true,
        run: () => setZoom(Math.max(MIN_ZOOM, ui().view.zoom / 1.2)),
      },
      {
        id: 'theme',
        label: 'Toggle dark mode',
        group: 'View',
        icon: <Moon className={ICON} />,
        keys: 'Mod+Shift+D',
        run: () => setTheme(ui().theme === 'dark' ? 'light' : 'dark'),
      },

      {
        id: 'metadata',
        label: 'Document properties',
        group: 'Document',
        icon: <Tags className={ICON} />,
        needsDocument: true,
        run: () => openDialog('metadata'),
      },
      {
        id: 'privacy',
        label: 'Privacy and local data',
        group: 'Help',
        icon: <ShieldOff className={ICON} />,
        run: () => openDialog('privacy'),
      },
      {
        id: 'shortcuts',
        label: 'Keyboard shortcuts',
        group: 'Help',
        icon: <Keyboard className={ICON} />,
        run: () => openDialog('shortcuts'),
      },
      {
        id: 'about',
        label: 'About Private PDF Studio',
        group: 'Help',
        icon: <Info className={ICON} />,
        run: () => openDialog('about'),
      },
    ];
  }, [onOpen, onExport, setTool, setSidebar, toggleSidebar, openDialog, setZoom, setTheme]);
}

/** True when every character of `needle` appears in `haystack`, in order. */
function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const char of haystack) {
    if (char === needle[i]) i += 1;
    if (i === needle.length) return true;
  }
  return i === needle.length;
}
