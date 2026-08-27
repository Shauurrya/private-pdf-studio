'use client';

import { useCallback, useMemo } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Circle,
  Italic,
  Minus,
  MoveRight,
  Square,
  Strikethrough,
  Underline,
} from 'lucide-react';
import type { MarkupKind, ShapeKind } from '@/types/objects';
import type { FontFamily, TextAlign } from '@/types/objects';
import type { RedactionMode } from '@/types/objects';
import { HIGHLIGHT_SWATCHES } from '@/lib/utils/color';
import { FONT_FAMILY_LABELS } from '@/lib/pdf/fonts';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { IconButton, Segmented } from '@/components/ui/Button';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { NumberField, Select } from '@/components/ui/Fields';

/**
 * Contextual options for the active tool.
 *
 * Changing an option does two things: it updates the tool's remembered settings
 * for the next object, AND it applies to whatever is currently selected. Tools
 * that only do the first feel broken - you pick a colour with something
 * selected and nothing happens.
 */

export function ToolOptions() {
  const tool = useUiStore((s) => s.tool);
  const settings = useUiStore((s) => s.toolSettings);
  const updateToolSettings = useUiStore((s) => s.updateToolSettings);
  const selectedIds = useUiStore((s) => s.selection.objectIds);

  const objects = useDocumentStore((s) => s.objects);
  const updateObjects = useDocumentStore((s) => s.updateObjects);

  const selected = useMemo(
    () => objects.filter((o) => selectedIds.includes(o.id)),
    [objects, selectedIds],
  );

  /**
   * Applies a patch to every selected object of the given kinds, so a colour
   * change from the text options never silently rewrites a shape.
   */
  const applyToSelection = useCallback(
    (kinds: readonly string[], patch: Record<string, unknown>, label: string) => {
      const targets = selected.filter((o) => kinds.includes(o.kind) && !o.locked);
      if (targets.length === 0) return;
      updateObjects(
        targets.map((o) => ({ id: o.id, patch })),
        label,
      );
    },
    [selected, updateObjects],
  );

  if (tool === 'select' || tool === 'pan') {
    // With something selected, the select tool shows the options for whatever
    // that is, so a placed object stays editable without switching tools.
    const first = selected[0];
    if (!first) return null;
    if (first.kind === 'text') return <TextOptions applyToSelection={applyToSelection} />;
    if (first.kind === 'shape') return <ShapeOptions applyToSelection={applyToSelection} />;
    if (first.kind === 'ink') return <DrawOptions applyToSelection={applyToSelection} />;
    if (first.kind === 'markup') return <MarkupOptions applyToSelection={applyToSelection} />;
    if (first.kind === 'redaction') return <RedactOptions applyToSelection={applyToSelection} />;
    if (first.kind === 'note') return <NoteOptions applyToSelection={applyToSelection} />;
    return (
      <Bar>
        <OpacityControl
          value={first.opacity}
          onChange={(opacity) => applyToSelection([first.kind], { opacity }, 'Change opacity')}
        />
      </Bar>
    );
  }

  switch (tool) {
    case 'text':
      return <TextOptions applyToSelection={applyToSelection} />;
    case 'draw':
    case 'highlight':
      return <DrawOptions applyToSelection={applyToSelection} />;
    case 'shape':
      return <ShapeOptions applyToSelection={applyToSelection} />;
    case 'markup':
      return <MarkupOptions applyToSelection={applyToSelection} />;
    case 'note':
      return <NoteOptions applyToSelection={applyToSelection} />;
    case 'redact':
      return <RedactOptions applyToSelection={applyToSelection} />;
    default:
      void settings;
      void updateToolSettings;
      return null;
  }
}

type ApplyFn = (kinds: readonly string[], patch: Record<string, unknown>, label: string) => void;

function Bar({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-surface px-3 py-2"
      role="toolbar"
      aria-label="Tool options"
    >
      {children}
    </div>
  );
}

function Divider() {
  return <span className="h-5 w-px bg-border" aria-hidden="true" />;
}

function OpacityControl({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-2xs text-content-muted">
      Opacity
      <input
        type="range"
        min={5}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber / 100)}
        className="w-20 accent-accent"
        aria-label="Opacity"
      />
      <span className="w-8 font-mono tabular-nums">{Math.round(value * 100)}%</span>
    </label>
  );
}

