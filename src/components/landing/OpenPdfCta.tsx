'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DropZone } from '@/components/common/DropZone';
import { setPendingFiles } from './openHandoff';

/**
 * The landing page's primary call to action.
 *
 * It does not open anything itself: the PDF pipeline lives in the editor, and
 * duplicating even part of it here would mean two code paths that can disagree
 * about what a valid document is. This picks files, parks them in the handoff
 * module and navigates; `EditorShell` drains the handoff on mount.
 */
export function OpenPdfCta() {
  const router = useRouter();
  const [handing, setHanding] = useState<number>(0);

  const onFiles = useCallback(
    (files: File[]) => {
      setPendingFiles(files);
      setHanding(files.length);
      router.push('/editor');
    },
    [router],
  );

  return (
    <div className="w-full">
      <DropZone
        onFiles={onFiles}
        disabled={handing > 0}
        label="Drop PDF files here, or browse for them, to open them in the editor"
        title="Drop a PDF here"
        description="Or choose one from your device. It is read in this browser tab and never uploaded."
        browseLabel="Open PDF"
        className="bg-surface"
      />
      <p aria-live="polite" className="mt-2 min-h-[1rem] text-center text-xs text-content-muted">
        {handing > 0
          ? `Opening ${handing === 1 ? '1 file' : `${handing} files`} in the editor...`
          : ''}
      </p>
    </div>
  );
}
