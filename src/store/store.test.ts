import { beforeEach, describe, expect, it } from 'vitest';
import type { PdfSource, SourceId } from '@/types/document';
import type { EditorObject } from '@/types/objects';
import {
  COALESCE_WINDOW_MS,
  HISTORY_LIMIT,
  canRedo,
  canUndo,
  emptyHistory,
  pushHistory,
  redo,
  redoLabel,
  shouldCoalesce,
  undo,
  undoLabel,
  type DocumentSnapshot,
} from './history';
import { useDocumentStore } from './documentStore';
import { DEFAULT_TOOL_SETTINGS, useUiStore } from './uiStore';

/**
 * Store and history behaviour.
 *
 * The document store is exercised through its public actions rather than by
 * poking at state, so these double as a specification of what each editing
 * operation is supposed to do.
 */

function snapshot(label: string): DocumentSnapshot {
  return {
    pages: [{ id: label } as never],
    objects: [],
    metadata: null,
    watermark: null,
    formValues: null,
  };
}

describe('history', () => {
  it('starts empty', () => {
    const history = emptyHistory();
    expect(canUndo(history)).toBe(false);
    expect(canRedo(history)).toBe(false);
    expect(undoLabel(history)).toBeNull();
  });

  it('records the outgoing state and the new label', () => {
    let history = emptyHistory();
    history = pushHistory(history, snapshot('a'), 'Add text');
    expect(canUndo(history)).toBe(true);
    expect(history.presentLabel).toBe('Add text');
  });

  it('restores the previous snapshot on undo, and the newer one on redo', () => {
    let history = emptyHistory();
    history = pushHistory(history, snapshot('a'), 'Add text');

    const undone = undo(history, snapshot('b'));
    expect(undone).not.toBeNull();
    expect(undone?.snapshot.pages[0]).toEqual({ id: 'a' });
    expect(canRedo(undone!.history)).toBe(true);

    const redone = redo(undone!.history, undone!.snapshot);
    expect(redone?.snapshot.pages[0]).toEqual({ id: 'b' });
  });

  it('returns null when there is nothing to undo or redo', () => {
    const history = emptyHistory();
    expect(undo(history, snapshot('a'))).toBeNull();
    expect(redo(history, snapshot('a'))).toBeNull();
  });

  it('discards the redo branch once a new edit lands', () => {
    let history = emptyHistory();
    history = pushHistory(history, snapshot('a'), 'First');
    const undone = undo(history, snapshot('b'));
    expect(canRedo(undone!.history)).toBe(true);

    const afterNewEdit = pushHistory(undone!.history, snapshot('c'), 'Second');
    expect(canRedo(afterNewEdit)).toBe(false);
  });

  it('caps the depth, dropping the oldest entries', () => {
    let history = emptyHistory();
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) {
      history = pushHistory(history, snapshot(`s${i}`), `Edit ${i}`);
    }
    expect(history.past).toHaveLength(HISTORY_LIMIT);
    // The surviving oldest entry is the one pushed 50 steps ago, not the first.
    expect(history.past[0]?.label).toBe(`Edit ${20 - 1}`);
  });

  it('names the operations for the undo and redo controls', () => {
    let history = emptyHistory();
    history = pushHistory(history, snapshot('a'), 'Rotate page');
    expect(undoLabel(history)).toBe('Rotate page');
    const undone = undo(history, snapshot('b'));
    expect(redoLabel(undone!.history)).toBe('Rotate page');
  });

  it('coalesces a burst of identical edits but not different ones', () => {
    let history = emptyHistory();
    history = pushHistory(history, snapshot('a'), 'Move object');
    const now = history.past[0]!.at;

    expect(shouldCoalesce(history, 'Move object', now + 50)).toBe(true);
    expect(shouldCoalesce(history, 'Move object', now + COALESCE_WINDOW_MS + 100)).toBe(false);
    expect(shouldCoalesce(history, 'Resize object', now + 50)).toBe(false);
  });
});

// ---------------------------------------------------------------------------

function makeSource(pageCount: number, id = 'src-1'): PdfSource {
  return {
    id: id as SourceId,
    name: 'doc.pdf',
    byteLength: 1000,
    pageCount,
    pageSizes: Array.from({ length: pageCount }, () => ({ width: 595, height: 842 })),
    intrinsicRotations: Array.from({ length: pageCount }, () => 0 as const),
    fingerprint: 'abc',
    pdfVersion: '1.7',
    loadedAt: 0,
    wasEncrypted: false,
  };
}

function openWith(pageCount: number) {
  useDocumentStore.getState().openDocument({
    source: makeSource(pageCount),
    sessionId: 'session-1',
    metadata: null,
  });
}

