'use client';

import { useEffect, useState } from 'react';
import { verifyWorkerAvailable } from '@/lib/pdf/pdfjs';
import { detectCapabilities } from '@/lib/utils/platform';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Badge, InfoRow } from '@/components/ui/Feedback';
import type { DialogProps } from './DialogHost';

/**
 * About.
 *
 * Reports the *actual* runtime state rather than a hardcoded version string:
 * whether the pdf.js worker resolved, and which browser capabilities are
 * present. A worker that failed to load is the single most common way a fresh
 * deployment breaks, so surfacing it here makes it diagnosable without a
 * console.
 */
export function AboutDialog({ onClose }: DialogProps) {
  const [worker, setWorker] = useState<{ ok: boolean; detail: string } | null>(null);
  const [capabilities] = useState(() => detectCapabilities());

  useEffect(() => {
    void verifyWorkerAvailable().then(setWorker);
  }, []);

  return (
    <Dialog
      open
      onClose={onClose}
      title="Private PDF Studio"
      description="Edit privately. Process locally."
      footer={
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-content-muted">
          A PDF editor that runs entirely in your browser. Open, reorder, annotate, sign, fill,
          redact and export without a server touching your documents.
        </p>

        <section>
          <h3 className="mb-1 text-2xs font-semibold uppercase tracking-wide text-content-faint">
            Runtime
          </h3>
          <dl className="divide-y divide-border-subtle">
            <InfoRow
              label="PDF engine"
              value={
                worker === null ? (
                  'Checking...'
                ) : worker.ok ? (
                  <span className="inline-flex items-center gap-1.5">
                    {worker.detail}
                    <Badge tone="success">worker ready</Badge>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <Badge tone="danger">worker unavailable</Badge>
                  </span>
                )
              }
            />
            {worker && !worker.ok && (
              <InfoRow label="Reason" value={worker.detail} mono />
            )}
            <InfoRow label="Renderer" value="pdf.js" />
            <InfoRow label="Writer" value="pdf-lib" />
          </dl>
        </section>

        <section>
          <h3 className="mb-1 text-2xs font-semibold uppercase tracking-wide text-content-faint">
            Browser capabilities
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['Web Workers', capabilities.workers],
                ['OffscreenCanvas', capabilities.offscreenCanvas],
                ['IndexedDB', capabilities.indexedDb],
                ['ImageBitmap', capabilities.createImageBitmap],
                ['Service Worker', capabilities.serviceWorker],
                ['File System Access', capabilities.fileSystemAccess],
                ['Web Share', capabilities.webShare],
              ] as const
            ).map(([label, present]) => (
              <Badge key={label} tone={present ? 'success' : 'neutral'}>
                {label}
                {present ? '' : ' - not available'}
              </Badge>
            ))}
          </div>
          <p className="mt-2 text-2xs leading-relaxed text-content-faint">
            Missing capabilities degrade gracefully. Without IndexedDB, autosave and saved
            signatures are unavailable; everything else still works.
          </p>
        </section>

        <p className="text-2xs leading-relaxed text-content-faint">
          Open source. See the README for the architecture, the privacy model and the documented
          limitations - including exactly what each redaction mode does and does not guarantee.
        </p>
      </div>
    </Dialog>
  );
}
