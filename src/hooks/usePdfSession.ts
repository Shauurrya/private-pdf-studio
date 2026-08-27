'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { PdfSource, SourceId } from '@/types/document';
import type { ExportOptions } from '@/types/editor';
import { CancellationToken } from '@/lib/utils/async';
import { PdfStudioError, asStudioError, isCancellation, presentationFor } from '@/lib/utils/errors';
import { downloadBlob, readFileBytes, validatePdfFile } from '@/lib/utils/files';
import { newSessionId } from '@/lib/utils/id';
import { storedAssetResolver } from '@/lib/pdf/assetBridge';
import { exportPdf } from '@/lib/pdf/exporter';
import { buildPageRefIndex, initialFormValues, readForm } from '@/lib/pdf/forms';
import {
  getSourceBytes,
  openPdfSource,
  releaseAllSources,
  releaseSource,
  requireSource,
} from '@/lib/pdf/loader';
import { readMetadata } from '@/lib/pdf/metadata';
import { recordRecent } from '@/lib/storage/recent';
import { putSourceBlob, deleteSourceBlobs } from '@/lib/storage/recovery';
import { readSetting } from '@/lib/storage/settings';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';

/**
 * Document lifecycle.
 *
 * The one place that knows how a file becomes an open document: validate the
 * bytes, hand them to pdf.js, register the source, seed the working pages, and
 * read the pieces of metadata the UI needs. Components call these actions; none
 * of them talk to the loader directly.
 */

export interface OpenOptions {
  /** Adds to the current document instead of replacing it (merge). */
  readonly append?: boolean;
  readonly password?: string;
}

