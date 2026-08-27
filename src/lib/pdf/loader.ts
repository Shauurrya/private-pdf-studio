import type { PdfSource, SourceId } from '@/types/document';
import { type Rotation, normalizeRotation } from '@/types/geometry';
import { type CancellationToken, forEachYielding } from '@/lib/utils/async';
import { PdfStudioError, asStudioError } from '@/lib/utils/errors';
import { newSourceId, sha256Hex } from '@/lib/utils/id';
import { readPdfVersion, sanitizeFileName } from '@/lib/utils/files';
import { type PDFDocumentProxy, baseDocumentOptions, loadPdfJs } from './pdfjs';

/**
 * The source registry.
 *
 * A `PDFDocumentProxy` is a live handle onto the pdf.js worker: it is not
 * serialisable, must be explicitly destroyed, and must never end up in React
 * state or IndexedDB. So the app is split in two:
 *
 *   - the Zustand store holds only `PdfSource` *metadata* (plain data, cheap to
 *     clone, safe to persist);
 *   - this module holds the live proxies, keyed by `SourceId`.
 *
 * MEMORY: `getDocument({ data })` transfers ownership of the TypedArray to the
 * worker - the caller's view is detached and becomes zero-length. That is
 * desirable (no duplicate copy on the main thread) but it means we cannot keep
 * the original bytes around for pdf-lib. Instead the bytes are pulled back on
 * demand with `doc.getData()`, so a document costs one copy in the worker rather
 * than one in the worker plus one on the main thread. On a 200 MB file that
 * distinction is the difference between working and crashing the tab.
 */

interface LoadedSource {
  readonly meta: PdfSource;
  readonly doc: PDFDocumentProxy;
  /** Bumped when a document references this source; released at zero. */
  refCount: number;
}

const registry = new Map<SourceId, LoadedSource>();

export interface OpenOptions {
  /** Password for an encrypted document. */
  readonly password?: string;
  readonly token?: CancellationToken;
  readonly onProgress?: (fraction: number, message: string) => void;
}

export interface OpenedSource {
  readonly meta: PdfSource;
  readonly doc: PDFDocumentProxy;
}

/** pdf.js `PasswordResponses`: 1 = need password, 2 = incorrect password. */
const NEED_PASSWORD = 1;

/**
 * Opens a PDF from raw bytes and registers it.
 *
 * `bytes` is consumed: after this call the caller's view is detached. Pass a
 * copy if the original is still needed.
 */
