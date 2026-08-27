'use client';

import { useState } from 'react';
import { Eraser } from 'lucide-react';
import { type PdfMetadata, emptyMetadata } from '@/types/document';
import { summarizeMetadata } from '@/lib/pdf/metadata';
import { useDocumentStore } from '@/store/documentStore';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Field, TextArea, TextInput } from '@/components/ui/Fields';
import { InfoRow } from '@/components/ui/Feedback';
import type { DialogProps } from './DialogHost';

/**
 * Document properties.
 *
 * The "remove everything" action lists exactly what it will discard and is just
 * as explicit about what it cannot reach. A privacy feature that overstates its
 * scope is worse than none, because the user stops looking.
 */

export function MetadataDialog({ onClose }: DialogProps) {
  const metadata = useDocumentStore((s) => s.metadata);
  const setMetadata = useDocumentStore((s) => s.setMetadata);

  const [draft, setDraft] = useState<PdfMetadata>(metadata ?? emptyMetadata());
  const [confirming, setConfirming] = useState(false);

  const rows = summarizeMetadata(draft);

  const set = <K extends keyof PdfMetadata>(key: K, value: PdfMetadata[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const save = () => {
    setMetadata(draft);
    onClose();
  };

  return (
    <>
      <Dialog
        open={!confirming}
        onClose={onClose}
        title="Document properties"
        description="Written into the PDF when you export."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save}>
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Title">
            {({ id }) => (
              <TextInput id={id} value={draft.title} onChange={(e) => set('title', e.currentTarget.value)} />
            )}
          </Field>
          <Field label="Author">
            {({ id }) => (
              <TextInput id={id} value={draft.author} onChange={(e) => set('author', e.currentTarget.value)} />
            )}
          </Field>
          <Field label="Subject">
            {({ id }) => (
              <TextArea id={id} rows={2} value={draft.subject} onChange={(e) => set('subject', e.currentTarget.value)} />
            )}
          </Field>
          <Field label="Keywords" hint="Separate with commas.">
            {({ id, describedBy }) => (
              <TextInput
                id={id}
                aria-describedby={describedBy}
                value={draft.keywords}
                onChange={(e) => set('keywords', e.currentTarget.value)}
              />
            )}
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Creator">
              {({ id }) => (
                <TextInput id={id} value={draft.creator} onChange={(e) => set('creator', e.currentTarget.value)} />
              )}
            </Field>
            <Field label="Producer">
              {({ id }) => (
                <TextInput id={id} value={draft.producer} onChange={(e) => set('producer', e.currentTarget.value)} />
              )}
            </Field>
          </div>

          <dl className="divide-y divide-border-subtle rounded-lg bg-surface-sunken px-3 py-1">
            <InfoRow
              label="Created"
              value={draft.creationDate ? new Date(draft.creationDate).toLocaleString() : 'Not recorded'}
            />
            <InfoRow
              label="Modified"
              value={
                draft.modificationDate ? new Date(draft.modificationDate).toLocaleString() : 'Not recorded'
              }
            />
          </dl>

          <div className="rounded-lg border border-border p-3">
            <p className="text-xs font-medium text-content">Remove all metadata</p>
            <p className="mt-1 text-2xs leading-relaxed text-content-muted">
              {rows.length > 0
                ? `Clears ${rows.map((r) => r.label).join(', ')} and the XMP packet.`
                : 'This document currently has no metadata fields set.'}
            </p>
            <Button
              size="sm"
              variant="secondary"
              className="mt-2"
              icon={<Eraser className="h-3.5 w-3.5" />}
              onClick={() => setConfirming(true)}
            >
              Remove metadata
            </Button>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirming}
        title="Remove all metadata?"
        destructive
        confirmLabel="Remove"
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setDraft(emptyMetadata());
          setMetadata(emptyMetadata());
          setConfirming(false);
        }}
        message={
          <div className="space-y-2">
            <p>
              The document Info fields and the XMP metadata stream will be dropped from the
              exported file.
            </p>
            <p className="text-xs">
              This does not remove metadata embedded inside images on the pages (EXIF in a photo,
              for instance), nor text on a page that happens to identify the author. Only
              document-level metadata is affected.
            </p>
          </div>
        }
      />
    </>
  );
}
