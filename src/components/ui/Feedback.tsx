'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { presentationFor } from '@/lib/utils/errors';
import { modifierLabel } from '@/lib/utils/platform';
import { Button } from './Button';

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-2">
      <Loader2 className={cn('h-4 w-4 animate-spin text-accent', className)} aria-hidden="true" />
      {label ? <span className="text-sm text-content-muted">{label}</span> : <span className="sr-only">Loading</span>}
    </span>
  );
}

export interface ProgressBarProps {
  /** 0..1. Pass null for indeterminate work. */
  value: number | null;
  label?: string;
  /** Shown at the right, e.g. "7 / 20". */
  detail?: string;
  className?: string;
}

export function ProgressBar({ value, label, detail, className }: ProgressBarProps) {
  const percent = value === null ? null : Math.round(Math.min(1, Math.max(0, value)) * 100);

  return (
    <div className={cn('space-y-1.5', className)}>
      {(label || detail) && (
        <div className="flex items-baseline justify-between gap-3 text-xs">
          {label && <span className="truncate text-content-muted">{label}</span>}
          {detail && <span className="shrink-0 font-mono tabular-nums text-content-faint">{detail}</span>}
        </div>
      )}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        aria-label={label ?? 'Progress'}
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken"
      >
        {percent === null ? (
          <div className="h-full w-1/3 animate-indeterminate rounded-full bg-accent" />
        ) : (
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out"
            style={{ width: `${percent}%` }}
          />
        )}
      </div>
    </div>
  );
}

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      {icon && <div className="mb-3 text-content-faint">{icon}</div>}
      <p className="text-sm font-medium text-content">{title}</p>
      {description && (
        <div className="mt-1 max-w-xs text-xs leading-relaxed text-content-muted">{description}</div>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export interface ErrorPanelProps {
  error: unknown;
  onRetry?: () => void;
  onDismiss?: () => void;
  className?: string;
}

/**
 * Renders an error through the shared taxonomy, so the user sees a sentence
 * they can act on rather than whatever string pdf.js happened to throw.
 */
export function ErrorPanel({ error, onRetry, onDismiss, className }: ErrorPanelProps) {
  const presentation = presentationFor(error);
  return (
    <div
      role="alert"
      className={cn(
        'rounded-lg border border-danger/40 bg-danger-soft/60 p-4 text-left',
        className,
      )}
    >
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-content">{presentation.title}</p>
          <p className="mt-1 text-xs leading-relaxed text-content-muted">{presentation.description}</p>
          {(onRetry || onDismiss) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {onRetry && (
                <Button size="sm" variant="secondary" onClick={onRetry}>
                  {presentation.recovery[0] ?? 'Try again'}
                </Button>
              )}
              {onDismiss && (
                <Button size="sm" variant="ghost" onClick={onDismiss}>
                  Dismiss
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Renders a keyboard shortcut. `Mod` is substituted for the platform's primary
 * modifier so the same definition prints "Ctrl" on Windows and the Command
 * glyph on macOS.
 */
export function Kbd({ keys, className }: { keys: string; className?: string }) {
  const parts = keys.split('+').map((k) => (k === 'Mod' ? modifierLabel() : k));
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)}>
      {parts.map((part, i) => (
        <kbd
          key={`${part}-${i}`}
          className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded border border-border-strong bg-surface-sunken px-1 font-sans text-[10px] font-medium text-content-muted"
        >
          {part}
        </kbd>
      ))}
    </span>
  );
}

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warn' | 'danger';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-sunken text-content-muted',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success-soft text-success',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
};

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium',
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A labelled row of key/value information, used across the inspector panels. */
export function InfoRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="shrink-0 text-xs text-content-muted">{label}</dt>
      <dd
        className={cn(
          'min-w-0 truncate text-right text-xs text-content',
          mono && 'font-mono tabular-nums',
        )}
        title={typeof value === 'string' ? value : undefined}
      >
        {value}
      </dd>
    </div>
  );
}

/** Skeleton block for content that is still rendering. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('relative overflow-hidden rounded bg-surface-sunken', className)}
    >
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-black/5 to-transparent dark:via-white/5" />
    </div>
  );
}
