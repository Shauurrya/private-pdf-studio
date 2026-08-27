'use client';

import { useEffect } from 'react';
import { MAX_ZOOM, MIN_ZOOM } from '@/types/editor';
import { hasPrimaryModifier } from '@/lib/utils/platform';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';

/**
 * Global keyboard shortcuts.
 *
 * Two rules keep this from fighting the rest of the app:
 *
 *   1. Anything typed into a field belongs to that field. When the focus is in
 *      an input, textarea or contenteditable, only Escape is intercepted.
 *      Without this, typing "a" into the filename box would select every page.
 *
 *   2. The modifier is the platform's. `hasPrimaryModifier` reads Cmd on Apple
 *      hardware and Ctrl elsewhere, so the shortcuts feel native rather than
 *      ported.
 *
 * The catalogue below is also what the shortcut help panel renders, so the
 * documentation cannot drift from the implementation.
 */

export interface ShortcutDefinition {
  readonly keys: string;
  readonly description: string;
  readonly group: 'File' | 'Edit' | 'View' | 'Tools' | 'Pages' | 'Navigation';
}

export const SHORTCUTS: readonly ShortcutDefinition[] = [
  { keys: 'Mod+O', description: 'Open a PDF', group: 'File' },
  { keys: 'Mod+S', description: 'Export the edited PDF', group: 'File' },
  { keys: 'Mod+K', description: 'Command palette', group: 'File' },
  { keys: 'Mod+F', description: 'Find in document', group: 'File' },

  { keys: 'Mod+Z', description: 'Undo', group: 'Edit' },
  { keys: 'Mod+Shift+Z', description: 'Redo', group: 'Edit' },
  { keys: 'Mod+A', description: 'Select all (pages or objects)', group: 'Edit' },
  { keys: 'Mod+D', description: 'Duplicate selection', group: 'Edit' },
  { keys: 'Delete', description: 'Delete selection', group: 'Edit' },
  { keys: 'Escape', description: 'Cancel tool or clear selection', group: 'Edit' },

  { keys: 'Mod+=', description: 'Zoom in', group: 'View' },
  { keys: 'Mod+-', description: 'Zoom out', group: 'View' },
  { keys: 'Mod+0', description: 'Fit to width', group: 'View' },
  { keys: 'Mod+1', description: 'Actual size', group: 'View' },
  { keys: 'Mod+B', description: 'Toggle the sidebar', group: 'View' },
  { keys: 'Mod+Shift+D', description: 'Toggle dark mode', group: 'View' },
  { keys: 'F11', description: 'Fullscreen', group: 'View' },

  { keys: 'V', description: 'Select tool', group: 'Tools' },
  { keys: 'T', description: 'Text tool', group: 'Tools' },
  { keys: 'P', description: 'Pen tool', group: 'Tools' },
  { keys: 'H', description: 'Highlighter', group: 'Tools' },
  { keys: 'S', description: 'Shape tool', group: 'Tools' },
  { keys: 'R', description: 'Redaction tool', group: 'Tools' },
  { keys: 'N', description: 'Sticky note', group: 'Tools' },

  { keys: 'Mod+]', description: 'Rotate page clockwise', group: 'Pages' },
  { keys: 'Mod+[', description: 'Rotate page anti-clockwise', group: 'Pages' },

  { keys: 'PageDown', description: 'Next page', group: 'Navigation' },
  { keys: 'PageUp', description: 'Previous page', group: 'Navigation' },
  { keys: 'Home', description: 'First page', group: 'Navigation' },
  { keys: 'End', description: 'Last page', group: 'Navigation' },
  { keys: 'Enter', description: 'Next search match', group: 'Navigation' },
] as const;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export interface ShortcutHandlers {
  readonly onOpen: () => void;
  readonly onExport: () => void;
}

