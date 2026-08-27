import { create } from 'zustand';
import type {
  FormField,
  FormValues,
  ObjectId,
  PageId,
  PageTextLayer,
  PdfMetadata,
  PdfSource,
  PagePresetId,
  SourceId,
  WorkingPage,
} from '@/types/document';
import type { EditorObject, WatermarkSettings } from '@/types/objects';
import type { Rotation } from '@/types/geometry';
import { addRotation } from '@/types/geometry';
import { newPageId, newObjectId } from '@/lib/utils/id';
import {
  type DocumentSnapshot,
  type HistoryState,
  canRedo,
  canUndo,
  emptyHistory,
  pushHistory,
  redo as applyRedo,
  shouldCoalesce,
  undo as applyUndo,
} from './history';

/**
 * The document store.
 *
 * Holds the *working document*: an ordering-and-transform layer over one or
 * more imported PDFs, plus everything the user has drawn on top. Deliberately
 * excluded, and why:
 *
 *   - live pdf.js handles          not serialisable; they live in lib/pdf/loader
 *   - image and signature bytes    referenced by AssetId; they live in IndexedDB
 *   - selection, zoom, open panels not undoable; they live in the UI store
 *
 * That split is what makes undo cheap (see store/history.ts) and what lets the
 * whole document round-trip through IndexedDB for crash recovery.
 *
 * Every mutation that a user would expect to be undoable routes through
 * `commit`, which snapshots the previous state first. Mutations that are not
 * user edits (loading a text layer, recording form field definitions) update
 * state directly and are invisible to undo.
 */

export interface DocumentState {
  // --- identity ---------------------------------------------------------
  sessionId: string | null;
  /** Name used for the export, derived from the first source. */
  documentName: string;
  sources: readonly PdfSource[];

  // --- undoable document slice -----------------------------------------
  pages: readonly WorkingPage[];
  objects: readonly EditorObject[];
  metadata: PdfMetadata | null;
  watermark: WatermarkSettings | null;
  formValues: FormValues | null;

  // --- derived / non-undoable ------------------------------------------
  formFields: readonly FormField[];
  textLayers: ReadonlyMap<PageId, PageTextLayer>;
  history: HistoryState;
  /** Bumped on every committed edit; autosave watches it. */
  revision: number;
  isDirty: boolean;
}

export interface DocumentActions {
  reset(): void;
  openDocument(input: { source: PdfSource; sessionId: string; metadata: PdfMetadata | null }): void;
  addSource(source: PdfSource, options?: { insertAt?: number }): void;
  removeSource(sourceId: SourceId): void;

  // pages
  reorderPages(from: number, to: number): void;
  reorderPageIds(orderedIds: readonly PageId[]): void;
  deletePages(ids: readonly PageId[]): void;
  duplicatePages(ids: readonly PageId[]): PageId[];
  rotatePages(ids: readonly PageId[], delta: number): void;
  setPageRotation(id: PageId, rotation: Rotation): void;
  insertBlankPage(input: {
    index: number;
    widthPt: number;
    heightPt: number;
    preset: PagePresetId;
    background?: string;
  }): PageId;
  movePagesTo(ids: readonly PageId[], targetIndex: number): void;

  // objects
  addObject(object: EditorObject): void;
  addObjects(objects: readonly EditorObject[], label?: string): void;
  updateObject(id: ObjectId, patch: Partial<EditorObject>, label?: string): void;
  updateObjects(updates: readonly { id: ObjectId; patch: Partial<EditorObject> }[], label?: string): void;
  deleteObjects(ids: readonly ObjectId[]): void;
  duplicateObjects(ids: readonly ObjectId[]): ObjectId[];
  reorderObject(id: ObjectId, to: 'front' | 'back' | 'forward' | 'backward'): void;

  // document-level
  setMetadata(metadata: PdfMetadata): void;
  setWatermark(watermark: WatermarkSettings | null): void;
  setFormFields(fields: readonly FormField[], values: FormValues): void;
  setFormValue(name: string, value: FormValues[string]): void;
  resetFormValues(): void;
  setTextLayer(pageId: PageId, layer: PageTextLayer): void;
  setDocumentName(name: string): void;

  // history
  undo(): void;
  redo(): void;
  markClean(): void;
  /** Restores a snapshot wholesale - used by crash recovery. */
  restoreSnapshot(snapshot: DocumentSnapshot, meta: { sessionId: string; documentName: string }): void;
}

