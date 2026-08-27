'use client';

import { useState } from 'react';
import { KeyRound, Lock } from 'lucide-react';
import { usePdfSession } from '@/hooks/usePdfSession';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, TextInput } from '@/components/ui/Fields';
import type { PayloadDialogProps } from './DialogHost';

/**
 * Password prompt for an encrypted PDF.
 *
 * The password is held in a local state variable for exactly as long as the
 * unlock attempt takes. It is never written to storage, never put in the URL,
 * and never logged - and the dialog tells the user that, because "type your
 * password into this web page" is a reasonable thing to hesitate over.
 */

interface PasswordPayload {
  readonly files?: readonly File[];
  readonly append?: boolean;
  readonly retry?: boolean;
}

export function PasswordDialog({ onClose, payload }: PayloadDialogProps) {
  const data = (payload ?? {}) as PasswordPayload;
  const files = data.files ?? [];
  const { openFiles } = usePdfSession();

  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (files.length === 0 || password.length === 0) return;
    setBusy(true);
    const ok = await openFiles(files, {
      password,
      ...(data.append === true ? { append: true } : {}),
    });
    setBusy(false);
    // A wrong password re-opens this dialog with `retry` set, so closing here
    // only happens on success.
    if (ok) onClose();
  };

  const fileName = files[0]?.name ?? 'this document';

  return (
    <Dialog
      open
      onClose={onClose}
      title="This PDF is password protected"
      size="sm"
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={<KeyRound className="h-4 w-4" />}
            loading={busy}
            disabled={password.length === 0}
            onClick={() => void submit()}
          >
            Unlock
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="space-y-3"
      >
        <p className="text-sm text-content-muted">
          Enter the open password for <span className="font-medium text-content">{fileName}</span>.
        </p>

        <Field
          label="Password"
          error={data.retry === true ? 'That password did not unlock the document.' : null}
        >
          {({ id, describedBy }) => (
            <TextInput
              id={id}
              aria-describedby={describedBy}
              type="password"
              autoFocus
              autoComplete="off"
              value={password}
              onChange={(event) => setPassword(event.currentTarget.value)}
            />
          )}
        </Field>

        <p className="flex gap-2 rounded-lg bg-surface-sunken p-2.5 text-2xs leading-relaxed text-content-muted">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          The password is used here in your browser to decrypt the file and is not stored, sent
          anywhere, or included in anything you export.
        </p>
      </form>
    </Dialog>
  );
}