export async function openPdfSource(
  bytes: Uint8Array,
  fileName: string,
  options: OpenOptions = {},
): Promise<OpenedSource> {
  const { token, onProgress } = options;
  token?.throwIfCancelled();

  // Fingerprint before the buffer is handed to the worker and detached.
  const pdfVersionFromHeader = readPdfVersion(bytes);
  const fingerprint = await sha256Hex(bytes.subarray(0, Math.min(bytes.length, 1024 * 1024)));
  const byteLength = bytes.byteLength;

  onProgress?.(0.05, 'Parsing document');

  const pdfjs = await loadPdfJs();
  token?.throwIfCancelled();

  const loadingTask = pdfjs.getDocument({
    ...baseDocumentOptions(),
    data: bytes,
    ...(options.password !== undefined ? { password: options.password } : {}),
  });

  // pdf.js asks for a password through a callback rather than by rejecting.
  // Throwing from the callback does reject `loadingTask.promise` (pdf.js wraps
  // the call in a try/catch), but the error is serialised across the worker
  // boundary and comes back as a generic exception - so the reason is recorded
  // here and re-applied in the catch below rather than trusted to survive.
  //
  // Note: `loadingTask.destroy()` must NOT be called from inside this callback.
  // pdf.js explicitly rejects the pending password capability with its own
  // "Worker was destroyed during onPassword callback" error if you do, which
  // would mask the real reason.
  const passwordState: { reason: 'PASSWORD_REQUIRED' | 'WRONG_PASSWORD' | null } = { reason: null };

  loadingTask.onPassword = (_updatePassword: (pw: string) => void, reason: number) => {
    passwordState.reason = reason === NEED_PASSWORD ? 'PASSWORD_REQUIRED' : 'WRONG_PASSWORD';
    throw new PdfStudioError(passwordState.reason, { detail: fileName });
  };

  loadingTask.onProgress = ({ loaded, total }: { loaded: number; total: number }) => {
    if (total > 0) onProgress?.(0.05 + 0.35 * (loaded / total), 'Reading document');
  };

  token?.onCancel(() => {
    void loadingTask.destroy();
  });

  let doc: PDFDocumentProxy;
  try {
    doc = await loadingTask.promise;
  } catch (err) {
    await loadingTask.destroy().catch(() => undefined);
    if (passwordState.reason) {
      throw new PdfStudioError(passwordState.reason, { detail: fileName });
    }
    throw asStudioError(err, 'CORRUPT_PDF');
  }

  try {
    token?.throwIfCancelled();

    if (doc.numPages === 0) {
      throw new PdfStudioError('NO_PAGES', { detail: fileName });
    }

    onProgress?.(0.45, 'Measuring pages');
    const { pageSizes, intrinsicRotations } = await readPageGeometry(doc, {
      ...(token ? { token } : {}),
      ...(onProgress
        ? {
            onProgress: (done: number, total: number) =>
              onProgress(0.45 + 0.5 * (done / total), `Measuring page ${done} of ${total}`),
          }
        : {}),
    });

    const info = await readDocumentInfo(doc);

    const meta: PdfSource = {
      id: newSourceId(),
      name: sanitizeFileName(fileName, 'document.pdf'),
      byteLength,
      pageCount: doc.numPages,
      pageSizes,
      intrinsicRotations,
      fingerprint,
      pdfVersion: info.pdfVersion ?? pdfVersionFromHeader,
      loadedAt: Date.now(),
      wasEncrypted: options.password !== undefined,
    };

    registry.set(meta.id, { meta, doc, refCount: 1 });
    onProgress?.(1, 'Ready');
    return { meta, doc };
  } catch (err) {
    // Never leak a worker handle when post-load processing fails.
    await doc.destroy().catch(() => undefined);
    throw asStudioError(err, 'CORRUPT_PDF');
  }
}

/**
 * Reads every page's media box and intrinsic rotation.
 *
 * This is O(pages) and is the main cost of opening a large document, so it runs
 * in yielding slices and releases each page as soon as its geometry is read.
 * Without the `cleanup()` a 500-page scan leaves 500 page proxies (and their
 * operator lists) resident.
 */
async function readPageGeometry(
  doc: PDFDocumentProxy,
  options: { token?: CancellationToken; onProgress?: (done: number, total: number) => void },
): Promise<{ pageSizes: { width: number; height: number }[]; intrinsicRotations: Rotation[] }> {
  const count = doc.numPages;
  const pageSizes: { width: number; height: number }[] = new Array(count);
  const intrinsicRotations: Rotation[] = new Array(count);
  const indices = Array.from({ length: count }, (_, i) => i);

  await forEachYielding(
    indices,
    async (i) => {
      const page = await doc.getPage(i + 1);
      try {
        const view = page.view as [number, number, number, number];
        const mediaWidth = Math.abs(view[2] - view[0]);
        const mediaHeight = Math.abs(view[3] - view[1]);
        const rotation = normalizeRotation(page.rotate);
        // baseSize is the page as displayed at user-rotation 0, i.e. after the
        // page's own /Rotate has been applied.
        const quarter = rotation === 90 || rotation === 270;
        pageSizes[i] = quarter
          ? { width: mediaHeight, height: mediaWidth }
          : { width: mediaWidth, height: mediaHeight };
        intrinsicRotations[i] = rotation;
      } finally {
        page.cleanup();
      }
    },
    {
      sliceMs: 10,
      ...(options.token ? { token: options.token } : {}),
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    },
  );

  return { pageSizes, intrinsicRotations };
}

interface DocumentInfo {
  readonly pdfVersion: string | null;
  readonly hasAcroForm: boolean;
  readonly hasXfa: boolean;
  readonly isEncrypted: boolean;
}

