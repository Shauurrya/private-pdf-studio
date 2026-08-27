'use client';

import { useId, useRef, useState } from 'react';
import { Ban, Check, Pipette } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { COLOR_SWATCHES, contrastRatio, isValidHexColor } from '@/lib/utils/color';

/**
 * Colour selection.
 *
 * A swatch grid plus a native `<input type="color">` for anything else. The
 * native picker is used deliberately: it is the OS colour picker, so it works
 * with the eyedropper, remembers recent colours, and is fully accessible
 * without any of it being reimplemented here.
 *
 * Swatches carry a contrast-derived ring rather than relying on the swatch
 * colour alone to show selection, so the selected state is visible even for a
 * white swatch on a white surface, and does not depend on colour perception.
 */

export interface ColorPickerProps {
  value: string | null;
  onChange: (value: string) => void;
  label: string;
  /** Adds a "no colour" option, used for optional fills. */
  allowNone?: boolean;
  onNone?: () => void;
  swatches?: readonly string[];
  className?: string;
}

export function ColorPicker({
  value,
  onChange,
  label,
  allowNone = false,
  onNone,
  swatches = COLOR_SWATCHES,
  className,
}: ColorPickerProps) {
  const nativeRef = useRef<HTMLInputElement>(null);
  const groupId = useId();
  const [customText, setCustomText] = useState(value ?? '#000000');

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-center justify-between">
        <span id={groupId} className="text-xs font-medium text-content-muted">
          {label}
        </span>
        <span className="font-mono text-2xs uppercase text-content-faint">{value ?? 'none'}</span>
      </div>

      <div role="group" aria-labelledby={groupId} className="flex flex-wrap gap-1.5">
        {allowNone && (
          <button
            type="button"
            onClick={() => onNone?.()}
            aria-label="No colour"
            aria-pressed={value === null}
            title="No colour"
            className={cn(
              'grid h-7 w-7 place-items-center rounded-md border transition-all',
              value === null
                ? 'border-accent ring-2 ring-accent/40'
                : 'border-border hover:border-border-strong',
            )}
          >
            <Ban className="h-3.5 w-3.5 text-content-faint" aria-hidden="true" />
          </button>
        )}

        {swatches.map((swatch) => {
          const selected = value?.toLowerCase() === swatch.toLowerCase();
          // Pick a tick colour that is legible on this particular swatch.
          const tickOnWhite = contrastRatio(swatch, '#ffffff');
          const tick = tickOnWhite >= 3 ? '#ffffff' : '#000000';
          return (
            <button
              key={swatch}
              type="button"
              onClick={() => onChange(swatch)}
              aria-label={swatch}
              aria-pressed={selected}
              title={swatch}
              className={cn(
                'relative grid h-7 w-7 place-items-center rounded-md border transition-all',
                selected
                  ? 'border-accent ring-2 ring-accent/40'
                  : 'border-border hover:scale-105 hover:border-border-strong',
              )}
              style={{ backgroundColor: swatch }}
            >
              {selected && (
                <Check className="h-3.5 w-3.5" style={{ color: tick }} aria-hidden="true" />
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => nativeRef.current?.click()}
          aria-label="Choose a custom colour"
          title="Custom colour"
          className="grid h-7 w-7 place-items-center rounded-md border border-border transition-colors hover:border-border-strong"
        >
          <Pipette className="h-3.5 w-3.5 text-content-muted" aria-hidden="true" />
        </button>

        {/* Kept in the layout but visually hidden: a display:none input cannot
            be opened programmatically in Safari. */}
        <input
          ref={nativeRef}
          type="color"
          value={value ?? '#000000'}
          onChange={(e) => onChange(e.currentTarget.value)}
          aria-label="Custom colour"
          className="sr-only"
          tabIndex={-1}
        />
      </div>

      <div className="flex items-center gap-2">
        <div
          className="h-6 w-6 shrink-0 rounded border border-border"
          style={{ backgroundColor: value ?? 'transparent' }}
          aria-hidden="true"
        />
        <input
          type="text"
          value={customText}
          onChange={(e) => {
            const next = e.currentTarget.value;
            setCustomText(next);
            // Only commit once it parses, so the field is usable mid-typing.
            if (isValidHexColor(next)) onChange(next.startsWith('#') ? next : `#${next}`);
          }}
          onBlur={() => setCustomText(value ?? '#000000')}
          aria-label={`${label} hex value`}
          spellCheck={false}
          className="h-7 w-24 rounded border border-border bg-surface px-2 font-mono text-xs uppercase text-content focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
        />
      </div>
    </div>
  );
}
