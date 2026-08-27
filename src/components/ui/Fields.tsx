'use client';

import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

/**
 * Form controls.
 *
 * Every control here is a real, native element with a real `<label>`. Custom
 * comboboxes and checkbox divs are avoided deliberately: native controls come
 * with keyboard behaviour, screen reader semantics, autofill, and mobile
 * pickers that a re-implementation only ever approximates.
 */

const CONTROL_BASE =
  'w-full rounded-lg border border-border bg-surface text-content placeholder:text-content-faint ' +
  'transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 ' +
  'disabled:cursor-not-allowed disabled:opacity-60';

export interface FieldProps {
  label: string;
  /** Explanatory text shown under the control. */
  hint?: ReactNode;
  /** Replaces the hint and marks the control invalid. */
  error?: string | null;
  required?: boolean;
  children: (ids: { id: string; describedBy: string | undefined }) => ReactNode;
  className?: string;
  /** Puts the label beside the control instead of above it. */
  inline?: boolean;
}

export function Field({ label, hint, error, required, children, className, inline = false }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const describedBy = error || hint ? hintId : undefined;

  return (
    <div className={cn(inline ? 'flex items-center justify-between gap-3' : 'space-y-1.5', className)}>
      <label htmlFor={id} className="block text-xs font-medium text-content-muted">
        {label}
        {required && (
          <span className="ml-0.5 text-danger" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <div className={inline ? 'min-w-0 flex-1' : undefined}>
        {children({ id, describedBy })}
        {(error || hint) && (
          <p
            id={hintId}
            className={cn('mt-1 text-xs', error ? 'text-danger' : 'text-content-faint')}
            // Errors must be announced when they appear, hints must not.
            role={error ? 'alert' : undefined}
          >
            {error ?? hint}
          </p>
        )}
      </div>
    </div>
  );
}

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function TextInput({ className, ...rest }, ref) {
    return <input ref={ref} className={cn(CONTROL_BASE, 'h-9 px-3 text-sm', className)} {...rest} />;
  },
);

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function TextArea({ className, rows = 3, ...rest }, ref) {
    return (
      <textarea
        ref={ref}
        rows={rows}
        className={cn(CONTROL_BASE, 'scrollbar-slim resize-y px-3 py-2 text-sm', className)}
        {...rest}
      />
    );
  },
);

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  options: readonly { value: string; label: string; disabled?: boolean }[];
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { options, className, ...rest },
  ref,
) {
  return (
    <div className="relative">
      <select
        ref={ref}
        className={cn(CONTROL_BASE, 'h-9 appearance-none pl-3 pr-9 text-sm', className)}
        {...rest}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-content-faint"
        aria-hidden="true"
      />
    </div>
  );
});

export interface NumberFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'type'> {
  value: number;
  onValueChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Appended inside the field, e.g. "pt" or "%". */
  suffix?: string;
}

export const NumberField = forwardRef<HTMLInputElement, NumberFieldProps>(function NumberField(
  { value, onValueChange, min, max, step = 1, suffix, className, ...rest },
  ref,
) {
  return (
    <div className="relative">
      <input
        ref={ref}
        type="number"
        value={Number.isFinite(value) ? value : ''}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const next = e.currentTarget.valueAsNumber;
          // An empty or half-typed field yields NaN; ignoring it keeps the
          // caret where the user left it instead of snapping to a default.
          if (Number.isNaN(next)) return;
          const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next));
          onValueChange(clamped);
        }}
        className={cn(CONTROL_BASE, 'h-9 px-3 text-sm', suffix && 'pr-9', className)}
        {...rest}
      />
      {suffix && (
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-content-faint">
          {suffix}
        </span>
      )}
    </div>
  );
});

export interface SliderProps {
  value: number;
  onValueChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  label: string;
  /** Formats the value shown beside the label. */
  format?: (value: number) => string;
  className?: string;
}

export function Slider({
  value,
  onValueChange,
  min,
  max,
  step = 1,
  label,
  format,
  className,
}: SliderProps) {
  const id = useId();
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-xs font-medium text-content-muted">
          {label}
        </label>
        <span className="font-mono text-xs tabular-nums text-content-faint">
          {format ? format(value) : value}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onValueChange(e.currentTarget.valueAsNumber)}
        className="h-6 w-full cursor-pointer accent-accent"
      />
    </div>
  );
}

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode;
  hint?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, hint, className, id: providedId, ...rest },
  ref,
) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  return (
    <div className={cn('flex items-start gap-2.5', className)}>
      <input
        ref={ref}
        id={id}
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-border-strong text-accent accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        {...rest}
      />
      <label htmlFor={id} className="cursor-pointer select-none text-sm leading-tight text-content">
        {label}
        {hint && <span className="mt-0.5 block text-xs text-content-faint">{hint}</span>}
      </label>
    </div>
  );
});

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}

/**
 * A switch. Uses a real checkbox behind a styled track so it is operable by
 * keyboard and announced correctly, with `role="switch"` for the on/off
 * semantics a checkbox alone does not convey.
 */
export function Switch({ checked, onCheckedChange, label, hint, disabled }: SwitchProps) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <label htmlFor={id} className="min-w-0 cursor-pointer select-none">
        <span className="block text-sm font-medium text-content">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-content-faint">{hint}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          'relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          'disabled:cursor-not-allowed disabled:opacity-50',
          checked ? 'bg-accent' : 'bg-border-strong',
        )}
      >
        <span
          className={cn(
            'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-5' : 'translate-x-0.5',
          )}
        />
      </button>
    </div>
  );
}

export interface RadioCardOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly description?: string;
  readonly icon?: ReactNode;
}

/**
 * Radio group rendered as selectable cards. Used where the choice carries real
 * consequences (redaction mode, split mode) and the description matters as much
 * as the label.
 */
export function RadioCards<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly RadioCardOption<T>[];
  label: string;
  className?: string;
}) {
  const name = useId();
  return (
    <fieldset className={cn('space-y-2', className)}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <label
            key={option.value}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors',
              selected
                ? 'border-accent bg-accent-soft/40'
                : 'border-border hover:border-border-strong hover:bg-surface-sunken',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            <span
              className={cn(
                'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 transition-colors',
                selected ? 'border-accent' : 'border-border-strong',
              )}
              aria-hidden="true"
            >
              {selected && <span className="h-2 w-2 rounded-full bg-accent" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-sm font-medium text-content">
                {option.icon}
                {option.label}
              </span>
              {option.description && (
                <span className="mt-0.5 block text-xs leading-relaxed text-content-muted">
                  {option.description}
                </span>
              )}
            </span>
            {selected && <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />}
          </label>
        );
      })}
    </fieldset>
  );
}