// ---------------------------------------------------------------------------

function TextOptions({ applyToSelection }: { applyToSelection: ApplyFn }) {
  const text = useUiStore((s) => s.toolSettings.text);
  const update = useUiStore((s) => s.updateToolSettings);

  const set = <K extends keyof typeof text>(key: K, value: (typeof text)[K], label: string) => {
    update('text', { [key]: value } as Partial<typeof text>);
    applyToSelection(['text'], { [key]: value }, label);
  };

  return (
    <Bar>
      <Select
        aria-label="Font family"
        className="h-8 w-36"
        value={text.fontFamily}
        options={Object.entries(FONT_FAMILY_LABELS).map(([value, label]) => ({ value, label }))}
        onChange={(event) => set('fontFamily', event.currentTarget.value as FontFamily, 'Change font')}
      />

      <NumberField
        aria-label="Font size"
        className="h-8 w-20"
        value={text.fontSize}
        min={4}
        max={288}
        suffix="pt"
        onValueChange={(value) => set('fontSize', value, 'Change font size')}
      />

      <div className="flex items-center gap-0.5">
        <IconButton
          label="Bold"
          icon={<Bold className="h-4 w-4" />}
          size="sm"
          active={text.bold}
          onClick={() => set('bold', !text.bold, 'Toggle bold')}
        />
        <IconButton
          label="Italic"
          icon={<Italic className="h-4 w-4" />}
          size="sm"
          active={text.italic}
          onClick={() => set('italic', !text.italic, 'Toggle italic')}
        />
        <IconButton
          label="Underline"
          icon={<Underline className="h-4 w-4" />}
          size="sm"
          active={text.underline}
          onClick={() => set('underline', !text.underline, 'Toggle underline')}
        />
      </div>

      <Segmented<TextAlign>
        label="Text alignment"
        iconOnly
        size="sm"
        value={text.align}
        onChange={(value) => set('align', value, 'Change alignment')}
        options={[
          { value: 'left', label: 'Align left', icon: <AlignLeft className="h-3.5 w-3.5" /> },
          { value: 'center', label: 'Align centre', icon: <AlignCenter className="h-3.5 w-3.5" /> },
          { value: 'right', label: 'Align right', icon: <AlignRight className="h-3.5 w-3.5" /> },
        ]}
      />

      <Divider />

      <ColorPopover
        label="Text colour"
        value={text.color}
        onChange={(value) => set('color', value, 'Change text colour')}
      />
      <ColorPopover
        label="Background"
        value={text.backgroundColor}
        allowNone
        onNone={() => set('backgroundColor', null, 'Remove text background')}
        onChange={(value) => set('backgroundColor', value, 'Change text background')}
      />

      <label className="flex items-center gap-1.5 text-2xs text-content-muted">
        Line height
        <NumberField
          aria-label="Line height"
          className="h-8 w-16"
          value={text.lineHeight}
          min={0.8}
          max={3}
          step={0.05}
          onValueChange={(value) => set('lineHeight', value, 'Change line height')}
        />
      </label>
    </Bar>
  );
}

function DrawOptions({ applyToSelection }: { applyToSelection: ApplyFn }) {
  const draw = useUiStore((s) => s.toolSettings.draw);
  const tool = useUiStore((s) => s.tool);
  const update = useUiStore((s) => s.updateToolSettings);
  const isHighlighter = tool === 'highlight' || draw.highlighter;

  return (
    <Bar>
      <ColorPopover
        label="Ink colour"
        value={draw.color}
        swatches={isHighlighter ? HIGHLIGHT_SWATCHES : undefined}
        onChange={(value) => {
          update('draw', { color: value });
          applyToSelection(['ink'], { strokeColor: value }, 'Change ink colour');
        }}
      />

      <label className="flex items-center gap-1.5 text-2xs text-content-muted">
        Thickness
        <input
          type="range"
          min={1}
          max={24}
          value={draw.strokeWidth}
          onChange={(event) => {
            const strokeWidth = event.currentTarget.valueAsNumber;
            update('draw', { strokeWidth });
            applyToSelection(['ink'], { strokeWidth }, 'Change thickness');
          }}
          className="w-24 accent-accent"
          aria-label="Stroke thickness"
        />
        <span className="w-8 font-mono tabular-nums">{draw.strokeWidth}</span>
      </label>
    </Bar>
  );
}

