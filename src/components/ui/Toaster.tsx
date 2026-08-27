'use client';

import { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { Toast, ToastVariant } from '@/types/editor';
import { cn } from '@/lib/utils/cn';
import { useUiStore } from '@/store/uiStore';

/**
 * Toast host.
 *
 * The live region is `polite` for everything except errors, which use `assert`
 * so a failed export interrupts rather than queueing behind whatever the screen
 * reader was already saying. Errors also never auto-dismiss: a message the user
 * may need to act on should not disappear while they are reading it.
 */

const VARIANT_STYLES: Record<ToastVariant, { icon: typeof Info; className: string; iconClass: string }> = {
  info: { icon: Info, className: 'border-border', iconClass: 'text-accent' },
  success: { icon: CheckCircle2, className: 'border-success/40', iconClass: 'text-success' },
  warning: { icon: AlertTriangle, className: 'border-warn/40', iconClass: 'text-warn' },
  error: { icon: XCircle, className: 'border-danger/50', iconClass: 'text-danger' },
};

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  const { icon: Icon, className, iconClass } = VARIANT_STYLES[toast.variant];

  useEffect(() => {
    if (toast.duration <= 0) return;
    const timer = setTimeout(() => onDismiss(toast.id), toast.duration);
    return () => clearTimeout(timer);
  }, [toast.id, toast.duration, onDismiss]);

  return (
    <div
      className={cn(
        'pointer-events-auto flex w-full items-start gap-3 rounded-lg border bg-surface-overlay p-3 shadow-popover animate-scale-in',
        className,
      )}
    >
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', iconClass)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-content">{toast.title}</p>
        {toast.description && (
          <p className="mt-0.5 text-xs leading-relaxed text-content-muted">{toast.description}</p>
        )}
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action?.onAction();
              onDismiss(toast.id);
            }}
            className="mt-2 text-xs font-medium text-accent underline-offset-2 hover:underline"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label={`Dismiss: ${toast.title}`}
        className="-m-1 rounded p-1 text-content-faint transition-colors hover:text-content"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

export function Toaster() {
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);

  const polite = toasts.filter((t) => t.variant !== 'error');
  const assertive = toasts.filter((t) => t.variant === 'error');

  return (
    <>
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-0 right-0 z-toast flex w-full max-w-sm flex-col gap-2 p-4 pb-safe sm:bottom-4 sm:right-4 sm:p-0"
      >
        {polite.map((toast) => (
          <ToastCard key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </div>
      <div
        aria-live="assertive"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-0 right-0 z-toast flex w-full max-w-sm flex-col gap-2 p-4 pb-safe sm:bottom-4 sm:right-4 sm:p-0"
        style={{ marginBottom: polite.length > 0 ? `${polite.length * 4.5}rem` : undefined }}
      >
        {assertive.map((toast) => (
          <ToastCard key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </div>
    </>
  );
}
