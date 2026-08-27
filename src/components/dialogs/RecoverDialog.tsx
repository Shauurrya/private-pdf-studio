'use client';

import { useState } from 'react';
import { History } from 'lucide-react';
import type { SessionSnapshot } from '@/lib/storage/recovery';
import { deleteSnapshot, getSourceBlob } from '@/lib/storage/recovery';
import { openPdfSource } from '@/lib/pdf/loader';
import { presentationFor } from '@/lib/utils/errors';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { InfoRow } from '@/components/ui/Feedback';
import type { PayloadDialogProps } from './DialogHost';

/**
 * Crash recovery.
 *
 * Restoring the annotations is only half the job: the pages have to render
 * again, which means the source PDFs stashed at open time must be reloaded into
 * pdf.js. When one of those is missing - a different browser profile, or local
 * data cleared in between - the dialog says so explicitly rather than restoring
 * a document whose pages are all blank.
 */

function isSnapshot(value: unknown): value is SessionSnapshot {
  return (
    typeof value === 'object' &&
    value !== null &&
    'sessionId' in value &&
    'pages' in value &&
    Array.isArray((value as SessionSnapshot).pages)
  );
}

export function RecoverDialog({ onClose, payload }: PayloadDialogProps) {
  const restoreSnapshot = useDocumentStore((s) => s.restoreSnapshot);
  const notify = useUiStore((s) => s.notify);
  const setBusy = useUiStore((s) => s.setBusy);
  const [busy, setLocalBusy] = useState(false);

  if (!isSnapshot(payload)) return null;
  const snapshot = payload;

  const recover = async () => {
    setLocalBusy(true);
    setBusy('Restoring your session');

    const missing: string[] = [];
    try {
      for (const source of snapshot.sources) {
        const stored = await getSourceBlob(source.id);
        if (!stored) {
          missing.push(source.name);
          continue;
        }
        const bytes = new Uint8Array(await stored.blob.arrayBuffer());
        await openPdfSource(bytes, stored.fileName);
      }

      restoreSnapshot(snapshot, {
        sessionId: snapshot.sessionId,
        documentName: snapshot.documentName,
      });

      if (missing.length > 0) {
        notify(
          'warning',
          'Partly recovered',
          `Your annotations were restored, but the original file${missing.length === 1 ? '' : 's'} ${missing.join(', ')} could not be found, so those pages cannot be rendered or exported. Re-open the file to continue.`,
        );
      } else {
        notify('success', 'Session recovered', 'Your document and annotations are back.');
      }
      onClose();
    } catch (err) {
      const presentation = presentationFor(err);
      notify('error', presentation.title, presentation.description);
    } finally {
      setLocalBusy(false);
      setBusy(null);
    }
  };

  const discard = async () => {
    await deleteSnapshot(snapshot.sessionId).catch(() => undefined);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Recover previous session?"
      description="An unsaved editing session was found on this device."
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={() => void discard()} disabled={busy}>
            Discard
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Start new
          </Button>
          <Button
            variant="primary"
            icon={<History className="h-4 w-4" />}
            loading={busy}
            onClick={() => void recover()}
          >
            Recover
          </Button>
        </>
      }
    >
      <dl className="divide-y divide-border-subtle">
        <InfoRow label="Document" value={snapshot.documentName} />
        <InfoRow label="Pages" value={snapshot.pages.length} mono />
        <InfoRow label="Annotations" value={snapshot.objects.length} mono />
        <InfoRow label="Source files" value={snapshot.sources.length} mono />
        <InfoRow label="Last saved" value={new Date(snapshot.updatedAt).toLocaleString()} />
      </dl>

      <p className="mt-3 text-2xs leading-relaxed text-content-faint">
        This snapshot was stored in your browser, not uploaded. Discarding deletes it from this
        device.
      </p>
    </Dialog>
  );
}
