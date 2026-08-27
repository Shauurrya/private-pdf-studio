'use client';

import { useState } from 'react';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { CheckCircle2, Layers, Play, XCircle } from 'lucide-react';
import { downloadBlob, formatBytes, readFileBytes, suffixFileName, validatePdfFile } from '@/lib/utils/files';
import { presentationFor } from '@/lib/utils/errors';
import { yieldToMain } from '@/lib/utils/async';
import { mergePdfs, suggestMergedName } from '@/lib/pdf/merger';
import { useUiStore } from '@/store/uiStore';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, RadioCards, TextInput } from '@/components/ui/Fields';
import { ProgressBar } from '@/components/ui/Feedback';
import { DropZone } from '@/components/common/DropZone';
import type { DialogProps } from './DialogHost';

/**
 * Batch processing.
 *
 * Files are handled strictly one at a time, with a yield between them. Running
 * twenty documents concurrently would hold twenty parsed PDFs in memory at once
 * and freeze the tab; sequential processing is slower on paper and the only
 * version that finishes.
 */

type BatchOperation = 'watermark' | 'metadata' | 'merge';

interface FileResult {
  readonly name: string;
  readonly status: 'ok' | 'failed';
  readonly detail: string;
}

export function BatchDialog({ onClose }: DialogProps) {
  const notify = useUiStore((s) => s.notify);

  const [files, setFiles] = useState<File[]>([]);
  const [operation, setOperation] = useState<BatchOperation>('watermark');
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [author, setAuthor] = useState('');
  const [title, setTitle] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<FileResult[]>([]);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (files.length === 0) return;
    setBusy(true);
    setResults([]);
    setProgress({ done: 0, total: files.length });

    try {
      if (operation === 'merge') {
        const inputs: { bytes: Uint8Array; name: string }[] = [];
        for (let i = 0; i < files.length; i++) {
          const file = files[i] as File;
          setProgress({ done: i, total: files.length });
          await validatePdfFile(file);
          inputs.push({ bytes: await readFileBytes(file), name: file.name });
          await yieldToMain();
        }

        const merged = await mergePdfs(inputs, {
          onProgress: (done, total) => setProgress({ done, total }),
        });
        downloadBlob(
          new Blob([merged.bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }),
          suggestMergedName(inputs),
        );
        setResults([
          {
            name: suggestMergedName(inputs),
            status: 'ok',
            detail: `${merged.pageCount} pages from ${inputs.length} files`,
          },
        ]);
      } else {
        const collected: FileResult[] = [];
        for (let i = 0; i < files.length; i++) {
          const file = files[i] as File;
          setProgress({ done: i, total: files.length });

          try {
            await validatePdfFile(file);
            const bytes = await readFileBytes(file);
            const doc = await PDFDocument.load(bytes, {
              updateMetadata: false,
              throwOnInvalidObject: false,
            });

            if (operation === 'watermark') {
              const font = await doc.embedFont(StandardFonts.HelveticaBold);
              for (const page of doc.getPages()) {
                const { width, height } = page.getSize();
                const size = Math.min(width, height) * 0.12;
                const textWidth = font.widthOfTextAtSize(watermarkText, size);
                page.drawText(watermarkText, {
                  x: (width - textWidth * 0.7) / 2,
                  y: height / 2,
                  size,
                  font,
                  color: rgb(0.94, 0.27, 0.27),
                  opacity: 0.18,
                  rotate: degrees(45),
                });
              }
            } else {
              if (title) doc.setTitle(title);
              if (author) doc.setAuthor(author);
              doc.setProducer('Private PDF Studio');
              doc.setModificationDate(new Date());
            }

            const out = await doc.save({ useObjectStreams: true });
            const outName = suffixFileName(file.name, operation === 'watermark' ? '-watermarked' : '-updated');
            downloadBlob(new Blob([out.slice().buffer as ArrayBuffer], { type: 'application/pdf' }), outName);
            collected.push({ name: outName, status: 'ok', detail: formatBytes(out.byteLength) });
          } catch (err) {
            collected.push({
              name: file.name,
              status: 'failed',
              detail: presentationFor(err).title,
            });
          }

          setResults([...collected]);
          // Yielding keeps the progress bar painting and the dialog responsive.
          await yieldToMain();
        }
      }

      setProgress({ done: files.length, total: files.length });
      notify('success', 'Batch complete', 'Each output was saved to your device.');
    } catch (err) {
      const presentation = presentationFor(err);
      notify('error', presentation.title, presentation.description);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={busy ? () => undefined : onClose}
      title="Batch tools"
      description="Apply one operation to several PDFs. Everything runs on this device."
      size="lg"
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Close
          </Button>
          <Button
            variant="primary"
            icon={<Play className="h-4 w-4" />}
            loading={busy}
            disabled={files.length === 0}
            onClick={() => void run()}
          >
            Run on {files.length || 'no'} file{files.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <DropZone onFiles={(chosen) => setFiles((prev) => [...prev, ...chosen])}>
          <div className="px-4 py-6 text-center">
            <Layers className="mx-auto h-7 w-7 text-content-faint" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-content">
              {files.length === 0
                ? 'Drop PDFs here or click to choose'
                : `${files.length} file${files.length === 1 ? '' : 's'} queued`}
            </p>
          </div>
        </DropZone>

        {files.length > 0 && (
          <div className="flex items-center justify-between">
            <p className="truncate text-2xs text-content-muted">
              {files.map((f) => f.name).join(', ')}
            </p>
            <Button size="sm" variant="ghost" onClick={() => setFiles([])} disabled={busy}>
              Clear
            </Button>
          </div>
        )}

        <RadioCards<BatchOperation>
          label="Operation"
          value={operation}
          onChange={setOperation}
          options={[
            {
              value: 'watermark',
              label: 'Add a watermark',
              description: 'Stamps diagonal text across every page of each file.',
            },
            {
              value: 'metadata',
              label: 'Set document properties',
              description: 'Writes the same title and author into every file.',
            },
            {
              value: 'merge',
              label: 'Merge into one PDF',
              description: 'Combines every queued file, in the order listed, into a single document.',
            },
          ]}
        />

        {operation === 'watermark' && (
          <Field label="Watermark text" required>
            {({ id }) => (
              <TextInput id={id} value={watermarkText} onChange={(e) => setWatermarkText(e.currentTarget.value)} />
            )}
          </Field>
        )}

        {operation === 'metadata' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title">
              {({ id }) => <TextInput id={id} value={title} onChange={(e) => setTitle(e.currentTarget.value)} />}
            </Field>
            <Field label="Author">
              {({ id }) => <TextInput id={id} value={author} onChange={(e) => setAuthor(e.currentTarget.value)} />}
            </Field>
          </div>
        )}

        {progress && (
          <ProgressBar
            value={progress.done / Math.max(progress.total, 1)}
            label="Processing"
            detail={`${progress.done} / ${progress.total}`}
          />
        )}

        {results.length > 0 && (
          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg bg-surface-sunken p-2">
            {results.map((result, i) => (
              <li key={`${result.name}-${i}`} className="flex items-center gap-2 text-2xs">
                {result.status === 'ok' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1 truncate text-content">{result.name}</span>
                <span className="shrink-0 text-content-muted">{result.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