describe('document store', () => {
  beforeEach(() => {
    useDocumentStore.getState().reset();
  });

  it('seeds one working page per source page', () => {
    openWith(5);
    const { pages } = useDocumentStore.getState();
    expect(pages).toHaveLength(5);
    expect(pages.map((p) => p.sourceIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(pages.every((p) => p.rotation === 0)).toBe(true);
  });

  it('reorders pages', () => {
    openWith(3);
    const before = useDocumentStore.getState().pages.map((p) => p.id);
    useDocumentStore.getState().reorderPages(0, 2);
    const after = useDocumentStore.getState().pages.map((p) => p.id);
    expect(after).toEqual([before[1], before[2], before[0]]);
  });

  it('keeps pages a caller forgot when reordering by id', () => {
    openWith(3);
    const ids = useDocumentStore.getState().pages.map((p) => p.id);
    // A stale list that omits one page must not delete it.
    useDocumentStore.getState().reorderPageIds([ids[2]!, ids[0]!]);
    const after = useDocumentStore.getState().pages.map((p) => p.id);
    expect(after).toHaveLength(3);
    expect(after.slice(0, 2)).toEqual([ids[2], ids[0]]);
  });

  it('deletes pages and their objects together', () => {
    openWith(3);
    const [first] = useDocumentStore.getState().pages;
    useDocumentStore.getState().addObject({
      id: 'o1',
      pageId: first!.id,
      kind: 'note',
      rect: { x: 0, y: 0, width: 10, height: 10 },
      rotation: 0,
      opacity: 1,
      locked: false,
      createdAt: 0,
      text: 'x',
      color: '#fff',
      author: '',
    } as EditorObject);

    expect(useDocumentStore.getState().objects).toHaveLength(1);
    useDocumentStore.getState().deletePages([first!.id]);
    expect(useDocumentStore.getState().pages).toHaveLength(2);
    expect(useDocumentStore.getState().objects).toHaveLength(0);
  });

  it('refuses to delete the last remaining page', () => {
    openWith(2);
    const ids = useDocumentStore.getState().pages.map((p) => p.id);
    useDocumentStore.getState().deletePages(ids);
    // An editor with zero pages has no valid state to show.
    expect(useDocumentStore.getState().pages).toHaveLength(2);
  });

  it('duplicates a page along with its annotations', () => {
    openWith(2);
    const [first] = useDocumentStore.getState().pages;
    useDocumentStore.getState().addObject({
      id: 'o1',
      pageId: first!.id,
      kind: 'note',
      rect: { x: 0, y: 0, width: 10, height: 10 },
      rotation: 0,
      opacity: 1,
      locked: false,
      createdAt: 0,
      text: 'keep me',
      color: '#fff',
      author: '',
    } as EditorObject);

    const created = useDocumentStore.getState().duplicatePages([first!.id]);
    expect(created).toHaveLength(1);
    expect(useDocumentStore.getState().pages).toHaveLength(3);
    // The copy carries its own object, with a distinct id.
    const objects = useDocumentStore.getState().objects;
    expect(objects).toHaveLength(2);
    expect(objects[0]!.id).not.toBe(objects[1]!.id);
    expect(objects[1]!.pageId).toBe(created[0]);
  });

  it('rotates by quarter turns and wraps', () => {
    openWith(1);
    const id = useDocumentStore.getState().pages[0]!.id;
    useDocumentStore.getState().rotatePages([id], 90);
    expect(useDocumentStore.getState().pages[0]!.rotation).toBe(90);
    useDocumentStore.getState().rotatePages([id], 270);
    expect(useDocumentStore.getState().pages[0]!.rotation).toBe(0);
    useDocumentStore.getState().rotatePages([id], -90);
    expect(useDocumentStore.getState().pages[0]!.rotation).toBe(270);
  });

  it('inserts a blank page at the requested index', () => {
    openWith(2);
    useDocumentStore.getState().insertBlankPage({
      index: 1,
      widthPt: 612,
      heightPt: 792,
      preset: 'letter',
    });
    const pages = useDocumentStore.getState().pages;
    expect(pages).toHaveLength(3);
    expect(pages[1]!.blank?.preset).toBe('letter');
    expect(pages[1]!.sourceId).toBeNull();
  });

  it('moves a block of pages, accounting for the ones that moved out from under the target', () => {
    openWith(5);
    const ids = useDocumentStore.getState().pages.map((p) => p.id);
    useDocumentStore.getState().movePagesTo([ids[0]!, ids[1]!], 4);
    const after = useDocumentStore.getState().pages.map((p) => p.id);
    expect(after).toEqual([ids[2], ids[3], ids[0], ids[1], ids[4]]);
  });

  it('undoes and redoes a page deletion', () => {
    openWith(3);
    const ids = useDocumentStore.getState().pages.map((p) => p.id);

    useDocumentStore.getState().deletePages([ids[1]!]);
    expect(useDocumentStore.getState().pages).toHaveLength(2);

    useDocumentStore.getState().undo();
    expect(useDocumentStore.getState().pages).toHaveLength(3);

    useDocumentStore.getState().redo();
    expect(useDocumentStore.getState().pages).toHaveLength(2);
  });

  it('reorders an object within the z-order', () => {
    openWith(1);
    const pageId = useDocumentStore.getState().pages[0]!.id;
    const base = {
      pageId,
      kind: 'note' as const,
      rect: { x: 0, y: 0, width: 10, height: 10 },
      rotation: 0,
      opacity: 1,
      locked: false,
      createdAt: 0,
      text: '',
      color: '#fff',
      author: '',
    };
    useDocumentStore.getState().addObject({ ...base, id: 'a' } as EditorObject);
    useDocumentStore.getState().addObject({ ...base, id: 'b' } as EditorObject);

    useDocumentStore.getState().reorderObject('a' as never, 'front');
    expect(useDocumentStore.getState().objects.map((o) => o.id)).toEqual(['b', 'a']);

    useDocumentStore.getState().reorderObject('a' as never, 'back');
    expect(useDocumentStore.getState().objects.map((o) => o.id)).toEqual(['a', 'b']);
  });

  it('marks the document dirty on edit and clean on demand', () => {
    openWith(2);
    expect(useDocumentStore.getState().isDirty).toBe(false);
    useDocumentStore.getState().rotatePages([useDocumentStore.getState().pages[0]!.id], 90);
    expect(useDocumentStore.getState().isDirty).toBe(true);
    useDocumentStore.getState().markClean();
    expect(useDocumentStore.getState().isDirty).toBe(false);
  });
});

describe('ui store', () => {
  beforeEach(() => {
    useUiStore.setState({
      tool: 'select',
      selection: { objectIds: [], pageIds: [], editingObjectId: null, pageAnchorId: null },
      toolSettings: DEFAULT_TOOL_SETTINGS,
      toasts: [],
    });
  });

  it('replaces, adds and toggles an object selection', () => {
    const ui = useUiStore.getState();
    ui.selectObjects(['a' as never, 'b' as never], 'replace');
    expect(useUiStore.getState().selection.objectIds).toEqual(['a', 'b']);

    ui.selectObjects(['c' as never], 'add');
    expect(useUiStore.getState().selection.objectIds).toEqual(['a', 'b', 'c']);

    ui.selectObjects(['b' as never], 'toggle');
    expect(useUiStore.getState().selection.objectIds).toEqual(['a', 'c']);
  });

  it('clears the object selection when switching to a drawing tool', () => {
    useUiStore.getState().selectObjects(['a' as never], 'replace');
    useUiStore.getState().setTool('redact');
    expect(useUiStore.getState().selection.objectIds).toEqual([]);
  });

  it('ends an in-place text edit when the selection changes', () => {
    useUiStore.getState().setEditingObject('a' as never);
    expect(useUiStore.getState().selection.editingObjectId).toBe('a');
    useUiStore.getState().selectObjects(['b' as never], 'replace');
    expect(useUiStore.getState().selection.editingObjectId).toBeNull();
  });

  it('clamps zoom to the supported range', () => {
    useUiStore.getState().setZoom(99);
    expect(useUiStore.getState().view.zoom).toBe(4);
    useUiStore.getState().setZoom(0.01);
    expect(useUiStore.getState().view.zoom).toBe(0.25);
  });

  it('caps the toast stack so a failure loop cannot bury the app', () => {
    for (let i = 0; i < 10; i++) {
      useUiStore.getState().notify('info', `Message ${i}`);
    }
    expect(useUiStore.getState().toasts).toHaveLength(4);
  });

  it('keeps errors visible until dismissed', () => {
    useUiStore.getState().notify('error', 'Broke');
    const toast = useUiStore.getState().toasts.at(-1);
    expect(toast?.duration).toBe(0);
  });

  it('cycles through search matches in both directions', () => {
    const ui = useUiStore.getState();
    ui.setSearchResults([
      { pageIndex: 0, charStart: 0 },
      { pageIndex: 1, charStart: 5 },
    ] as never);
    expect(useUiStore.getState().searchIndex).toBe(0);
    ui.nextMatch();
    expect(useUiStore.getState().searchIndex).toBe(1);
    ui.nextMatch();
    expect(useUiStore.getState().searchIndex).toBe(0);
    ui.previousMatch();
    expect(useUiStore.getState().searchIndex).toBe(1);
  });
});
