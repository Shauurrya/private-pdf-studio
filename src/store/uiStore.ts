import { create } from 'zustand';
import type { ObjectId, PageId, SearchMatch } from '@/types/document';
import type {
  DialogId,
  ExportProgress,
  SelectionState,
  SidebarPanel,
  ThemePreference,
  Toast,
  ToastVariant,
  ToolId,
  ToolSettings,
  ViewState,
  ZoomMode,
} from '@/types/editor';
import { MAX_ZOOM, MIN_ZOOM } from '@/types/editor';
import { clamp } from '@/types/geometry';
import { newToastId } from '@/lib/utils/id';
import { readSetting, writeSetting } from '@/lib/storage/settings';

/**
 * UI state.
 *
 * Kept strictly apart from the document store, because none of this is an edit:
 * undoing "delete page" should not also rewind the zoom level, close a panel, or
 * move the selection somewhere the user did not put it. Mixing the two is the
 * single most common reason undo feels wrong in editors.
 *
 * A few slices are persisted to localStorage (theme, tool settings, sidebar).
 * They are read lazily on first use rather than at module scope so this file
 * stays safe to import during a server render.
 */

export interface UiState {
  view: ViewState;
  tool: ToolId;
  toolSettings: ToolSettings;
  selection: SelectionState;
  theme: ThemePreference;

  dialog: DialogId;
  /** Payload for the dialog that is open, when it needs one. */
  dialogPayload: unknown;

  toasts: readonly Toast[];

  // search
  searchQuery: string;
  searchMatches: readonly SearchMatch[];
  searchIndex: number;
  isSearching: boolean;
  searchScanned: boolean;

  // long-running work
  exportProgress: ExportProgress | null;
  busyMessage: string | null;

  commandPaletteOpen: boolean;
  /** Set while a pointer gesture owns the canvas, to suppress hover work. */
  isInteracting: boolean;
}

export interface UiActions {
  setTool(tool: ToolId): void;
  updateToolSettings<K extends keyof ToolSettings>(key: K, patch: Partial<ToolSettings[K]>): void;

  setZoom(zoom: number): void;
  zoomBy(factor: number): void;
  setZoomMode(mode: ZoomMode, zoom?: number): void;
  setCurrentPage(index: number): void;
  setSidebar(panel: SidebarPanel): void;
  toggleSidebar(): void;
  setPageLayout(layout: ViewState['pageLayout']): void;
  toggleGrid(): void;
  toggleSnap(): void;
  setFullscreen(value: boolean): void;

  selectObjects(ids: readonly ObjectId[], mode?: 'replace' | 'add' | 'toggle'): void;
  clearObjectSelection(): void;
  setEditingObject(id: ObjectId | null): void;
  selectPages(ids: readonly PageId[], mode?: 'replace' | 'add' | 'toggle' | 'range'): void;
  setPageAnchor(id: PageId | null): void;
  clearSelection(): void;

  setTheme(theme: ThemePreference): void;

  openDialog(dialog: DialogId, payload?: unknown): void;
  closeDialog(): void;
  setCommandPaletteOpen(open: boolean): void;

  toast(input: Omit<Toast, 'id' | 'duration'> & { duration?: number }): string;
  notify(variant: ToastVariant, title: string, description?: string): string;
  dismissToast(id: string): void;
  clearToasts(): void;

  setSearchQuery(query: string): void;
  setSearchResults(matches: readonly SearchMatch[]): void;
  setSearching(value: boolean): void;
  nextMatch(): void;
  previousMatch(): void;
  setMatchIndex(index: number): void;
  clearSearch(): void;

  setExportProgress(progress: ExportProgress | null): void;
  setBusy(message: string | null): void;
  setInteracting(value: boolean): void;

  hydrateFromStorage(): void;
}

export type UiStore = UiState & UiActions;

export const DEFAULT_TOOL_SETTINGS: ToolSettings = {
  text: {
    fontFamily: 'helvetica',
    fontSize: 14,
    bold: false,
    italic: false,
    underline: false,
    align: 'left',
    color: '#111827',
    lineHeight: 1.25,
    backgroundColor: null,
  },
  draw: { color: '#dc2626', strokeWidth: 2, highlighter: false },
  shape: {
    shape: 'rectangle',
    strokeColor: '#2563eb',
    strokeWidth: 2,
    fillColor: null,
    dash: [],
    cornerRadius: 0,
  },
  markup: { markup: 'highlight', color: '#fde047' },
  note: { color: '#fde68a' },
  redact: { mode: 'remove', fillColor: '#000000', label: '' },
};

const DEFAULT_VIEW: ViewState = {
  zoom: 1,
  zoomMode: 'fit-width',
  currentPageIndex: 0,
  sidebar: 'thumbnails',
  sidebarOpen: true,
  showGrid: false,
  snapEnabled: true,
  showAlignmentGuides: true,
  isFullscreen: false,
  pageLayout: 'continuous',
};