function ShapeOptions({ applyToSelection }: { applyToSelection: ApplyFn }) {
  const shape = useUiStore((s) => s.toolSettings.shape);
  const update = useUiStore((s) => s.updateToolSettings);

  return (
    <Bar>
      <Segmented<ShapeKind>
        label="Shape"
        iconOnly
        size="sm"
        value={shape.shape}
        onChange={(value) => update('shape', { shape: value })}
        options={[
          { value: 'rectangle', label: 'Rectangle', icon: <Square className="h-3.5 w-3.5" /> },
          { value: 'ellipse', label: 'Ellipse', icon: <Circle className="h-3.5 w-3.5" /> },
          { value: 'line', label: 'Line', icon: <Minus className="h-3.5 w-3.5" /> },
          { value: 'arrow', label: 'Arrow', icon: <MoveRight className="h-3.5 w-3.5" /> },
        ]}
      />

      <Divider />

      <ColorPopover
        label="Stroke"
        value={shape.strokeColor}
        onChange={(value) => {
          update('shape', { strokeColor: value });
          applyToSelection(['shape'], { strokeColor: value }, 'Change stroke colour');
        }}
      />
      <ColorPopover
        label="Fill"
        value={shape.fillColor}
        allowNone
        onNone={() => {
          update('shape', { fillColor: null });
          applyToSelection(['shape'], { fillColor: null }, 'Remove fill');
        }}
        onChange={(value) => {
          update('shape', { fillColor: value });
          applyToSelection(['shape'], { fillColor: value }, 'Change fill');
        }}
      />

      <label className="flex items-center gap-1.5 text-2xs text-content-muted">
        Width
        <input
          type="range"
          min={0.5}
          max={20}
          step={0.5}
          value={shape.strokeWidth}
          onChange={(event) => {
            const strokeWidth = event.currentTarget.valueAsNumber;
            update('shape', { strokeWidth });
            applyToSelection(['shape'], { strokeWidth }, 'Change stroke width');
          }}
          className="w-20 accent-accent"
          aria-label="Stroke width"
        />
        <span className="w-8 font-mono tabular-nums">{shape.strokeWidth}</span>
      </label>

      <Segmented<'solid' | 'dashed' | 'dotted'>
        label="Line style"
        size="sm"
        value={shape.dash.length === 0 ? 'solid' : shape.dash[0] === 2 ? 'dotted' : 'dashed'}
        onChange={(value) => {
          const dash = value === 'solid' ? [] : value === 'dashed' ? [6, 4] : [2, 3];
          update('shape', { dash });
          applyToSelection(['shape'], { dash }, 'Change line style');
        }}
        options={[
          { value: 'solid', label: 'Solid' },
          { value: 'dashed', label: 'Dashed' },
          { value: 'dotted', label: 'Dotted' },
        ]}
      />

      {shape.shape === 'rectangle' && (
        <label className="flex items-center gap-1.5 text-2xs text-content-muted">
          Radius
          <NumberField
            aria-label="Corner radius"
            className="h-8 w-16"
            value={shape.cornerRadius}
            min={0}
            max={60}
            onValueChange={(cornerRadius) => {
              update('shape', { cornerRadius });
              applyToSelection(['shape'], { cornerRadius }, 'Change corner radius');
            }}
          />
        </label>
      )}
    </Bar>
  );
}

function MarkupOptions({ applyToSelection }: { applyToSelection: ApplyFn }) {
  const markup = useUiStore((s) => s.toolSettings.markup);
  const update = useUiStore((s) => s.updateToolSettings);

  return (
    <Bar>
      <Segmented<MarkupKind>
        label="Markup style"
        size="sm"
        value={markup.markup}
        onChange={(value) => {
          update('markup', { markup: value });
          applyToSelection(['markup'], { markup: value }, 'Change markup style');
        }}
        options={[
          { value: 'highlight', label: 'Highlight' },
          { value: 'underline', label: 'Underline', icon: <Underline className="h-3.5 w-3.5" /> },
          { value: 'strikethrough', label: 'Strike', icon: <Strikethrough className="h-3.5 w-3.5" /> },
        ]}
      />

      <ColorPopover
        label="Colour"
        value={markup.color}
        swatches={markup.markup === 'highlight' ? HIGHLIGHT_SWATCHES : undefined}
        onChange={(value) => {
          update('markup', { color: value });
          applyToSelection(['markup'], { color: value }, 'Change markup colour');
        }}
      />

      <p className="text-2xs text-content-faint">Drag across text to mark it.</p>
    </Bar>
  );
}

