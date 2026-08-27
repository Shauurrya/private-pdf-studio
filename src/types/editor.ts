import type { ObjectId, PageId } from './document';
import type { FontFamily, MarkupKind, RedactionMode, ShapeKind, TextAlign } from './objects';

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

export type ToolId =
  | 'select'
  | 'pan'
  | 'text'
  | 'image'
  | 'signature'
  | 'draw'
  | 'highlight'
  | 'markup'
  | 'shape'
  | 'note'
  | 'redact';

/**
 * Per-tool settings that persist between uses, so picking the pen again gives
 * you the colour and thickness you had last time. Stored in localStorage.
 */
export interface ToolSettings {
  readonly text: {
    fontFamily: FontFamily;
    fontSize: number;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    align: TextAlign;
    color: string;
    lineHeight: number;
    backgroundColor: string | null;
  };
  readonly draw: {
    color: string;
    strokeWidth: number;
    highlighter: boolean;
  };
  readonly shape: {
    shape: ShapeKind;
    strokeColor: string;
    strokeWidth: number;
    fillColor: string | null;
    dash: readonly number[];
    cornerRadius: number;
  };
  readonly markup: {
    markup: MarkupKind;
    color: string;
  };
  readonly note: {
    color: string;
  };
  readonly redact: {
    mode: RedactionMode;
    fillColor: string;
    label: string;
  };
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export type ZoomMode = 'custom' | 'fit-width' | 'fit-page' | 'actual';

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;

export type SidebarPanel = 'thumbnails' | 'search' | 'objects' | 'forms' | 'inspector' | null;

export type ThemePreference = 'light' | 'dark' | 'system';

export interface ViewState {
  readonly zoom: number;
  readonly zoomMode: ZoomMode;
  /** 0-based index of the page currently considered "current". */
  readonly currentPageIndex: number;
  readonly sidebar: SidebarPanel;
  readonly sidebarOpen: boolean;
  readonly showGrid: boolean;
  readonly snapEnabled: boolean;
  readonly showAlignmentGuides: boolean;
  readonly isFullscreen: boolean;
  /** Continuous vertical scroll vs. single-page paging (better on phones). */
  readonly pageLayout: 'continuous' | 'single';
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

/**
 * Selection is deliberately kept outside the document state: selecting things is
 * not an undoable edit, and mixing the two is what makes undo feel wrong in most
 * editors ("undo" jumping the selection around).
 */
export interface SelectionState {
  readonly objectIds: readonly ObjectId[];
  readonly pageIds: readonly PageId[];
  /** The object being text-edited in place, if any. */
  readonly editingObjectId: ObjectId | null;
  /** Anchor for shift-click range selection in the page organiser. */
  readonly pageAnchorId: PageId | null;
}

export type ResizeHandle =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'rotate'
  | 'line-from'
  | 'line-to';

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export interface ExportOptions {
  readonly fileName: string;
  /** Bake annotations into the page content stream (they stop being editable). */
  readonly flattenAnnotations: boolean;
  /** Bake AcroForm field values into page content and drop the form. */
  readonly flattenForms: boolean;
  readonly removeMetadata: boolean;
  readonly applyRedactions: boolean;
  readonly applyWatermark: boolean;
  /**
   * DPI used when a page has to be rasterised (permanent redaction). Higher is
   * sharper but produces much larger files: 150 is the readable default, 300 is
   * print quality, 96 keeps size down for screen-only documents.
   */
  readonly rasterDpi: 96 | 150 | 200 | 300;
  /** JPEG quality for rasterised pages. PNG is used when this is null. */
  readonly rasterQuality: number | null;
  /** Only export these 0-based working page indices. Empty = all pages. */
  readonly pageIndices: readonly number[];
  readonly metadataOverride: {
    title?: string;
    author?: string;
    subject?: string;
    keywords?: string;
    creator?: string;
    producer?: string;
  } | null;
}

export function defaultExportOptions(fileName: string): ExportOptions {
  return {
    fileName,
    flattenAnnotations: true,
    flattenForms: false,
    removeMetadata: false,
    applyRedactions: true,
    applyWatermark: true,
    rasterDpi: 150,
    rasterQuality: 0.92,
    pageIndices: [],
    metadataOverride: null,
  };
}

export type ExportStage =
  | 'validating'
  | 'loading-sources'
  | 'assembling-pages'
  | 'rasterizing'
  | 'drawing-objects'
  | 'applying-forms'
  | 'applying-watermark'
  | 'applying-metadata'
  | 'serializing'
  | 'done';

export interface ExportProgress {
  readonly stage: ExportStage;
  /** 0..1 */
  readonly progress: number;
  readonly message: string;
  /** Populated during per-page stages. */
  readonly currentPage?: number;
  readonly totalPages?: number;
}

// ---------------------------------------------------------------------------
// Async task envelope (used by every long-running operation)
// ---------------------------------------------------------------------------

export type TaskStatus = 'idle' | 'running' | 'success' | 'error' | 'cancelled';

export interface TaskState<T = void> {
  readonly status: TaskStatus;
  readonly progress: number;
  readonly message: string;
  readonly result: T | null;
  readonly error: string | null;
}

export function idleTask<T = void>(): TaskState<T> {
  return { status: 'idle', progress: 0, message: '', result: null, error: null };
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface Toast {
  readonly id: string;
  readonly variant: ToastVariant;
  readonly title: string;
  readonly description?: string;
  /** ms; 0 means the toast stays until dismissed. */
  readonly duration: number;
  readonly action?: { label: string; onAction: () => void };
}

// ---------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------

export type DialogId =
  | 'merge'
  | 'split'
  | 'export'
  | 'metadata'
  | 'watermark'
  | 'insert-page'
  | 'signature'
  | 'shortcuts'
  | 'privacy'
  | 'recover'
  | 'batch'
  | 'about'
  | 'password'
  | null;
