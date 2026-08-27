import type { FormValues, PdfMetadata, WorkingPage } from '@/types/document';
import type { EditorObject, WatermarkSettings } from '@/types/objects';

/**
 * Undo/redo.
 *
 * The history stores whole snapshots of the *document slice*, which sounds
 * expensive and is not, because of what that slice contains:
 *
 *   - `pages` and `objects` are arrays of frozen plain objects. A snapshot
 *     copies the array, not its elements, so moving one object between two
 *     history states shares every other object by reference. A 200-object
 *     document costs 200 pointers per step, not 200 objects.
 *   - binary data is never in the slice. Images and signatures live in
 *     IndexedDB and are referenced by `AssetId`, so a 4 MB photo is one string
 *     in every snapshot that contains it.
 *   - the source PDFs are never in the slice either; they stay in the pdf.js
 *     worker.
 *
 * That is what the brief means by "do not store PDF binaries per history step":
 * the expensive things are referenced, and only the cheap structural state is
 * versioned. An operation-log design would be smaller still, but it pays for it
 * with inverse operations for every command, which is a large surface for bugs
 * that only show up several undos deep.
 */

export interface DocumentSnapshot {
  readonly pages: readonly WorkingPage[];
  readonly objects: readonly EditorObject[];
  readonly metadata: PdfMetadata | null;
  readonly watermark: WatermarkSettings | null;
  readonly formValues: FormValues | null;
}

export interface HistoryEntry {
  readonly snapshot: DocumentSnapshot;
  /** Shown in the undo tooltip, e.g. "Undo move text". */
  readonly label: string;
  readonly at: number;
}

export interface HistoryState {
  readonly past: readonly HistoryEntry[];
  readonly future: readonly HistoryEntry[];
  /** Label of the edit that produced the *current* state. */
  readonly presentLabel: string;
}

/**
 * Depth cap. Fifty steps is generous for a document editor and bounds worst-case
 * memory at (50 x array length) pointers, which is negligible next to a single
 * rendered page canvas.
 */
export const HISTORY_LIMIT = 50;

export function emptyHistory(): HistoryState {
  return { past: [], future: [], presentLabel: 'Open document' };
}

/**
 * Records the state *before* an edit.
 *
 * Called with the outgoing snapshot, so `past` always holds states the user can
 * return to. Any redo stack is discarded, which is the behaviour every editor
 * has: making a new edit after undoing abandons the branch you undid.
 */
export function pushHistory(
  history: HistoryState,
  previous: DocumentSnapshot,
  label: string,
): HistoryState {
  const entry: HistoryEntry = { snapshot: previous, label: history.presentLabel, at: Date.now() };
  const past = [...history.past, entry];
  return {
    past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past,
    future: [],
    presentLabel: label,
  };
}

export interface UndoResult {
  readonly history: HistoryState;
  readonly snapshot: DocumentSnapshot;
}

export function undo(
  history: HistoryState,
  current: DocumentSnapshot,
): UndoResult | null {
  const entry = history.past[history.past.length - 1];
  if (!entry) return null;
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [{ snapshot: current, label: history.presentLabel, at: Date.now() }, ...history.future],
      presentLabel: entry.label,
    },
    snapshot: entry.snapshot,
  };
}

export function redo(
  history: HistoryState,
  current: DocumentSnapshot,
): UndoResult | null {
  const entry = history.future[0];
  if (!entry) return null;
  return {
    history: {
      past: [...history.past, { snapshot: current, label: history.presentLabel, at: Date.now() }],
      future: history.future.slice(1),
      presentLabel: entry.label,
    },
    snapshot: entry.snapshot,
  };
}

export function canUndo(history: HistoryState): boolean {
  return history.past.length > 0;
}

export function canRedo(history: HistoryState): boolean {
  return history.future.length > 0;
}

/** Label for the undo control, e.g. "Undo rotate page". */
export function undoLabel(history: HistoryState): string | null {
  return history.past.length > 0 ? history.presentLabel : null;
}

export function redoLabel(history: HistoryState): string | null {
  return history.future[0]?.label ?? null;
}

/**
 * Merges a rapid sequence of same-kind edits into one history step.
 *
 * Dragging an object fires an update per animation frame; without coalescing,
 * one drag would need fifty undos to reverse. Two edits merge when they carry
 * the same label and landed within the window, which is exactly the shape of a
 * continuous gesture.
 */
export const COALESCE_WINDOW_MS = 600;

export function shouldCoalesce(history: HistoryState, label: string, now: number): boolean {
  const last = history.past[history.past.length - 1];
  if (!last) return false;
  return history.presentLabel === label && now - last.at < COALESCE_WINDOW_MS;
}