function NoteOptions({ applyToSelection }: { applyToSelection: ApplyFn }) {
  const note = useUiStore((s) => s.toolSettings.note);
  const update = useUiStore((s) => s.updateToolSettings);

  return (
    <Bar>
      <ColorPopover
        label="Note colour"
        value={note.color}
        swatches={HIGHLIGHT_SWATCHES}
        onChange={(value) => {
          update('note', { color: value });
          applyToSelection(['note'], { color: value }, 'Change note colour');
        }}
      />
    </Bar>
  );
}

function RedactOptions({ applyToSelection }: { applyToSelection: ApplyFn }) {
  const redact = useUiStore((s) => s.toolSettings.redact);
  const update = useUiStore((s) => s.updateToolSettings);

  return (
    <Bar>
      <Segmented<RedactionMode>
        label="Redaction mode"
        size="sm"
        value={redact.mode}
        onChange={(value) => {
          update('redact', { mode: value });
          applyToSelection(['redaction'], { mode: value }, 'Change redaction mode');
        }}
        options={[
          { value: 'remove', label: 'Remove permanently', title: 'Rasterises the page so the text is gone' },
          { value: 'cover', label: 'Cover (visual only)', title: 'Draws a box; the text stays in the file' },
        ]}
      />

      <ColorPopover
        label="Box colour"
        value={redact.fillColor}
        onChange={(value) => {
          update('redact', { fillColor: value });
          applyToSelection(['redaction'], { fillColor: value }, 'Change redaction colour');
        }}
      />

      {/* The consequence is stated at the point of use, not buried in a help
          page, because choosing the wrong one here leaks the document. */}
      <p
        className={cnMode(redact.mode)}
        role="note"
      >
        {redact.mode === 'remove'
          ? 'The whole page is rasterised on export. The text is not in the exported file, and that page stops being searchable.'
          : 'Visual only. The text underneath stays in the file and can still be selected, copied and searched.'}
      </p>
    </Bar>
  );
}

function cnMode(mode: RedactionMode): string {
  return mode === 'remove'
    ? 'max-w-md text-2xs leading-relaxed text-success'
    : 'max-w-md text-2xs leading-relaxed text-warn';
}

/**
 * A colour swatch that opens the full picker.
 * Implemented as a details/summary disclosure so it closes on Escape and on an
 * outside click without any custom popover machinery.
 */
function ColorPopover({
  label,
  value,
  onChange,
  allowNone,
  onNone,
  swatches,
}: {
  label: string;
  value: string | null;
  onChange: (value: string) => void;
  allowNone?: boolean;
  onNone?: () => void;
  swatches?: readonly string[];
}) {
  return (
    <details className="relative">
      <summary
        className="flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-border px-2 text-2xs text-content-muted marker:hidden hover:border-border-strong"
        aria-label={`${label}: ${value ?? 'none'}`}
      >
        <span
          className="h-4 w-4 rounded border border-border"
          style={
            value
              ? { backgroundColor: value }
              : { backgroundImage: 'linear-gradient(45deg, transparent 45%, currentColor 45%, currentColor 55%, transparent 55%)' }
          }
          aria-hidden="true"
        />
        {label}
      </summary>
      <div className="absolute left-0 top-full z-overlay mt-1 w-60 rounded-lg border border-border bg-surface-overlay p-3 shadow-popover">
        <ColorPicker
          label={label}
          value={value}
          onChange={onChange}
          {...(allowNone ? { allowNone: true } : {})}
          {...(onNone ? { onNone } : {})}
          {...(swatches ? { swatches } : {})}
        />
      </div>
    </details>
  );
}
