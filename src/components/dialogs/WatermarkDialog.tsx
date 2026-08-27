'use client';

import { useState } from 'react';
import { ImagePlus, Stamp } from 'lucide-react';
import type { FontFamily } from '@/types/objects';
import {
  type ImageWatermark,
  type TextWatermark,
  type WatermarkPosition,
  type WatermarkSettings,
  defaultTextWatermark,
} from '@/types/objects';
import { IMAGE_ACCEPT } from '@/lib/utils/files';
import { presentationFor } from '@/lib/utils/errors';
import { FONT_FAMILY_LABELS } from '@/lib/pdf/fonts';
import { WATERMARK_POSITIONS } from '@/lib/pdf/watermark';
import { importImageFile } from '@/lib/pdf/assetBridge';
import { getAssetObjectUrl } from '@/lib/storage/assets';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { Button, Segmented } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { Checkbox, Field, NumberField, Select, Slider, Switch, TextInput } from '@/components/ui/Fields';
import type { DialogProps } from './DialogHost';

/**
 * Watermarking.
 *
 * The preview is a CSS approximation, not a render of the real output - it is
 * there to make the position, rotation and opacity controls comprehensible, and
 * it is labelled as an approximation rather than presented as a proof.
 */

export function WatermarkDialog({ onClose }: DialogProps) {
  const existing = useDocumentStore((s) => s.watermark);
  const setWatermark = useDocumentStore((s) => s.setWatermark);
  const notify = useUiStore((s) => s.notify);
  const setBusy = useUiStore((s) => s.setBusy);

  const [settings, setSettings] = useState<WatermarkSettings>(
    existing ?? { enabled: true, watermark: defaultTextWatermark(), pageIndices: [], onTop: true },
  );
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  const mark = settings.watermark;
  const type = mark?.type ?? 'text';

  const setMark = (patch: Partial<TextWatermark> | Partial<ImageWatermark>) => {
    setSettings((prev) =>
      prev.watermark ? { ...prev, watermark: { ...prev.watermark, ...patch } as typeof prev.watermark } : prev,
    );
  };

  const chooseImage = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = IMAGE_ACCEPT;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setBusy(`Preparing ${file.name}`);
      try {
        const stored = await importImageFile(file);
        setSettings((prev) => ({
          ...prev,
          watermark: {
            type: 'image',
            assetId: stored.assetId,
            naturalWidth: stored.naturalWidth,
            naturalHeight: stored.naturalHeight,
            scale: 0.35,
            opacity: 0.2,
            rotation: 0,
            position: 'center',
            tile: false,
            tileGap: 48,
          },
        }));
        setImageUrl(await getAssetObjectUrl(stored.assetId));
      } catch (err) {
        const presentation = presentationFor(err);
        notify('error', presentation.title, presentation.description);
      } finally {
        setBusy(null);
      }
    };
    input.click();
  };

  const apply = () => {
    setWatermark(settings.watermark ? settings : null);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Watermark"
      description="Applied to every page when you export."
      size="lg"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              setWatermark(null);
              onClose();
            }}
          >
            Remove watermark
          </Button>
          <Button variant="primary" icon={<Stamp className="h-4 w-4" />} onClick={apply}>
            Apply
          </Button>
        </>
      }
    >
      <div className="grid gap-5 sm:grid-cols-[1fr_auto]">
        <div className="space-y-4">
          <Segmented<'text' | 'image'>
            label="Watermark type"
            value={type}
            onChange={(value) => {
              if (value === 'text') {
                setSettings((prev) => ({ ...prev, watermark: defaultTextWatermark() }));
                setImageUrl(null);
              } else {
                chooseImage();
              }
            }}
            options={[
              { value: 'text', label: 'Text' },
              { value: 'image', label: 'Image' },
            ]}
          />

          {mark?.type === 'text' && (
            <>
              <Field label="Text" required>
                {({ id }) => (
                  <TextInput
                    id={id}
                    value={mark.text}
                    onChange={(event) => setMark({ text: event.currentTarget.value })}
                  />
                )}
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Font">
                  {({ id }) => (
                    <Select
                      id={id}
                      value={mark.fontFamily}
                      options={Object.entries(FONT_FAMILY_LABELS).map(([value, label]) => ({ value, label }))}
                      onChange={(event) => setMark({ fontFamily: event.currentTarget.value as FontFamily })}
                    />
                  )}
                </Field>
                <Field label="Size">
                  {({ id }) => (
                    <NumberField
                      id={id}
                      value={mark.fontSize}
                      min={8}
                      max={288}
                      suffix="pt"
                      onValueChange={(fontSize) => setMark({ fontSize })}
                    />
                  )}
                </Field>
              </div>

              <Checkbox
                label="Bold"
                checked={mark.bold}
                onChange={(event) => setMark({ bold: event.currentTarget.checked })}
              />

              <ColorPicker
                label="Colour"
                value={mark.color}
                onChange={(color) => setMark({ color })}
              />
            </>
          )}

          {mark?.type === 'image' && (
            <div className="space-y-3">
              <Button variant="secondary" icon={<ImagePlus className="h-4 w-4" />} onClick={chooseImage}>
                Choose a different image
              </Button>
              <Slider
                label="Size"
                min={5}
                max={100}
                value={Math.round(mark.scale * 100)}
                onValueChange={(value) => setMark({ scale: value / 100 })}
                format={(value) => `${value}% of page width`}
              />
            </div>
          )}

          {mark && (
            <>
              <Slider
                label="Opacity"
                min={2}
                max={100}
                value={Math.round(mark.opacity * 100)}
                onValueChange={(value) => setMark({ opacity: value / 100 })}
                format={(value) => `${value}%`}
              />

              <Slider
                label="Rotation"
                min={-90}
                max={90}
                value={mark.rotation}
                onValueChange={(rotation) => setMark({ rotation })}
                format={(value) => `${value} deg`}
              />

              <Field label="Position">
                {({ id }) => (
                  <Select
                    id={id}
                    value={mark.position}
                    disabled={mark.tile}
                    options={WATERMARK_POSITIONS.map((p) => ({ value: p.id, label: p.label }))}
                    onChange={(event) => setMark({ position: event.currentTarget.value as WatermarkPosition })}
                  />
                )}
              </Field>

              <Switch
                label="Tile across the page"
                hint="Repeats the mark in a grid. The position setting no longer applies."
                checked={mark.tile}
                onCheckedChange={(tile) => setMark({ tile })}
              />

              {mark.tile && (
                <Slider
                  label="Tile spacing"
                  min={0}
                  max={200}
                  value={mark.tileGap}
                  onValueChange={(tileGap) => setMark({ tileGap })}
                  format={(value) => `${value} pt`}
                />
              )}

              <Switch
                label="Draw over page content"
                hint="Turn off to place the mark behind the text, which keeps the document easier to read."
                checked={settings.onTop}
                onCheckedChange={(onTop) => setSettings((prev) => ({ ...prev, onTop }))}
              />
            </>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-2xs font-medium text-content-muted">Preview</p>
          <div className="relative h-56 w-40 overflow-hidden rounded border border-border bg-white shadow-sm">
            <div className="absolute inset-3 space-y-1.5" aria-hidden="true">
              {Array.from({ length: 9 }, (_, i) => (
                <div key={i} className="h-1 rounded-full bg-slate-200" style={{ width: `${70 + ((i * 13) % 30)}%` }} />
              ))}
            </div>
            {mark && (
              <div
                className="pointer-events-none absolute inset-0 grid place-items-center"
                style={{ opacity: mark.opacity }}
              >
                {mark.type === 'text' ? (
                  <span
                    className="whitespace-nowrap font-bold"
                    style={{
                      color: mark.color,
                      fontSize: Math.max(8, mark.fontSize * 0.22),
                      transform: `rotate(${mark.rotation}deg)`,
                    }}
                  >
                    {mark.text || 'WATERMARK'}
                  </span>
                ) : imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={imageUrl}
                    alt=""
                    style={{ width: `${mark.scale * 100}%`, transform: `rotate(${mark.rotation}deg)` }}
                  />
                ) : (
                  <span className="text-2xs text-slate-400">No image chosen</span>
                )}
              </div>
            )}
          </div>
          <p className="w-40 text-2xs leading-relaxed text-content-faint">
            An approximation of placement and opacity, not a render of the exported file.
          </p>
        </div>
      </div>
    </Dialog>
  );
}
