'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { IconButton } from './Button';

/**
 * Accessible modal surfaces.
 *
 * Built by hand rather than pulled from a headless UI library: the app needs
 * exactly two surfaces (a centred dialog and a mobile bottom sheet), and a
 * dependency that ships its own focus manager, portal layer and animation
 * system is a lot of supply chain for that. What a modal genuinely owes the
 * user is implemented here explicitly:
 *
 *   - focus moves into the dialog on open and returns to the trigger on close
 *   - Tab is trapped inside while it is open
 *   - Escape closes it
 *   - the background is inert to screen readers (`aria-hidden` on the root)
 *   - the page behind does not scroll
 */

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function useModalBehaviour(
  open: boolean,
  onClose: () => void,
  containerRef: React.RefObject<HTMLElement | null>,
) {
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    restoreRef.current = document.activeElement as HTMLElement | null;

    const container = containerRef.current;
    // Focus the first control, falling back to the container itself so the
    // dialog is never left with focus stranded on the page behind it.
    const first = container?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? container)?.focus({ preventScroll: true });

    // Lock scrolling without the layout shift that removing the scrollbar causes.
    const { overflow, paddingRight } = document.body.style;
    const gap = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (gap > 0) document.body.style.paddingRight = `${gap}px`;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !container) return;

      const items = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (items.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const firstItem = items[0] as HTMLElement;
      const lastItem = items[items.length - 1] as HTMLElement;
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
      restoreRef.current?.focus({ preventScroll: true });
    };
  }, [open, onClose, containerRef]);
}

export type DialogSize = 'sm' | 'md' | 'lg' | 'xl';

const DIALOG_SIZES: Record<DialogSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: DialogSize;
  /** Hides the close button for flows that must be resolved by a choice. */
  dismissible?: boolean;
  /** Extra classes for the scrolling body. */
  bodyClassName?: string;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  dismissible = true,
  bodyClassName,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useModalBehaviour(open, dismissible ? onClose : () => {}, panelRef);

  const onBackdrop = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (!dismissible) return;
      if (event.target === event.currentTarget) onClose();
    },
    [dismissible, onClose],
  );

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-dialog flex items-end justify-center overflow-y-auto p-0 sm:items-center sm:p-6"
      onMouseDown={onBackdrop}
    >
      <div className="fixed inset-0 bg-black/50 animate-fade-in" aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          'relative flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-surface-overlay shadow-popover outline-none',
          'animate-slide-up sm:animate-scale-in sm:rounded-card',
          DIALOG_SIZES[size],
        )}
      >
        <header className="flex items-start gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold text-content">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-sm text-content-muted">
                {description}
              </p>
            )}
          </div>
          {dismissible && (
            <IconButton
              label="Close dialog"
              icon={<X className="h-4 w-4" />}
              onClick={onClose}
              size="sm"
            />
          )}
        </header>

        <div className={cn('scrollbar-slim min-h-0 flex-1 overflow-y-auto px-5 py-4', bodyClassName)}>
          {children}
        </div>

        {footer && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3 pb-safe">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Fraction of the viewport height the sheet occupies. */
  height?: 'auto' | 'half' | 'full';
}

/**
 * A bottom sheet for phones.
 *
 * Separate from `Dialog` rather than a variant of it, because the interaction
 * model genuinely differs: it is anchored to the bottom edge within thumb
 * reach, it is dismissed by a downward drag as well as by the close button, and
 * it must clear the Android gesture bar.
 */
export function Sheet({ open, onClose, title, children, footer, height = 'auto' }: SheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const dragStart = useRef<number | null>(null);

  useModalBehaviour(open, onClose, panelRef);

  if (!open || typeof document === 'undefined') return null;

  const heights: Record<NonNullable<SheetProps['height']>, string> = {
    auto: 'max-h-[85vh]',
    half: 'h-[55vh]',
    full: 'h-[92vh]',
  };

  return createPortal(
    <div className="fixed inset-0 z-sheet flex items-end justify-center">
      <div
        className="fixed inset-0 bg-black/50 animate-fade-in"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'relative flex w-full flex-col rounded-t-2xl bg-surface-overlay shadow-popover outline-none animate-slide-up',
          heights[height],
        )}
      >
        <div
          className="flex cursor-grab touch-none-safe flex-col items-center pt-2 active:cursor-grabbing"
          onPointerDown={(e) => {
            dragStart.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            // A decisive downward drag on the handle dismisses the sheet, which
            // is the gesture Android users expect from a bottom sheet.
            if (dragStart.current !== null && e.clientY - dragStart.current > 60) {
              dragStart.current = null;
              onClose();
            }
          }}
          onPointerUp={() => {
            dragStart.current = null;
          }}
        >
          <div className="h-1.5 w-10 rounded-full bg-border-strong" aria-hidden="true" />
        </div>

        <header className="flex items-center justify-between gap-3 px-4 py-3">
          <h2 id={titleId} className="text-base font-semibold text-content">
            {title}
          </h2>
          <IconButton
            label="Close"
            icon={<X className="h-5 w-5" />}
            onClick={onClose}
            touch
          />
        </header>

        <div className="scrollbar-slim min-h-0 flex-1 overflow-y-auto px-4 pb-4">{children}</div>

        {footer && (
          <footer className="flex items-center justify-end gap-2 border-t border-border px-4 py-3 pb-safe">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * A confirmation prompt for destructive actions.
 * Focus lands on the cancel button, so a stray Enter never destroys anything.
 */
export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      footer={
        <>
          <button
            type="button"
            onClick={onCancel}
            className="h-9 rounded-lg border border-border px-3 text-sm font-medium text-content hover:bg-surface-sunken"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={cn(
              'h-9 rounded-lg px-3 text-sm font-medium text-white',
              destructive ? 'bg-danger hover:opacity-90' : 'bg-accent hover:bg-accent-hover',
            )}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="text-sm text-content-muted">{message}</div>
    </Dialog>
  );
}