const EMPTY_SELECTION: SelectionState = {
  objectIds: [],
  pageIds: [],
  editingObjectId: null,
  pageAnchorId: null,
};

export const useUiStore = create<UiStore>()((set, get) => ({
  view: DEFAULT_VIEW,
  tool: 'select',
  toolSettings: DEFAULT_TOOL_SETTINGS,
  selection: EMPTY_SELECTION,
  theme: 'system',
  dialog: null,
  dialogPayload: null,
  toasts: [],
  searchQuery: '',
  searchMatches: [],
  searchIndex: -1,
  isSearching: false,
  searchScanned: false,
  exportProgress: null,
  busyMessage: null,
  commandPaletteOpen: false,
  isInteracting: false,

  setTool(tool) {
    set((state) => ({
      tool,
      // Switching tool ends any in-place text edit, and drops the object
      // selection unless we are staying in a selection-capable tool.
      selection:
        tool === 'select'
          ? { ...state.selection, editingObjectId: null }
          : { ...EMPTY_SELECTION, pageIds: state.selection.pageIds },
    }));
  },

  updateToolSettings(key, patch) {
    set((state) => {
      const toolSettings = {
        ...state.toolSettings,
        [key]: { ...state.toolSettings[key], ...patch },
      } as ToolSettings;
      writeSetting('toolSettings', toolSettings);
      return { toolSettings };
    });
  },

  setZoom(zoom) {
    set((state) => ({
      view: { ...state.view, zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM), zoomMode: 'custom' },
    }));
  },

  zoomBy(factor) {
    set((state) => ({
      view: {
        ...state.view,
        zoom: clamp(state.view.zoom * factor, MIN_ZOOM, MAX_ZOOM),
        zoomMode: 'custom',
      },
    }));
  },

  setZoomMode(mode, zoom) {
    set((state) => {
      writeSetting('zoomMode', mode);
      return {
        view: {
          ...state.view,
          zoomMode: mode,
          zoom: zoom !== undefined ? clamp(zoom, MIN_ZOOM, MAX_ZOOM) : state.view.zoom,
        },
      };
    });
  },

  setCurrentPage(index) {
    set((state) =>
      state.view.currentPageIndex === index
        ? {}
        : { view: { ...state.view, currentPageIndex: Math.max(0, index) } },
    );
  },

  setSidebar(panel) {
    set((state) => ({
      view: { ...state.view, sidebar: panel, sidebarOpen: panel !== null },
    }));
  },

  toggleSidebar() {
    set((state) => {
      const sidebarOpen = !state.view.sidebarOpen;
      writeSetting('sidebarOpen', sidebarOpen);
      return {
        view: {
          ...state.view,
          sidebarOpen,
          sidebar: sidebarOpen ? (state.view.sidebar ?? 'thumbnails') : state.view.sidebar,
        },
      };
    });
  },

  setPageLayout(pageLayout) {
    set((state) => ({ view: { ...state.view, pageLayout } }));
  },

  toggleGrid() {
    set((state) => ({ view: { ...state.view, showGrid: !state.view.showGrid } }));
  },

  toggleSnap() {
    set((state) => ({ view: { ...state.view, snapEnabled: !state.view.snapEnabled } }));
  },

  setFullscreen(value) {
    set((state) => ({ view: { ...state.view, isFullscreen: value } }));
  },

  selectObjects(ids, mode = 'replace') {
    set((state) => {
      const current = state.selection.objectIds;
      let objectIds: ObjectId[];
      if (mode === 'add') {
        objectIds = [...new Set([...current, ...ids])];
      } else if (mode === 'toggle') {
        const set_ = new Set(current);
        for (const id of ids) {
          if (set_.has(id)) set_.delete(id);
          else set_.add(id);
        }
        objectIds = [...set_];
      } else {
        objectIds = [...ids];
      }
      return {
        selection: {
          ...state.selection,
          objectIds,
          // Selecting something else always ends an in-place text edit.
          editingObjectId:
            objectIds.length === 1 && objectIds[0] === state.selection.editingObjectId
              ? state.selection.editingObjectId
              : null,
        },
      };
    });
  },

  clearObjectSelection() {
    set((state) => ({ selection: { ...state.selection, objectIds: [], editingObjectId: null } }));
  },

  setEditingObject(id) {
    set((state) => ({
      selection: {
        ...state.selection,
        editingObjectId: id,
        objectIds: id ? [id] : state.selection.objectIds,
      },
    }));
  },

  selectPages(ids, mode = 'replace') {
    set((state) => {
      const current = state.selection.pageIds;
      let pageIds: PageId[];
      if (mode === 'add') {
        pageIds = [...new Set([...current, ...ids])];
      } else if (mode === 'toggle') {
        const set_ = new Set(current);
        for (const id of ids) {
          if (set_.has(id)) set_.delete(id);
          else set_.add(id);
        }
        pageIds = [...set_];
      } else if (mode === 'range') {
        pageIds = [...new Set([...current, ...ids])];
      } else {
        pageIds = [...ids];
      }
      const anchor = mode === 'replace' ? (ids[0] ?? null) : state.selection.pageAnchorId;
      return { selection: { ...state.selection, pageIds, pageAnchorId: anchor } };
    });
  },

  setPageAnchor(id) {
    set((state) => ({ selection: { ...state.selection, pageAnchorId: id } }));
  },

  clearSelection() {
    set({ selection: EMPTY_SELECTION });
  },

  setTheme(theme) {
    writeSetting('theme', theme);
    set({ theme });
  },

  openDialog(dialog, payload) {
    set({ dialog, dialogPayload: payload ?? null, commandPaletteOpen: false });
  },

  closeDialog() {
    set({ dialog: null, dialogPayload: null });
  },

  setCommandPaletteOpen(open) {
    set({ commandPaletteOpen: open });
  },

  toast(input) {
    const id = newToastId();
    const toast: Toast = {
      id,
      variant: input.variant,
      title: input.title,
      duration: input.duration ?? (input.variant === 'error' ? 0 : 5000),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.action !== undefined ? { action: input.action } : {}),
    };
    // Cap the stack so a loop of failures cannot bury the interface.
    set((state) => ({ toasts: [...state.toasts, toast].slice(-4) }));
    return id;
  },

  notify(variant, title, description) {
    return get().toast(description === undefined ? { variant, title } : { variant, title, description });
  },

  dismissToast(id) {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },

  clearToasts() {
    set({ toasts: [] });
  },

  setSearchQuery(searchQuery) {
    set({ searchQuery });
    if (searchQuery.trim().length === 0) {
      set({ searchMatches: [], searchIndex: -1, searchScanned: false });
    }
  },

  setSearchResults(matches) {
    set({
      searchMatches: matches,
      searchIndex: matches.length > 0 ? 0 : -1,
      isSearching: false,
      searchScanned: true,
    });
  },

  setSearching(isSearching) {
    set({ isSearching });
  },

  nextMatch() {
    set((state) => {
      if (state.searchMatches.length === 0) return {};
      return { searchIndex: (state.searchIndex + 1) % state.searchMatches.length };
    });
  },

  previousMatch() {
    set((state) => {
      if (state.searchMatches.length === 0) return {};
      const n = state.searchMatches.length;
      return { searchIndex: (state.searchIndex - 1 + n) % n };
    });
  },

  setMatchIndex(index) {
    set((state) => ({
      searchIndex: state.searchMatches.length === 0 ? -1 : clamp(index, 0, state.searchMatches.length - 1),
    }));
  },

  clearSearch() {
    set({ searchQuery: '', searchMatches: [], searchIndex: -1, isSearching: false, searchScanned: false });
  },

  setExportProgress(exportProgress) {
    set({ exportProgress });
  },

  setBusy(busyMessage) {
    set({ busyMessage });
  },

  setInteracting(isInteracting) {
    set({ isInteracting });
  },

  hydrateFromStorage() {
    const theme = readSetting('theme', 'system');
    const toolSettings = readSetting('toolSettings', DEFAULT_TOOL_SETTINGS);
    const sidebarOpen = readSetting('sidebarOpen', true);
    const zoomMode = readSetting('zoomMode', 'fit-width');
    set((state) => ({
      theme,
      // Merge rather than replace: a settings blob written by an older build
      // may be missing a tool that has since been added.
      toolSettings: {
        ...DEFAULT_TOOL_SETTINGS,
        ...toolSettings,
        text: { ...DEFAULT_TOOL_SETTINGS.text, ...toolSettings.text },
        draw: { ...DEFAULT_TOOL_SETTINGS.draw, ...toolSettings.draw },
        shape: { ...DEFAULT_TOOL_SETTINGS.shape, ...toolSettings.shape },
        markup: { ...DEFAULT_TOOL_SETTINGS.markup, ...toolSettings.markup },
        note: { ...DEFAULT_TOOL_SETTINGS.note, ...toolSettings.note },
        redact: { ...DEFAULT_TOOL_SETTINGS.redact, ...toolSettings.redact },
      },
      view: { ...state.view, sidebarOpen, zoomMode },
    }));
  },
}));

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

export const selectZoom = (s: UiStore): number => s.view.zoom;
export const selectTool = (s: UiStore): ToolId => s.tool;
export const selectSelectedObjectIds = (s: UiStore): readonly ObjectId[] => s.selection.objectIds;
export const selectSelectedPageIds = (s: UiStore): readonly PageId[] => s.selection.pageIds;
export const selectCurrentMatch = (s: UiStore): SearchMatch | null =>
  s.searchIndex >= 0 ? (s.searchMatches[s.searchIndex] ?? null) : null;

/** True when a modal surface owns the keyboard. */
export const selectModalOpen = (s: UiStore): boolean => s.dialog !== null || s.commandPaletteOpen;