/** Shape of the `info` bag pdf.js returns; it is typed as `Object` upstream. */
interface PdfJsInfo {
  PDFFormatVersion?: string;
  IsAcroFormPresent?: boolean;
  IsXFAPresent?: boolean;
  IsLinearized?: boolean;
  Encrypted?: boolean;
  Title?: string;
  Author?: string;
  Subject?: string;
  Keywords?: string;
  Creator?: string;
  Producer?: string;
  CreationDate?: string;
  ModDate?: string;
}

export async function readDocumentInfo(doc: PDFDocumentProxy): Promise<DocumentInfo> {
  try {
    const { info } = (await doc.getMetadata()) as { info: PdfJsInfo };
    return {
      pdfVersion: info.PDFFormatVersion ?? null,
      hasAcroForm: info.IsAcroFormPresent === true,
      hasXfa: info.IsXFAPresent === true,
      isEncrypted: info.Encrypted === true,
    };
  } catch {
    return { pdfVersion: null, hasAcroForm: false, hasXfa: false, isEncrypted: false };
  }
}

export async function readRawInfo(doc: PDFDocumentProxy): Promise<PdfJsInfo> {
  try {
    const { info } = (await doc.getMetadata()) as { info: PdfJsInfo };
    return info;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Registry access
// ---------------------------------------------------------------------------

export function getSource(id: SourceId): OpenedSource | null {
  const entry = registry.get(id);
  return entry ? { meta: entry.meta, doc: entry.doc } : null;
}

export function requireSource(id: SourceId): OpenedSource {
  const entry = registry.get(id);
  if (!entry) {
    throw new PdfStudioError('UNKNOWN', { detail: `Source ${id} is no longer loaded` });
  }
  return { meta: entry.meta, doc: entry.doc };
}

export function listSources(): PdfSource[] {
  return Array.from(registry.values(), (e) => e.meta);
}

export function retainSource(id: SourceId): void {
  const entry = registry.get(id);
  if (entry) entry.refCount += 1;
}

/**
 * Retrieves the original bytes of a source from the pdf.js worker.
 *
 * The returned array is a fresh copy each time, so callers may hand it to
 * pdf-lib (which mutates) without corrupting the source. Callers should drop
 * the reference as soon as they are done - on a large file it is the single
 * biggest allocation in the app.
 */
export async function getSourceBytes(id: SourceId): Promise<Uint8Array> {
  const entry = registry.get(id);
  if (!entry) {
    throw new PdfStudioError('UNKNOWN', { detail: `Source ${id} is no longer loaded` });
  }
  try {
    return await entry.doc.getData();
  } catch (err) {
    throw asStudioError(err, 'CORRUPT_PDF');
  }
}

/** Drops one reference; destroys the pdf.js document when none remain. */
export async function releaseSource(id: SourceId): Promise<void> {
  const entry = registry.get(id);
  if (!entry) return;
  entry.refCount -= 1;
  if (entry.refCount > 0) return;
  registry.delete(id);
  try {
    await entry.doc.cleanup();
  } catch {
    /* cleanup is best-effort */
  }
  await entry.doc.destroy().catch(() => undefined);
}

/** Destroys every loaded source. Called when the workspace is closed. */
export async function releaseAllSources(): Promise<void> {
  const entries = Array.from(registry.values());
  registry.clear();
  await Promise.all(
    entries.map(async (entry) => {
      try {
        await entry.doc.cleanup();
      } catch {
        /* best effort */
      }
      await entry.doc.destroy().catch(() => undefined);
    }),
  );
}

/**
 * Releases pdf.js' internal per-page caches without closing the documents.
 * Worth calling after a bulk operation (export, thumbnail sweep) that touched
 * every page: pdf.js keeps operator lists and decoded images alive otherwise.
 */
export async function trimSourceCaches(): Promise<void> {
  await Promise.all(
    Array.from(registry.values(), (entry) => entry.doc.cleanup().catch(() => undefined)),
  );
}

/** Number of live sources - surfaced in the inspector. */
export function loadedSourceCount(): number {
  return registry.size;
}