export function useShortcuts({ onOpen, onExport }: ShortcutHandlers): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const ui = useUiStore.getState();
      const doc = useDocumentStore.getState();
      const mod = hasPrimaryModifier(event);
      const typing = isTypingTarget(event.target);

      // Escape is the one key that always applies: it is how a user gets out of
      // a mode, and being trapped is worse than any shortcut conflict.
      if (event.key === 'Escape') {
        if (ui.commandPaletteOpen) {
          ui.setCommandPaletteOpen(false);
          return;
        }
        if (typing) return;
        if (ui.selection.editingObjectId) {
          ui.setEditingObject(null);
        } else if (ui.tool !== 'select') {
          ui.setTool('select');
        } else {
          ui.clearSelection();
        }
        return;
      }

      // A dialog owns the keyboard while it is open.
      if (ui.dialog !== null) return;

      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        ui.setCommandPaletteOpen(!ui.commandPaletteOpen);
        return;
      }

      if (typing) {
        // Enter and Shift+Enter step through search results while the search
        // field still has focus, which is what makes find-as-you-type usable.
        if (event.key === 'Enter' && (event.target as HTMLElement).dataset?.searchInput === 'true') {
          event.preventDefault();
          if (event.shiftKey) ui.previousMatch();
          else ui.nextMatch();
        }
        return;
      }

      const key = event.key.toLowerCase();

      if (mod) {
        switch (key) {
          case 'o':
            event.preventDefault();
            onOpen();
            return;
          case 's':
            event.preventDefault();
            onExport();
            return;
          case 'f':
            event.preventDefault();
            ui.setSidebar('search');
            // Let the panel mount before the field can receive focus. A
            // macrotask, not requestAnimationFrame: rAF is not delivered to a
            // tab that is not producing frames, and no paint is needed here.
            setTimeout(() => {
              document.querySelector<HTMLInputElement>('[data-search-input="true"]')?.focus();
            }, 0);
            return;
          case 'z':
            event.preventDefault();
            if (event.shiftKey) doc.redo();
            else doc.undo();
            return;
          case 'y':
            event.preventDefault();
            doc.redo();
            return;
          case 'a':
            event.preventDefault();
            // Context decides: the page organiser selects pages, the canvas
            // selects objects on the current page.
            if (ui.view.sidebar === 'thumbnails') {
              ui.selectPages(doc.pages.map((p) => p.id), 'replace');
            } else {
              const page = doc.pages[ui.view.currentPageIndex];
              if (page) {
                ui.selectObjects(
                  doc.objects.filter((o) => o.pageId === page.id && !o.locked).map((o) => o.id),
                  'replace',
                );
              }
            }
            return;
          case 'd':
            event.preventDefault();
            if (ui.selection.objectIds.length > 0) doc.duplicateObjects(ui.selection.objectIds);
            else if (ui.selection.pageIds.length > 0) doc.duplicatePages(ui.selection.pageIds);
            return;
          case 'b':
            event.preventDefault();
            ui.toggleSidebar();
            return;
          case '=':
          case '+':
            event.preventDefault();
            ui.setZoom(Math.min(MAX_ZOOM, ui.view.zoom * 1.2));
            return;
          case '-':
            event.preventDefault();
            ui.setZoom(Math.max(MIN_ZOOM, ui.view.zoom / 1.2));
            return;
          case '0':
            event.preventDefault();
            ui.setZoomMode('fit-width');
            return;
          case '1':
            event.preventDefault();
            ui.setZoomMode('actual', 1);
            return;
          case ']':
            event.preventDefault();
            rotateCurrent(90);
            return;
          case '[':
            event.preventDefault();
            rotateCurrent(-90);
            return;
          default:
            break;
        }

        if (event.shiftKey && key === 'd') {
          event.preventDefault();
          ui.setTheme(ui.theme === 'dark' ? 'light' : 'dark');
        }
        return;
      }

      // --- unmodified keys ---------------------------------------------
      switch (event.key) {
        case 'Delete':
        case 'Backspace':
          if (ui.selection.objectIds.length > 0) {
            event.preventDefault();
            doc.deleteObjects(ui.selection.objectIds);
            ui.clearObjectSelection();
          } else if (ui.selection.pageIds.length > 0) {
            event.preventDefault();
            doc.deletePages(ui.selection.pageIds);
            ui.selectPages([], 'replace');
          }
          return;

        case 'PageDown':
          event.preventDefault();
          ui.setCurrentPage(Math.min(doc.pages.length - 1, ui.view.currentPageIndex + 1));
          return;
        case 'PageUp':
          event.preventDefault();
          ui.setCurrentPage(Math.max(0, ui.view.currentPageIndex - 1));
          return;
        case 'Home':
          event.preventDefault();
          ui.setCurrentPage(0);
          return;
        case 'End':
          event.preventDefault();
          ui.setCurrentPage(Math.max(0, doc.pages.length - 1));
          return;
        case 'F11':
          event.preventDefault();
          void toggleFullscreen();
          return;
        default:
          break;
      }

      // Arrow keys nudge the selected objects. Shift makes the step coarse,
      // which is the convention in every design tool.
      if (event.key.startsWith('Arrow') && ui.selection.objectIds.length > 0) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
        const selected = new Set(ui.selection.objectIds);
        doc.updateObjects(
          doc.objects
            .filter((o) => selected.has(o.id))
            .map((o) => ({
              id: o.id,
              patch: { rect: { ...o.rect, x: o.rect.x + dx, y: o.rect.y + dy } },
            })),
          'Nudge object',
        );
        return;
      }

      // Single-letter tool switches, last so they never shadow a modifier combo.
      const toolKeys: Record<string, Parameters<typeof ui.setTool>[0]> = {
        v: 'select',
        t: 'text',
        p: 'draw',
        h: 'highlight',
        s: 'shape',
        r: 'redact',
        n: 'note',
        m: 'markup',
      };
      const tool = toolKeys[key];
      if (tool && !event.altKey) {
        event.preventDefault();
        ui.setTool(tool);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpen, onExport]);
}

function rotateCurrent(delta: number): void {
  const ui = useUiStore.getState();
  const doc = useDocumentStore.getState();
  const ids =
    ui.selection.pageIds.length > 0
      ? ui.selection.pageIds
      : [doc.pages[ui.view.currentPageIndex]?.id].filter(
          (id): id is NonNullable<typeof id> => id !== undefined,
        );
  if (ids.length > 0) doc.rotatePages(ids, delta);
}

async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      useUiStore.getState().setFullscreen(false);
    } else {
      await document.documentElement.requestFullscreen();
      useUiStore.getState().setFullscreen(true);
    }
  } catch {
    // Fullscreen is refused without a user gesture in some browsers, and inside
    // an iframe. Silently leaving the state alone is the right response.
  }
}
