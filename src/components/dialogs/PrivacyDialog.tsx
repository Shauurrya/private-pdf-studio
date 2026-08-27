'use client';

import { useEffect, useState } from 'react';
import { Cpu, HardDrive, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { formatBytes } from '@/lib/utils/files';
import { type LocalStorageUsage, clearAllLocalData, estimateUsage, isStorageAvailable } from '@/lib/storage/db';
import { useAutosave } from '@/hooks/useAutosave';
import { useUiStore } from '@/store/uiStore';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Switch } from '@/components/ui/Fields';
import type { DialogProps } from './DialogHost';

/**
 * The privacy panel.
 *
 * Every claim here is one the code actually delivers. In particular it says
 * "this application does not upload your PDFs" rather than "your PDFs cannot
 * leave your device" - the second would be a claim about the user's browser and
 * operating system, which this app is in no position to make.
 */

const CLAIMS = [
  {
    icon: Cpu,
    title: 'Local processing',
    body: 'Your PDF is parsed, rendered and rewritten by code running in this browser tab. Opening, editing and exporting involve no server.',
  },
  {
    icon: ShieldCheck,
    title: 'No upload',
    body: 'This application sends no part of your document anywhere. It has no backend, no analytics and no telemetry, and its content security policy permits network requests only to its own origin.',
  },
  {
    icon: UserX,
    title: 'No account required',
    body: 'There is nothing to sign up for and no identity attached to your work.',
  },
  {
    icon: HardDrive,
    title: 'Local storage',
    body: 'Recovery snapshots, saved signatures, placed images and your preferences are kept in this browser so a crash or a reload does not lose your work. They stay on this device and you can erase them below.',
  },
] as const;

export function PrivacyDialog({ onClose }: DialogProps) {
  const [usage, setUsage] = useState<LocalStorageUsage | null>(null);
  const [available, setAvailable] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const { enabled: autosaveEnabled, setEnabled: setAutosaveEnabled } = useAutosave();
  const notify = useUiStore((s) => s.notify);

  useEffect(() => {
    setAvailable(isStorageAvailable());
    void estimateUsage()
      .then(setUsage)
      .catch(() => setUsage(null));
  }, []);

  const clear = async () => {
    setConfirming(false);
    try {
      await clearAllLocalData();
      notify('success', 'Local data cleared', 'Recovery snapshots, signatures and preferences were erased.');
      setUsage(await estimateUsage().catch(() => null));
    } catch {
      notify('error', 'Could not clear local data', 'Your browser refused the request.');
    }
  };

  return (
    <>
      <Dialog
        open={!confirming}
        onClose={onClose}
        title="Privacy"
        description="Edit privately. Process locally."
        size="lg"
        footer={
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        }
      >
        <div className="space-y-4">
          <ul className="space-y-3">
            {CLAIMS.map((claim) => (
              <li key={claim.title} className="flex gap-3">
                <claim.icon className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium text-content">{claim.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-content-muted">{claim.body}</p>
                </div>
              </li>
            ))}
          </ul>

          <div className="rounded-lg border border-border p-3">
            <Switch
              label="Autosave for crash recovery"
              hint="Keeps a local snapshot of your edits so a crashed tab can be recovered. Turning this off also deletes any snapshots already stored."
              checked={autosaveEnabled}
              onCheckedChange={setAutosaveEnabled}
            />
          </div>

          <div className="rounded-lg border border-border p-3">
            <p className="text-sm font-medium text-content">Local data</p>
            {!available ? (
              <p className="mt-1 text-xs text-content-muted">
                This browser is blocking local storage, which private browsing windows commonly do.
                Nothing is being stored, and autosave is unavailable.
              </p>
            ) : usage ? (
              <p className="mt-1 text-xs text-content-muted">
                Using about {formatBytes(usage.usageBytes)}
                {usage.quotaBytes > 0 && ` of roughly ${formatBytes(usage.quotaBytes)} available`}.
                {usage.persisted && ' This origin has been granted persistent storage.'}
              </p>
            ) : (
              <p className="mt-1 text-xs text-content-muted">
                This browser does not report storage usage.
              </p>
            )}
            <Button
              size="sm"
              variant="secondary"
              className="mt-2"
              icon={<Trash2 className="h-3.5 w-3.5" />}
              onClick={() => setConfirming(true)}
            >
              Clear local data
            </Button>
          </div>

          <details className="rounded-lg bg-surface-sunken p-3">
            <summary className="cursor-pointer text-xs font-medium text-content">
              What this does not protect against
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-2xs leading-relaxed text-content-muted">
              <li>A malicious browser extension, which can read any page you open.</li>
              <li>A compromised device or operating system.</li>
              <li>Anything you choose to share after exporting.</li>
              <li>
                A &quot;cover&quot; redaction, which hides content visually but leaves the text in
                the file. Use permanent redaction when removal matters.
              </li>
            </ul>
          </details>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirming}
        title="Clear all local data?"
        destructive
        confirmLabel="Clear everything"
        onCancel={() => setConfirming(false)}
        onConfirm={() => void clear()}
        message={
          <div className="space-y-2">
            <p>This permanently erases, from this browser:</p>
            <ul className="list-disc space-y-0.5 pl-4 text-xs">
              <li>crash-recovery snapshots and their stored source PDFs</li>
              <li>saved signatures</li>
              <li>the recent documents list and its thumbnails</li>
              <li>images you have placed in documents</li>
              <li>your preferences, including theme and tool settings</li>
            </ul>
            <p className="text-xs">
              The document you currently have open is not affected, and no file on your disk is
              touched.
            </p>
          </div>
        }
      />
    </>
  );
}
