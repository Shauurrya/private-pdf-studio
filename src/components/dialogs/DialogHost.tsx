'use client';

import { useUiStore } from '@/store/uiStore';
import { AboutDialog } from './AboutDialog';
import { BatchDialog } from './BatchDialog';
import { ExportDialog } from './ExportDialog';
import { InsertPageDialog } from './InsertPageDialog';
import { MergeDialog } from './MergeDialog';
import { MetadataDialog } from './MetadataDialog';
import { PasswordDialog } from './PasswordDialog';
import { PrivacyDialog } from './PrivacyDialog';
import { RecoverDialog } from './RecoverDialog';
import { ShortcutsDialog } from './ShortcutsDialog';
import { SignatureDialog } from './SignatureDialog';
import { SplitDialog } from './SplitDialog';
import { WatermarkDialog } from './WatermarkDialog';

/**
 * Renders whichever dialog the UI store currently names.
 *
 * One dialog at a time, by construction: the store holds a single `dialog` id
 * rather than a set of open flags, which removes the possibility of two modals
 * fighting over the focus trap.
 */
export function DialogHost() {
  const dialog = useUiStore((s) => s.dialog);
  const payload = useUiStore((s) => s.dialogPayload);
  const close = useUiStore((s) => s.closeDialog);

  switch (dialog) {
    case 'export':
      return <ExportDialog onClose={close} />;
    case 'merge':
      return <MergeDialog onClose={close} />;
    case 'split':
      return <SplitDialog onClose={close} payload={payload} />;
    case 'metadata':
      return <MetadataDialog onClose={close} />;
    case 'watermark':
      return <WatermarkDialog onClose={close} />;
    case 'insert-page':
      return <InsertPageDialog onClose={close} payload={payload} />;
    case 'signature':
      return <SignatureDialog onClose={close} />;
    case 'shortcuts':
      return <ShortcutsDialog onClose={close} />;
    case 'privacy':
      return <PrivacyDialog onClose={close} />;
    case 'recover':
      return <RecoverDialog onClose={close} payload={payload} />;
    case 'batch':
      return <BatchDialog onClose={close} />;
    case 'password':
      return <PasswordDialog onClose={close} payload={payload} />;
    case 'about':
      return <AboutDialog onClose={close} />;
    case null:
    default:
      return null;
  }
}

/** Shared prop shape for every dialog in this folder. */
export interface DialogProps {
  readonly onClose: () => void;
}

export interface PayloadDialogProps extends DialogProps {
  readonly payload: unknown;
}