export type DocumentStore = DocumentState & DocumentActions;

function initialState(): DocumentState {
  return {
    sessionId: null,
    documentName: 'document.pdf',
    sources: [],
    pages: [],
    objects: [],
    metadata: null,
    watermark: null,
    formValues: null,
    formFields: [],
    textLayers: new Map(),
    history: emptyHistory(),
    revision: 0,
    isDirty: false,
  };
}

function snapshotOf(state: DocumentState): DocumentSnapshot {
  return {
    pages: state.pages,
    objects: state.objects,
    metadata: state.metadata,
    watermark: state.watermark,
    formValues: state.formValues,
  };
}

/** Builds the working pages for a newly imported source. */
export function pagesForSource(source: PdfSource): WorkingPage[] {
  return Array.from({ length: source.pageCount }, (_, i) => ({
    id: newPageId(),
    sourceId: source.id,
    sourceIndex: i,
    rotation: 0 as Rotation,
    baseSize: source.pageSizes[i] ?? { width: 595.28, height: 841.89 },
    blank: null,
  }));
}

export const useDocumentStore = create<DocumentStore>()((set) => {
  /**
   * Applies an undoable edit.
   *
   * `coalesceKey` merges a burst of identical edits into one history step - a
   * pointer drag emits an update per frame and must still be a single undo.
   */
  const commit = (
    label: string,
    mutate: (state: DocumentState) => Partial<DocumentState> | null,
    options: { coalesce?: boolean } = {},
  ) => {
    set((state) => {
      const changes = mutate(state);
      if (!changes) return {};
      const merge = options.coalesce && shouldCoalesce(state.history, label, Date.now());
      return {
        ...changes,
        history: merge ? state.history : pushHistory(state.history, snapshotOf(state), label),
        revision: state.revision + 1,
        isDirty: true,
      };
    });
  };

  const applySnapshot = (snapshot: DocumentSnapshot): Partial<DocumentState> => ({
    pages: snapshot.pages,
    objects: snapshot.objects,
    metadata: snapshot.metadata,
    watermark: snapshot.watermark,
    formValues: snapshot.formValues,
  });

  return {
    ...initialState(),

    reset() {
      set(initialState());
    },

    openDocument({ source, sessionId, metadata }) {
      set({
        ...initialState(),
        sessionId,
        documentName: source.name,
        sources: [source],
        pages: pagesForSource(source),
        metadata,
      });
    },

    addSource(source, options = {}) {
      commit('Add document', (state) => {
        const newPages = pagesForSource(source);
        const at = options.insertAt ?? state.pages.length;
        const pages = [...state.pages];
        pages.splice(Math.max(0, Math.min(at, pages.length)), 0, ...newPages);
        return { sources: [...state.sources, source], pages };
      });
    },

    removeSource(sourceId) {
      commit('Remove document', (state) => {
        const pages = state.pages.filter((p) => p.sourceId !== sourceId);
        const remaining = new Set(pages.map((p) => p.id));
        return {
          sources: state.sources.filter((s) => s.id !== sourceId),
          pages,
          objects: state.objects.filter((o) => remaining.has(o.pageId)),
        };
      });
    },

    reorderPages(from, to) {
      commit('Reorder pages', (state) => {
        if (from === to || from < 0 || from >= state.pages.length) return null;
        const pages = [...state.pages];
        const [moved] = pages.splice(from, 1);
        if (!moved) return null;
        pages.splice(Math.max(0, Math.min(to, pages.length)), 0, moved);
        return { pages };
      });
    },

    reorderPageIds(orderedIds) {
      commit('Reorder pages', (state) => {
        const byId = new Map(state.pages.map((p) => [p.id, p]));
        const pages: WorkingPage[] = [];
        for (const id of orderedIds) {
          const page = byId.get(id);
          if (page) {
            pages.push(page);
            byId.delete(id);
          }
        }
        // Anything the caller forgot keeps its relative order at the end, so a
        // stale id list can never silently delete pages.
        for (const page of state.pages) if (byId.has(page.id)) pages.push(page);
        return { pages };
      });
    },

    deletePages(ids) {
      commit(ids.length > 1 ? 'Delete pages' : 'Delete page', (state) => {
        const removing = new Set(ids);
        const pages = state.pages.filter((p) => !removing.has(p.id));
        // Refuse to empty the document: an editor with zero pages has no valid
        // state to show, and the user almost certainly meant "close" instead.
        if (pages.length === 0) return null;
        return {
          pages,
          objects: state.objects.filter((o) => !removing.has(o.pageId)),
        };
      });
    },

    duplicatePages(ids) {
      const created: PageId[] = [];
      commit(ids.length > 1 ? 'Duplicate pages' : 'Duplicate page', (state) => {
        const duplicating = new Set(ids);
        const pages: WorkingPage[] = [];
        const objects = [...state.objects];

        for (const page of state.pages) {
          pages.push(page);
          if (!duplicating.has(page.id)) continue;

          const copyId = newPageId();
          created.push(copyId);
          pages.push({ ...page, id: copyId });

          // A duplicated page carries its annotations with it, which is what
          // makes "duplicate" useful for a repeated stamped page.
          for (const obj of state.objects) {
            if (obj.pageId !== page.id) continue;
            objects.push({ ...obj, id: newObjectId(), pageId: copyId } as EditorObject);
          }
        }
        return { pages, objects };
      });
      return created;
    },

    rotatePages(ids, delta) {
      commit('Rotate pages', (state) => {
        const rotating = new Set(ids);
        if (rotating.size === 0) return null;
        return {
          pages: state.pages.map((p) =>
            rotating.has(p.id) ? { ...p, rotation: addRotation(p.rotation, delta) } : p,
          ),
        };
      });
    },

    setPageRotation(id, rotation) {
      commit('Rotate page', (state) => ({
        pages: state.pages.map((p) => (p.id === id ? { ...p, rotation } : p)),
      }));
    },

    insertBlankPage({ index, widthPt, heightPt, preset, background = '#ffffff' }) {
      const id = newPageId();
      commit('Insert blank page', (state) => {
        const pages = [...state.pages];
        pages.splice(Math.max(0, Math.min(index, pages.length)), 0, {
          id,
          sourceId: null,
          sourceIndex: -1,
          rotation: 0,
          baseSize: { width: widthPt, height: heightPt },
          blank: { preset, widthPt, heightPt, background },
        });
        return { pages };
      });
      return id;
    },

    movePagesTo(ids, targetIndex) {
      commit('Move pages', (state) => {
        const moving = new Set(ids);
        const selected = state.pages.filter((p) => moving.has(p.id));
        if (selected.length === 0) return null;
        const rest = state.pages.filter((p) => !moving.has(p.id));
        // The target is expressed against the original list, so it has to be
        // shifted by however many moving pages sat before it.
        const before = state.pages.slice(0, targetIndex).filter((p) => moving.has(p.id)).length;
        const at = Math.max(0, Math.min(targetIndex - before, rest.length));
        const pages = [...rest.slice(0, at), ...selected, ...rest.slice(at)];
        return { pages };
      });
    },

    addObject(object) {
      commit(`Add ${object.kind}`, (state) => ({ objects: [...state.objects, object] }));
    },

    addObjects(objects, label = 'Add objects') {
      if (objects.length === 0) return;
      commit(label, (state) => ({ objects: [...state.objects, ...objects] }));
    },

    updateObject(id, patch, label = 'Edit object') {
      commit(
        label,
        (state) => ({
          objects: state.objects.map((o) => (o.id === id ? ({ ...o, ...patch } as EditorObject) : o)),
        }),
        { coalesce: true },
      );
    },

    updateObjects(updates, label = 'Edit objects') {
      if (updates.length === 0) return;
      const byId = new Map(updates.map((u) => [u.id, u.patch]));
      commit(
        label,
        (state) => ({
          objects: state.objects.map((o) => {
            const patch = byId.get(o.id);
            return patch ? ({ ...o, ...patch } as EditorObject) : o;
          }),
        }),
        { coalesce: true },
      );
    },

    deleteObjects(ids) {
      if (ids.length === 0) return;
      commit(ids.length > 1 ? 'Delete objects' : 'Delete object', (state) => {
        const removing = new Set(ids);
        return { objects: state.objects.filter((o) => !removing.has(o.id)) };
      });
    },

    duplicateObjects(ids) {
      const created: ObjectId[] = [];
      commit('Duplicate object', (state) => {
        const duplicating = new Set(ids);
        const copies: EditorObject[] = [];
        for (const obj of state.objects) {
          if (!duplicating.has(obj.id)) continue;
          const copyId = newObjectId();
          created.push(copyId);
          // Offset so the copy is visibly distinct from its original.
          copies.push({
            ...obj,
            id: copyId,
            rect: { ...obj.rect, x: obj.rect.x + 12, y: obj.rect.y + 12 },
          } as EditorObject);
        }
        if (copies.length === 0) return null;
        return { objects: [...state.objects, ...copies] };
      });
      return created;
    },

    reorderObject(id, to) {
      commit('Reorder object', (state) => {
        const index = state.objects.findIndex((o) => o.id === id);
        if (index === -1) return null;
        const objects = [...state.objects];
        const [moved] = objects.splice(index, 1);
        if (!moved) return null;
        const target =
          to === 'front'
            ? objects.length
            : to === 'back'
              ? 0
              : to === 'forward'
                ? Math.min(objects.length, index + 1)
                : Math.max(0, index - 1);
        objects.splice(target, 0, moved);
        return { objects };
      });
    },

    setMetadata(metadata) {
      commit('Edit document properties', () => ({ metadata }));
    },

    setWatermark(watermark) {
      commit(watermark?.enabled ? 'Apply watermark' : 'Remove watermark', () => ({ watermark }));
    },

    setFormFields(fields, values) {
      // Field definitions are read from the file, not authored by the user, so
      // discovering them is not an undoable edit.
      set((state) => ({
        formFields: fields,
        formValues: state.formValues ?? values,
      }));
    },

    setFormValue(name, value) {
      commit(
        'Fill form field',
        (state) => ({ formValues: { ...(state.formValues ?? {}), [name]: value } }),
        { coalesce: true },
      );
    },

    resetFormValues() {
      commit('Reset form', (state) => {
        const cleared: FormValues = {};
        for (const field of state.formFields) {
          if (field.kind === 'button') continue;
          cleared[field.name] =
            field.kind === 'checkbox' ? false : field.kind === 'optionlist' ? [] : field.kind === 'text' ? '' : null;
        }
        return { formValues: cleared };
      });
    },

    setTextLayer(pageId, layer) {
      set((state) => {
        const next = new Map(state.textLayers);
        next.set(pageId, layer);
        return { textLayers: next };
      });
    },

    setDocumentName(name) {
      set({ documentName: name });
    },

    undo() {
      set((state) => {
        const result = applyUndo(state.history, snapshotOf(state));
        if (!result) return {};
        return {
          ...applySnapshot(result.snapshot),
          history: result.history,
          revision: state.revision + 1,
          isDirty: true,
        };
      });
    },

    redo() {
      set((state) => {
        const result = applyRedo(state.history, snapshotOf(state));
        if (!result) return {};
        return {
          ...applySnapshot(result.snapshot),
          history: result.history,
          revision: state.revision + 1,
          isDirty: true,
        };
      });
    },

    markClean() {
      set({ isDirty: false });
    },

    restoreSnapshot(snapshot, meta) {
      set({
        ...initialState(),
        ...applySnapshot(snapshot),
        sessionId: meta.sessionId,
        documentName: meta.documentName,
        isDirty: true,
      });
    },
  };
});

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

export const selectPageCount = (s: DocumentStore): number => s.pages.length;
export const selectHasDocument = (s: DocumentStore): boolean => s.pages.length > 0;
export const selectCanUndo = (s: DocumentStore): boolean => canUndo(s.history);
export const selectCanRedo = (s: DocumentStore): boolean => canRedo(s.history);

export function selectPageById(s: DocumentStore, id: PageId): WorkingPage | undefined {
  return s.pages.find((p) => p.id === id);
}

export function selectPageIndex(s: DocumentStore, id: PageId): number {
  return s.pages.findIndex((p) => p.id === id);
}

export function selectObjectsForPage(s: DocumentStore, pageId: PageId): EditorObject[] {
  return s.objects.filter((o) => o.pageId === pageId);
}

export function selectObjectById(s: DocumentStore, id: ObjectId): EditorObject | undefined {
  return s.objects.find((o) => o.id === id);
}

export function selectSourceById(s: DocumentStore, id: SourceId): PdfSource | undefined {
  return s.sources.find((src) => src.id === id);
}

/** Snapshot for autosave, without touching React. */
export function currentSnapshot(): DocumentSnapshot {
  const s = useDocumentStore.getState();
  return snapshotOf(s);
}
