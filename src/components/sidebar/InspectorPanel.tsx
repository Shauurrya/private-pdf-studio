'use client';

import { useEffect, useMemo, useState } from 'react';
import { FileText, ShieldCheck, Tags } from 'lucide-react';
import { formatBytes } from '@/lib/utils/files';
import { readHeapEstimate } from '@/lib/utils/platform';
import { canvasBytes } from '@/lib/pdf/renderer';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { useDevicePixelRatio } from '@/hooks/useElementSize';
import { Button } from '@/components/ui/Button';
import { InfoRow } from '@/components/ui/Feedback';

/**
 * Document properties.
 *
 * Every figure here is either read from the document or clearly labelled as an
 * estimate. The memory numbers in particular are approximations - the browser
 * exposes no exact per-tab accounting - and saying so is better than printing a
 * precise-looking number that is not.
 */

export function InspectorPanel() {
  const sources = useDocumentStore((s) => s.sources);
  const pages = useDocumentStore((s) => s.pages);
  const objects = useDocumentStore((s) => s.objects);
  const metadata = useDocumentStore((s) => s.metadata);
  const formFields = useDocumentStore((s) => s.formFields);
  const textLayers = useDocumentStore((s) => s.textLayers);
  const documentName = useDocumentStore((s) => s.documentName);

  const zoom = useUiStore((s) => s.view.zoom);
  const openDialog = useUiStore((s) => s.openDialog);
  const dpr = useDevicePixelRatio(2);

  const [heap, setHeap] = useState<{ usedBytes: number; limitBytes: number } | null>(null);

  // Sampled rather than watched: a continuous readout would be noise, and the
  // figure only matters when someone goes looking for it.
  useEffect(() => {
    setHeap(readHeapEstimate());
    const timer = setInterval(() => setHeap(readHeapEstimate()), 4000);
    return () => clearInterval(timer);
  }, []);

  const uniqueSizes = useMemo(() => {
    const counts = new Map<string, { widthPt: number; heightPt: number; count: number }>();
    for (const page of pages) {
      const width = Math.round(page.baseSize.width);
      const height = Math.round(page.baseSize.height);
      const key = `${width}x${height}`;
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, { widthPt: width, heightPt: height, count: 1 });
    }
    return [...counts.values()].sort((a, b) => b.count - a.count);
  }, [pages]);

  const totalBytes = sources.reduce((sum, source) => sum + source.byteLength, 0);

  // Only mounted pages hold a canvas; the viewer keeps roughly three screens'
  // worth. This is an order-of-magnitude figure, and labelled as one.
  const estimatedCanvas = useMemo(() => {
    const sample = pages[0];
    if (!sample) return 0;
    const scale = (zoom * 96) / 72;
    return canvasBytes(sample.baseSize.width * scale * dpr, sample.baseSize.height * scale * dpr) * 3;
  }, [pages, zoom, dpr]);

  const scannedPages = useMemo(
    () => [...textLayers.values()].filter((layer) => layer.isEmpty).length,
    [textLayers],
  );

  const hasTextLayer =
    textLayers.size === 0 ? null : textLayers.size > scannedPages;

  if (pages.length === 0) return null;

  return (
    <div className="scrollbar-slim h-full overflow-y-auto p-3">
      <Section title="Document" icon={<FileText className="h-3.5 w-3.5" aria-hidden="true" />}>
        <InfoRow label="Filename" value={documentName} />
        <InfoRow label="Pages" value={pages.length} mono />
        <InfoRow label="Source files" value={sources.length} mono />
        <InfoRow label="Total input size" value={formatBytes(totalBytes)} mono />
        <InfoRow label="PDF version" value={sources[0]?.pdfVersion ?? 'Unknown'} mono />
        <InfoRow
          label="Encrypted"
          value={sources.some((s) => s.wasEncrypted) ? 'Yes (opened with a password)' : 'No'}
        />
      </Section>

      <Section title="Pages" icon={<Tags className="h-3.5 w-3.5" aria-hidden="true" />}>
        {uniqueSizes.map((size) => (
          <InfoRow
            key={`${size.widthPt}x${size.heightPt}`}
            label={`${size.count} page${size.count === 1 ? '' : 's'}`}
            value={`${size.widthPt} x ${size.heightPt} pt (${ptToMm(size.widthPt)} x ${ptToMm(size.heightPt)} mm)`}
            mono
          />
        ))}
        <InfoRow label="Annotations added" value={objects.length} mono />
        <InfoRow label="Form fields" value={formFields.length} mono />
        <InfoRow
          label="Text layer"
          value={
            hasTextLayer === null
              ? 'Not scanned yet'
              : hasTextLayer
                ? scannedPages > 0
                  ? `Present (${scannedPages} page${scannedPages === 1 ? '' : 's'} look scanned)`
                  : 'Present'
                : 'None found - looks scanned'
          }
        />
      </Section>

      <Section title="Memory (estimates)" icon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}>
        <InfoRow label="Rendered pages" value={`~${formatBytes(estimatedCanvas)}`} mono />
        {heap ? (
          <>
            <InfoRow label="JS heap in use" value={`~${formatBytes(heap.usedBytes)}`} mono />
            <InfoRow label="Heap limit" value={`~${formatBytes(heap.limitBytes)}`} mono />
          </>
        ) : (
          <p className="py-1.5 text-2xs text-content-faint">
            This browser does not expose heap usage, so only the canvas estimate is shown.
          </p>
        )}
        <p className="mt-1 text-2xs leading-relaxed text-content-faint">
          Approximate figures. Browsers do not report exact per-tab memory, and the canvas estimate
          assumes about three pages are held at the current zoom.
        </p>
      </Section>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => openDialog('metadata')}>
          Document properties
        </Button>
        <Button size="sm" variant="ghost" onClick={() => openDialog('privacy')}>
          Privacy and local data
        </Button>
      </div>

      {metadata && (metadata.title || metadata.author) && (
        <Section title="Metadata" icon={<Tags className="h-3.5 w-3.5" aria-hidden="true" />}>
          {metadata.title && <InfoRow label="Title" value={metadata.title} />}
          {metadata.author && <InfoRow label="Author" value={metadata.author} />}
          {metadata.creator && <InfoRow label="Creator" value={metadata.creator} />}
          {metadata.producer && <InfoRow label="Producer" value={metadata.producer} />}
        </Section>
      )}
    </div>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-4">
      <h3 className="mb-1 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wide text-content-faint">
        {icon}
        {title}
      </h3>
      <dl className="divide-y divide-border-subtle">{children}</dl>
    </section>
  );
}

/** 1 pt = 1/72 inch = 25.4/72 mm. */
function ptToMm(pt: number): number {
  return Math.round((pt * 25.4) / 72);
}
