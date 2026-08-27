'use client';

import { useMemo, useState } from 'react';
import { Scissors } from 'lucide-react';
import type { SplitMode } from '@/lib/pdf/splitter';
import { describeSplit, splitPdf } from '@/lib/pdf/splitter';
import { getSourceBytes } from '@/lib/pdf/loader';
import { downloadBlob } from '@/lib/utils/files';
import { formatPageRange } from '@/lib/utils/ranges';
import { presentationFor } from '@/lib/utils/errors';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, NumberField, RadioCards, TextInput } from '@/components/ui/Fields';
import { ProgressBar } from '@/components/ui/Feedback';
import type { PayloadDialogProps } from './DialogHost';

/**
 * Split a PDF into several files.
 *
 * Operates on the *first source document* rather than on the edited working
 * document, and says so: splitting is a file operation on the original, and
 * silently including unexported annotations would be surprising. Anyone wanting
 * their edits included should export first, then split the result.
 */

interface SplitPayload {
  readonly pageIds?: readonly string[];
}

export function SplitDialog({ onClose, payload }: PayloadDialogProps) {
  const sources = useDocumentStore((s) => s.sources);
  const pages = useDocumentStore((s) => s.pages);
  const notify = useUiStore((s) => s.notify);

  const source = sources[0];
  const pageCount = source?.pageCount ?? 0;

  // A selection carried in from the page organiser pre-fills the range.
  const preset = useMemo(() => {
    const ids = (payload as SplitPayload | null)?.pageIds;
    if (!ids || ids.length === 0) return '';
    const indices = ids
      .map((id) => pages.findIndex((page) => page.id === id))
      .filter((index) => index >= 0);
    return indices.length > 0 ? formatPageRange(indices) : '';
  }, [payload, pages]);

  const [mode, setMode] = useState<SplitMode>(preset ? 'single-file' : 'ranges');
  const [rangeExpression, setRangeExpression] = useState(preset);
  const [chunkSize, setChunkSize] = useState(10);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const preview = describeSplit(mode, pageCount, { rangeExpression, chunkSize });
  const hasError = 'error' in preview;

  const run = async () => {
    if (!source || hasError) return;
    setBusy(true);
    setProgress({ done: 0, total: 1 });

    try {
      const bytes = await getSourceBytes(source.id);
      const outputs = await splitPdf({
        bytes,
        fileName: source.name,
        mode,
        rangeExpression,
        chunkSize,
        onProgress: (done, total) => setProgress({ done, total }),
      });

      for (const output of outputs) {
        downloadBlob(
          new Blob([output.bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }),
          output.fileName,
        );
      }

      notify(
        'success',
        `Split into ${outputs.length} file${outputs.length === 1 ? '' : 's'}`,
        'Each file was saved to your device.',
      );
      onClose();
    } catch (err) {
      const presentation = presentationFor(err);
      notify('error', presentation.title, presentation.description);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <Dialog
      open
      onClose={busy ? () => undefined : onClose}
      title="Split PDF"
      description={source ? `Splitting ${source.name} (${pageCount} pages).` : undefined}
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={<Scissors className="h-4 w-4" />}
            loading={busy}
            disabled={hasError || !source}
            onClick={() => void run()}
          >
            Split
          </Button>
        </>
      }
    >
      {!source ? (
        <p className="text-sm text-content-muted">Open a PDF first.</p>
      ) : (
        <div className="space-y-4">
          <RadioCards<SplitMode>
            label="How to split"
            value={mode}
            onChange={setMode}
            options={[
              {
                value: 'ranges',
                label: 'By page ranges',
                description: 'Each range becomes its own file. "1-3, 8-10" produces two files.',
              },
              {
                value: 'single-file',
                label: 'Extract into one file',
                description: 'All the listed pages go into a single new document.',
              },
              {
                value: 'every-page',
                label: 'One file per page',
                description: `Produces ${pageCount} separate files.`,
              },
              {
                value: 'fixed-size',
                label: 'Fixed-size chunks',
                description: 'Split into files of a set number of pages each.',
              },
            ]}
          />

          {(mode === 'ranges' || mode === 'single-file') && (
            <Field
              label="Pages"
              error={hasError ? preview.error : null}
              hint="Formats like 1-5, 1,3,7 or 1-3,8-10."
            >
              {({ id, describedBy }) => (
                <TextInput
                  id={id}
                  aria-describedby={describedBy}
                  value={rangeExpression}
                  placeholder="1-3, 8-10"
                  spellCheck={false}
                  onChange={(event) => setRangeExpression(event.currentTarget.value)}
                />
              )}
            </Field>
          )}

          {mode === 'fixed-size' && (
            <Field label="Pages per file">
              {({ id }) => (
                <NumberField
                  id={id}
                  value={chunkSize}
                  min={1}
                  max={Math.max(1, pageCount)}
                  suffix="pages"
                  onValueChange={setChunkSize}
                />
              )}
            </Field>
          )}

          {!hasError && (
            <div className="rounded-lg bg-surface-sunken p-3">
              <p className="text-xs font-medium text-content">
                {preview.fileCount} file{preview.fileCount === 1 ? '' : 's'}, {preview.pageCount}{' '}
                page{preview.pageCount === 1 ? '' : 's'} in total
              </p>
              {preview.detail && (
                <p className="mt-1 font-mono text-2xs text-content-muted">{preview.detail}</p>
              )}
            </div>
          )}

          <p className="text-2xs leading-relaxed text-content-faint">
            Splitting works on the original file. To include the annotations you have added, export
            the document first and split the exported copy.
          </p>

          {progress && <ProgressBar value={progress.done / Math.max(progress.total, 1)} label="Writing files" detail={`${progress.done} / ${progress.total}`} />}
        </div>
      )}
    </Dialog>
  );
}
