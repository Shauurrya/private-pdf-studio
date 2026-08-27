'use client';

import { useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { PAGE_PRESETS, type PageOrientation, type PagePresetId } from '@/types/document';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { Button, Segmented } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { Field, NumberField, Select } from '@/components/ui/Fields';
import type { PayloadDialogProps } from './DialogHost';

interface InsertPayload {
  readonly index?: number;
}

/**
 * Insert a blank page.
 *
 * Blank pages carry no source, so they cost nothing to store and are created at
 * export time from their recorded dimensions.
 */
export function InsertPageDialog({ onClose, payload }: PayloadDialogProps) {
  const pages = useDocumentStore((s) => s.pages);
  const insertBlankPage = useDocumentStore((s) => s.insertBlankPage);
  const currentPageIndex = useUiStore((s) => s.view.currentPageIndex);
  const selectPages = useUiStore((s) => s.selectPages);
  const setCurrentPage = useUiStore((s) => s.setCurrentPage);

  const suggested = (payload as InsertPayload | null)?.index ?? currentPageIndex + 1;

  const [preset, setPreset] = useState<PagePresetId>('a4');
  const [orientation, setOrientation] = useState<PageOrientation>('portrait');
  const [customWidth, setCustomWidth] = useState(595);
  const [customHeight, setCustomHeight] = useState(842);
  const [background, setBackground] = useState('#ffffff');
  const [position, setPosition] = useState(Math.min(suggested, pages.length));

  const definition = PAGE_PRESETS.find((p) => p.id === preset);
  const portraitWidth = preset === 'custom' ? customWidth : (definition?.widthPt ?? 595.28);
  const portraitHeight = preset === 'custom' ? customHeight : (definition?.heightPt ?? 841.89);

  const widthPt = orientation === 'portrait' ? portraitWidth : portraitHeight;
  const heightPt = orientation === 'portrait' ? portraitHeight : portraitWidth;

  const insert = () => {
    const id = insertBlankPage({ index: position, widthPt, heightPt, preset, background });
    selectPages([id], 'replace');
    setCurrentPage(position);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Insert blank page"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={<FilePlus2 className="h-4 w-4" />} onClick={insert}>
            Insert
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Page size">
          {({ id }) => (
            <Select
              id={id}
              value={preset}
              options={[
                ...PAGE_PRESETS.map((p) => ({ value: p.id, label: p.label })),
                { value: 'custom', label: 'Custom size' },
              ]}
              onChange={(event) => setPreset(event.currentTarget.value as PagePresetId)}
            />
          )}
        </Field>

        {preset === 'custom' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Width">
              {({ id }) => (
                <NumberField id={id} value={customWidth} min={36} max={5000} suffix="pt" onValueChange={setCustomWidth} />
              )}
            </Field>
            <Field label="Height">
              {({ id }) => (
                <NumberField id={id} value={customHeight} min={36} max={5000} suffix="pt" onValueChange={setCustomHeight} />
              )}
            </Field>
          </div>
        )}

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-content-muted">Orientation</span>
          <Segmented<PageOrientation>
            label="Orientation"
            value={orientation}
            onChange={setOrientation}
            options={[
              { value: 'portrait', label: 'Portrait' },
              { value: 'landscape', label: 'Landscape' },
            ]}
          />
        </div>

        <ColorPicker label="Background" value={background} onChange={setBackground} />

        <Field label="Position" hint={`The document currently has ${pages.length} pages.`}>
          {({ id, describedBy }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              value={String(position)}
              options={[
                { value: '0', label: 'At the beginning' },
                ...pages.map((_, index) => ({
                  value: String(index + 1),
                  label: `After page ${index + 1}`,
                })),
              ]}
              onChange={(event) => setPosition(Number(event.currentTarget.value))}
            />
          )}
        </Field>

        <p className="rounded-lg bg-surface-sunken px-3 py-2 font-mono text-2xs text-content-muted">
          {Math.round(widthPt)} x {Math.round(heightPt)} pt (
          {Math.round((widthPt * 25.4) / 72)} x {Math.round((heightPt * 25.4) / 72)} mm)
        </p>
      </div>
    </Dialog>
  );
}
