'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import SignatureCanvas from 'react-signature-canvas';
import { Check, Eraser, Trash2, Undo2 } from 'lucide-react';
import type { StoredSignature } from '@/lib/storage/db';
import { presentationFor } from '@/lib/utils/errors';
import { COLOR_SWATCHES } from '@/lib/utils/color';
import { storeDecodedImage } from '@/lib/pdf/assetBridge';
import { trimTransparentEdges } from '@/lib/pdf/images';
import { createSignatureObject } from '@/lib/editor/factories';
import { deleteSignature, listSignatures, saveSignature, touchSignature } from '@/lib/storage/signatures';
import { releaseAsset } from '@/lib/storage/assets';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { Button, IconButton } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { Checkbox, Slider } from '@/components/ui/Fields';
import type { DialogProps } from './DialogHost';

/**
 * Draw and place a signature.
 *
 * The drawn PNG is trimmed of its transparent margins before it is stored,
 * because a signature pad is a wide canvas and the ink usually occupies a small
 * part of it. Without trimming, the placed object would carry a large invisible
 * bounding box that is awkward to position and resize.
 *
 * Saved signatures live in IndexedDB on this device only. Nothing is uploaded,
 * and the dialog says so rather than leaving the user to assume it.
 */

export function SignatureDialog({ onClose }: DialogProps) {
  const padRef = useRef<SignatureCanvas>(null);
  const [color, setColor] = useState('#1e3a8a');
  const [strokeWidth, setStrokeWidth] = useState(2.5);
  const [remember, setRemember] = useState(true);
  const [isEmpty, setIsEmpty] = useState(true);
  const [saved, setSaved] = useState<StoredSignature[]>([]);
  const [busy, setBusy] = useState(false);

  const pages = useDocumentStore((s) => s.pages);
  const addObject = useDocumentStore((s) => s.addObject);
  const currentPageIndex = useUiStore((s) => s.view.currentPageIndex);
  const selectObjects = useUiStore((s) => s.selectObjects);
  const setTool = useUiStore((s) => s.setTool);
  const notify = useUiStore((s) => s.notify);

  const refreshSaved = useCallback(() => {
    void listSignatures()
      .then(setSaved)
      .catch(() => setSaved([]));
  }, []);

  useEffect(refreshSaved, [refreshSaved]);

  const place = useCallback(
    async (bytes: Uint8Array, width: number, height: number, inkColor: string) => {
      const page = pages[currentPageIndex] ?? pages[0];
      if (!page) {
        notify('error', 'No page to sign', 'Open a PDF first.');
        return;
      }

      const stored = await storeDecodedImage({
        bytes,
        mimeType: 'image/png',
        naturalWidth: width,
        naturalHeight: height,
        converted: false,
      });

      const object = createSignatureObject(page.id, stored, page.baseSize, inkColor);
      addObject(object);
      selectObjects([object.id], 'replace');
      setTool('select');
      // The object holds the reference now, so the import-time pin can go.
      await releaseAsset(stored.assetId);
    },
    [pages, currentPageIndex, addObject, selectObjects, setTool, notify],
  );

  const onUseDrawn = async () => {
    const pad = padRef.current;
    if (!pad || pad.isEmpty()) return;

    setBusy(true);
    try {
      const dataUrl = pad.toDataURL('image/png');
      const raw = dataUrlToBytes(dataUrl);
      const trimmed = await trimTransparentEdges(raw);

      if (remember) {
        await saveSignature({
          blob: new Blob([trimmed.bytes.slice().buffer as ArrayBuffer], { type: 'image/png' }),
          name: `Signature ${new Date().toLocaleDateString()}`,
          width: trimmed.naturalWidth,
          height: trimmed.naturalHeight,
        }).catch(() => undefined);
      }

      await place(trimmed.bytes, trimmed.naturalWidth, trimmed.naturalHeight, color);
      onClose();
    } catch (err) {
      const presentation = presentationFor(err);
      notify('error', presentation.title, presentation.description);
    } finally {
      setBusy(false);
    }
  };

  const onUseSaved = async (signature: StoredSignature) => {
    setBusy(true);
    try {
      const bytes = new Uint8Array(await signature.blob.arrayBuffer());
      await place(bytes, signature.width, signature.height, color);
      await touchSignature(signature.id).catch(() => undefined);
      onClose();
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
      onClose={onClose}
      title="Signature"
      description="Drawn and stored on this device. Signatures are never uploaded."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={<Check className="h-4 w-4" />}
            loading={busy}
            disabled={isEmpty}
            onClick={() => void onUseDrawn()}
          >
            Place signature
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="checkerboard overflow-hidden rounded-lg border border-border">
          <SignatureCanvas
            ref={padRef}
            penColor={color}
            minWidth={strokeWidth * 0.5}
            maxWidth={strokeWidth * 1.5}
            onEnd={() => setIsEmpty(padRef.current?.isEmpty() ?? true)}
            canvasProps={{
              className: 'w-full touch-none-safe',
              height: 200,
              width: 700,
              style: { width: '100%', height: '200px' },
              'aria-label': 'Draw your signature here',
            }}
          />
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <ColorPicker
            label="Ink colour"
            value={color}
            onChange={setColor}
            swatches={COLOR_SWATCHES.slice(0, 8)}
            className="min-w-[12rem]"
          />

          <Slider
            label="Pen thickness"
            min={1}
            max={6}
            step={0.5}
            value={strokeWidth}
            onValueChange={setStrokeWidth}
            className="w-40"
          />

          <div className="ml-auto flex gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              icon={<Undo2 className="h-3.5 w-3.5" />}
              onClick={() => {
                const pad = padRef.current;
                if (!pad) return;
                // The library exposes the stroke list, so undo is a real
                // per-stroke undo rather than a full clear.
                const data = pad.toData();
                data.pop();
                pad.fromData(data);
                setIsEmpty(pad.isEmpty());
              }}
            >
              Undo stroke
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<Eraser className="h-3.5 w-3.5" />}
              onClick={() => {
                padRef.current?.clear();
                setIsEmpty(true);
              }}
            >
              Clear
            </Button>
          </div>
        </div>

        <Checkbox
          label="Save this signature on this device"
          hint="Stored in your browser only, so you can reuse it later. Clear it any time from the privacy panel."
          checked={remember}
          onChange={(event) => setRemember(event.currentTarget.checked)}
        />

        {saved.length > 0 && (
          <div>
            <h3 className="mb-2 text-xs font-medium text-content-muted">Saved signatures</h3>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {saved.map((signature) => (
                <SavedSignature
                  key={signature.id}
                  signature={signature}
                  onUse={() => void onUseSaved(signature)}
                  onDelete={() => {
                    void deleteSignature(signature.id).then(refreshSaved);
                  }}
                />
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function SavedSignature({
  signature,
  onUse,
  onDelete,
}: {
  signature: StoredSignature;
  onUse: () => void;
  onDelete: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);

  // A local URL per card, revoked on unmount - these are not in the shared
  // asset cache because a saved signature is not a placed asset.
  useEffect(() => {
    const objectUrl = URL.createObjectURL(signature.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [signature.blob]);

  return (
    <li className="group relative">
      <button
        type="button"
        onClick={onUse}
        className="checkerboard flex h-16 w-full items-center justify-center rounded-lg border border-border p-1 transition-colors hover:border-accent"
        aria-label={`Use ${signature.name}`}
      >
        {url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" className="max-h-full max-w-full object-contain" />
        )}
      </button>
      <div className="absolute right-1 top-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        <IconButton
          label={`Delete ${signature.name}`}
          icon={<Trash2 className="h-3 w-3" />}
          size="sm"
          className="bg-surface-overlay text-danger shadow-sm"
          onClick={onDelete}
        />
      </div>
    </li>
  );
}

/** Decodes a base64 data URL into bytes without a network round-trip. */
function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