export function usePdfSession() {
  const notify = useUiStore((s) => s.notify);
  const setBusy = useUiStore((s) => s.setBusy);
  const openDialog = useUiStore((s) => s.openDialog);
  const setExportProgress = useUiStore((s) => s.setExportProgress);

  // One token per in-flight open, so starting a second file cancels the first
  // rather than leaving two documents racing to become "the" document.
  const openToken = useRef<CancellationToken | null>(null);
  const exportToken = useRef<CancellationToken | null>(null);

  /** Reads AcroForm fields, if the document has any. */
  const loadFormFields = useCallback(async (sourceId: SourceId) => {
    try {
      const bytes = await getSourceBytes(sourceId);
      const { PDFDocument } = await import('pdf-lib');
      const doc = await PDFDocument.load(bytes, {
        updateMetadata: false,
        throwOnInvalidObject: false,
      });
      const { fields } = readForm(doc, buildPageRefIndex(doc));
      if (fields.length > 0) {
        useDocumentStore.getState().setFormFields(fields, initialFormValues(fields));
      }
    } catch {
      // An unreadable form is not a reason to fail the open; the rest of the
      // document is still fully editable and the Forms panel simply stays empty.
    }
  }, []);

  const openFiles = useCallback(
    async (files: readonly File[], options: OpenOptions = {}): Promise<boolean> => {
      if (files.length === 0) return false;

      openToken.current?.cancel();
      const token = new CancellationToken();
      openToken.current = token;

      const store = useDocumentStore.getState();
      const append = options.append === true && store.pages.length > 0;
      const opened: PdfSource[] = [];

      try {
        for (let i = 0; i < files.length; i++) {
          const file = files[i] as File;
          const prefix = files.length > 1 ? `(${i + 1}/${files.length}) ` : '';
          setBusy(`${prefix}Opening ${file.name}`);

          const validated = await validatePdfFile(file);
          if (validated.isLarge) {
            notify(
              'info',
              'Large document',
              'This file is big enough that rendering and export will take noticeably longer.',
            );
          }

          const bytes = await readFileBytes(file);
          // Keep a copy for crash recovery BEFORE pdf.js detaches the buffer.
          const recoveryBlob = new Blob([bytes.slice().buffer as ArrayBuffer], {
            type: 'application/pdf',
          });

          const { meta } = await openPdfSource(bytes, file.name, {
            ...(options.password !== undefined ? { password: options.password } : {}),
            token,
            onProgress: (fraction, message) =>
              setBusy(`${prefix}${message} ${Math.round(fraction * 100)}%`),
          });

          opened.push(meta);

          if (readSetting('autosaveEnabled', true)) {
            // Best effort: a full disk must not stop the document opening.
            await putSourceBlob(meta.id, recoveryBlob, meta.name).catch(() => undefined);
          }

          void recordRecent({
            fingerprint: meta.fingerprint,
            fileName: meta.name,
            pageCount: meta.pageCount,
            byteLength: meta.byteLength,
          }).catch(() => undefined);
        }

        const first = opened[0];
        if (!first) return false;

        if (append) {
          for (const meta of opened) useDocumentStore.getState().addSource(meta);
          notify(
            'success',
            opened.length > 1 ? `${opened.length} documents added` : 'Document added',
            'Reorder the pages in the thumbnail panel, then export to merge them.',
          );
        } else {
          const metadata = await readMetadata(requireSource(first.id).doc);
          useDocumentStore.getState().openDocument({
            source: first,
            sessionId: newSessionId(),
            metadata,
          });
          for (const meta of opened.slice(1)) useDocumentStore.getState().addSource(meta);
        }

        await loadFormFields(first.id);
        return true;
      } catch (err) {
        if (isCancellation(err)) return false;

        const studioError = asStudioError(err, 'CORRUPT_PDF');
        // A password prompt is a question, not a failure - route it to the
        // dialog rather than showing an error toast.
        if (studioError.code === 'PASSWORD_REQUIRED' || studioError.code === 'WRONG_PASSWORD') {
          openDialog('password', {
            files,
            append: options.append === true,
            retry: studioError.code === 'WRONG_PASSWORD',
          });
          return false;
        }

        const presentation = presentationFor(studioError);
        notify('error', presentation.title, presentation.description);
        // Nothing partially opened should linger in the registry.
        await Promise.all(opened.map((meta) => releaseSource(meta.id)));
        return false;
      } finally {
        if (openToken.current === token) openToken.current = null;
        setBusy(null);
      }
    },
    [notify, openDialog, setBusy, loadFormFields],
  );

  const closeDocument = useCallback(async () => {
    openToken.current?.cancel();
    exportToken.current?.cancel();

    const sourceIds = useDocumentStore.getState().sources.map((s) => s.id);
    useDocumentStore.getState().reset();
    useUiStore.getState().clearSelection();
    useUiStore.getState().clearSearch();

    await releaseAllSources();
    await deleteSourceBlobs(sourceIds).catch(() => undefined);
  }, []);

  const exportDocument = useCallback(
    async (options: ExportOptions): Promise<boolean> => {
      const state = useDocumentStore.getState();
      if (state.pages.length === 0) {
        notify('error', 'Nothing to export', 'Open a PDF first.');
        return false;
      }

      exportToken.current?.cancel();
      const token = new CancellationToken();
      exportToken.current = token;

      try {
        const result = await exportPdf({
          pages: state.pages,
          objects: state.objects,
          metadata: state.metadata,
          watermark: state.watermark,
          formValues: state.formValues,
          options,
          resolveAsset: storedAssetResolver,
          token,
          onProgress: setExportProgress,
        });

        const { saveOrDownload } = await loadNativeBridge();
        if (saveOrDownload) await saveOrDownload(result.blob, result.fileName);
        else downloadBlob(result.blob, result.fileName);

        useDocumentStore.getState().markClean();

        const verified = result.verification;
        if (verified && verified.verdicts.some((v) => v.mode === 'remove')) {
          notify(
            verified.allRemovalsClean ? 'success' : 'error',
            verified.allRemovalsClean ? 'Exported and redactions verified' : 'Redaction did not verify',
            verified.allRemovalsClean
              ? 'The redacted text is not extractable from the exported file.'
              : 'Do not distribute this file. Re-check the redacted regions.',
          );
        } else {
          notify('success', 'Exported', `${result.fileName} (${result.pageCount} pages)`);
        }

        for (const warning of result.warnings) notify('warning', 'Export note', warning);
        return true;
      } catch (err) {
        if (isCancellation(err)) return false;
        const presentation = presentationFor(err);
        notify('error', presentation.title, presentation.description);
        return false;
      } finally {
        if (exportToken.current === token) exportToken.current = null;
        setExportProgress(null);
      }
    },
    [notify, setExportProgress],
  );

  const cancelExport = useCallback(() => {
    exportToken.current?.cancel();
  }, []);

  // Releasing on unmount matters: without it, navigating away from the editor
  // leaves the pdf.js worker holding the whole document.
  useEffect(() => {
    return () => {
      openToken.current?.cancel();
      exportToken.current?.cancel();
    };
  }, []);

  return { openFiles, closeDocument, exportDocument, cancelExport, loadFormFields };
}

/**
 * Loads the Capacitor bridge only when it exists.
 *
 * On Android the export is written through the native filesystem plugin; on the
 * web the anchor-download path is used. Importing it lazily keeps the native
 * shims out of the browser bundle entirely.
 */
async function loadNativeBridge(): Promise<{
  saveOrDownload?: (blob: Blob, fileName: string) => Promise<void>;
}> {
  try {
    const mod = await import('@/lib/platform/native');
    return { saveOrDownload: mod.saveOrDownload };
  } catch {
    return {};
  }
}

/** Guard used by dialogs that must not run against an empty workspace. */
export function assertDocumentOpen(): void {
  if (useDocumentStore.getState().pages.length === 0) {
    throw new PdfStudioError('NO_PAGES', { detail: 'No document is open' });
  }
}
