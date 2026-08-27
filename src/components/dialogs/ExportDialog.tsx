'use client';

import { useMemo, useState } from 'react';
import { Download, ShieldAlert } from 'lucide-react';
import type { ExportOptions } from '@/types/editor';
import { defaultExportOptions } from '@/types/editor';
import { isRedactionObject } from '@/types/objects';
import { suffixFileName } from '@/lib/utils/files';
import { tryParsePageRange } from '@/lib/utils/ranges';
import { summarizeMetadata } from '@/lib/pdf/metadata';
import { readSetting, writeSetting } from '@/lib/storage/settings';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { usePdfSession } from '@/hooks/usePdfSession';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Checkbox, Field, Select, TextInput } from '@/components/ui/Fields';
import { ProgressBar } from '@/components/ui/Feedback';
import type { DialogProps } from './DialogHost';

/**
 * The export dialog.
 *
 * Raster options are only shown when something in the document actually forces
 * rasterisation (a permanent redaction, or a password-protected source). Showing
 * a DPI control on an export that will not rasterise anything invites the user
 * to believe it affects quality generally, which it does not.
 */

export function ExportDialog({ onClose }: DialogProps) {
  const documentName = useDocumentStore((s) => s.documentName);
  const pages = useDocumentStore((s) => s.pages);
  const objects = useDocumentStore((s) => s.objects);
  const metadata = useDocumentStore((s) => s.metadata);
  const watermark = useDocumentStore((s) => s.watermark);
  const formFields = useDocumentStore((s) => s.formFields);
  const sources = useDocumentStore((s) => s.sources);

  const exportProgress = useUiStore((s) => s.exportProgress);
  const { exportDocument, cancelExport } = usePdfSession();

  const persisted = useMemo(() => readSetting('lastExportOptions', null as never), []);

  const [options, setOptions] = useState<ExportOptions>(() => ({
    ...defaultExportOptions(suffixFileName(documentName, '-edited')),
    ...(persisted ?? {}),
    fileName: suffixFileName(documentName, '-edited'),
    pageIndices: [],
    metadataOverride: null,
  }));
  const [rangeText, setRangeText] = useState('');
  const [busy, setBusy] = useState(false);

  const willRasterise = useMemo(
    () =>
      objects.some((o) => isRedactionObject(o) && o.mode === 'remove') ||
      sources.some((s) => s.wasEncrypted),
    [objects, sources],
  );

  const range = tryParsePageRange(rangeText, pages.length);
  const selectedCount = range.ok ? range.value.indices.length : 0;
  const metadataRows = metadata ? summarizeMetadata(metadata) : [];

  const set = <K extends keyof ExportOptions>(key: K, value: ExportOptions[K]) =>
    setOptions((prev) => ({ ...prev, [key]: value }));

  const onExport = async () => {
    if (!range.ok) return;
    setBusy(true);

    const finalOptions: ExportOptions = {
      ...options,
      pageIndices: rangeText.trim() === '' ? [] : [...range.value.indices],
    };

    // Persist only the fields that make sense to carry into the next export;
    // a filename or a page range from last time would be wrong here.
    writeSetting('lastExportOptions', {
      flattenAnnotations: finalOptions.flattenAnnotations,
      flattenForms: finalOptions.flattenForms,
      removeMetadata: finalOptions.removeMetadata,
      applyRedactions: finalOptions.applyRedactions,
      applyWatermark: finalOptions.applyWatermark,
      rasterDpi: finalOptions.rasterDpi,
      rasterQuality: finalOptions.rasterQuality,
    });

    const ok = await exportDocument(finalOptions);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog
      open
      onClose={busy ? () => undefined : onClose}
      title="Export PDF"
      description="The file is generated in this browser and saved straight to your device."
      size="lg"
      dismissible={!busy}
      footer={
        <>
          {busy ? (
            <Button variant="ghost" onClick={cancelExport}>
              Cancel
            </Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          )}
          <Button
            variant="primary"
            icon={<Download className="h-4 w-4" />}
            loading={busy}
            disabled={!range.ok || pages.length === 0}
            onClick={() => void onExport()}
          >
            Export
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="File name" required>
          {({ id }) => (
            <TextInput
              id={id}
              value={options.fileName}
              onChange={(event) => set('fileName', event.currentTarget.value)}
              spellCheck={false}
            />
          )}
        </Field>

        <Field
          label="Pages"
          hint={
            rangeText.trim() === ''
              ? `All ${pages.length} pages`
              : range.ok
                ? `${selectedCount} of ${pages.length} pages`
                : undefined
          }
          error={range.ok ? null : range.message}
        >
          {({ id, describedBy }) => (
            <TextInput
              id={id}
              aria-describedby={describedBy}
              value={rangeText}
              placeholder="All pages, or 1-5, 8, 11-13"
              onChange={(event) => setRangeText(event.currentTarget.value)}
              spellCheck={false}
            />
          )}
        </Field>

        <fieldset className="space-y-2.5">
          <legend className="mb-1 text-xs font-medium text-content-muted">Content</legend>

          <Checkbox
            label="Flatten annotations"
            hint="Draws text, shapes and signatures into the page content so every reader shows them identically."
            checked={options.flattenAnnotations}
            onChange={(event) => set('flattenAnnotations', event.currentTarget.checked)}
          />

          {formFields.length > 0 && (
            <Checkbox
              label="Flatten form fields"
              hint="Bakes the values in. After this the form can no longer be edited by anyone."
              checked={options.flattenForms}
              onChange={(event) => set('flattenForms', event.currentTarget.checked)}
            />
          )}

          <Checkbox
            label="Apply redactions"
            hint="Turning this off exports the document with no redactions at all."
            checked={options.applyRedactions}
            onChange={(event) => set('applyRedactions', event.currentTarget.checked)}
          />

          {watermark?.enabled && (
            <Checkbox
              label="Apply watermark"
              checked={options.applyWatermark}
              onChange={(event) => set('applyWatermark', event.currentTarget.checked)}
            />
          )}

          <Checkbox
            label="Remove document metadata"
            hint={
              metadataRows.length > 0
                ? `Removes: ${metadataRows.map((r) => r.label).join(', ')}.`
                : 'This document carries no metadata to remove.'
            }
            checked={options.removeMetadata}
            onChange={(event) => set('removeMetadata', event.currentTarget.checked)}
          />
        </fieldset>

        {willRasterise && options.applyRedactions && (
          <div className="rounded-lg border border-warn/40 bg-warn-soft/40 p-3">
            <div className="flex gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-3">
                <p className="text-xs leading-relaxed text-content">
                  This export rasterises at least one page, because it carries a permanent
                  redaction or came from a password-protected file. Those pages become images:
                  the redacted text is genuinely gone, and so is the searchable text for the rest
                  of that page.
                </p>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Raster resolution">
                    {({ id }) => (
                      <Select
                        id={id}
                        value={String(options.rasterDpi)}
                        options={[
                          { value: '96', label: '96 DPI - screen, smallest file' },
                          { value: '150', label: '150 DPI - readable (default)' },
                          { value: '200', label: '200 DPI - high quality' },
                          { value: '300', label: '300 DPI - print, largest file' },
                        ]}
                        onChange={(event) =>
                          set('rasterDpi', Number(event.currentTarget.value) as ExportOptions['rasterDpi'])
                        }
                      />
                    )}
                  </Field>

                  <Field label="Raster format">
                    {({ id }) => (
                      <Select
                        id={id}
                        value={options.rasterQuality === null ? 'png' : 'jpeg'}
                        options={[
                          { value: 'jpeg', label: 'JPEG - smaller' },
                          { value: 'png', label: 'PNG - lossless, larger' },
                        ]}
                        onChange={(event) =>
                          set('rasterQuality', event.currentTarget.value === 'png' ? null : 0.92)
                        }
                      />
                    )}
                  </Field>
                </div>
              </div>
            </div>
          </div>
        )}

        {exportProgress && (
          <ProgressBar
            value={exportProgress.progress}
            label={exportProgress.message}
            {...(exportProgress.currentPage && exportProgress.totalPages
              ? { detail: `${exportProgress.currentPage} / ${exportProgress.totalPages}` }
              : {})}
          />
        )}
      </div>
    </Dialog>
  );
}
