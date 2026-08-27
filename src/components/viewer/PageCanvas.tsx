'use client';

import { memo, useEffect, useRef, useState } from 'react';
import type { WorkingPage } from '@/types/document';
import type { PageLayout } from '@/lib/coordinates';
import { CancellationToken } from '@/lib/utils/async';
import { errorCodeOf, isCancellation } from '@/lib/utils/errors';
import { getSource } from '@/lib/pdf/loader';
import { releaseCanvas, renderPageToCanvas } from '@/lib/pdf/renderer';
import { cn } from '@/lib/utils/cn';
import { Skeleton } from '@/components/ui/Feedback';

/**
 * One rendered PDF page.
 *
 * Re-render policy is the interesting part. A page is re-rasterised only when
 * something that changes its pixels changes: the scale, the rotation, or the
 * device pixel ratio. Panning and scrolling do not touch it, and neither does
 * selecting or moving an object - those live in the overlay above.
 *
 * While a re-render is in flight the previous canvas stays on screen rather
 * than being cleared. Blanking the page on every zoom step is what makes
 * browser PDF viewers feel like they are struggling; keeping the stale pixels
 * for the ~50ms of a render reads as instant.
 */

export interface PageCanvasProps {
  readonly page: WorkingPage;
  readonly layout: PageLayout;
  readonly pageNumber: number;
  /** Rendering is skipped entirely when false, for off-screen pages. */
  readonly active: boolean;
  readonly className?: string;
}

type RenderState = 'idle' | 'rendering' | 'ready' | 'error';

export const PageCanvas = memo(function PageCanvas({
  page,
  layout,
  pageNumber,
  active,
  className,
}: PageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<RenderState>('idle');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  // Tracks what the canvas currently holds, so an unrelated re-render (a
  // selection change, say) does not trigger a rasterisation.
  const renderedKey = useRef<string>('');

  const { scale, dpr, rotation } = layout;
  const key = `${page.id}:${page.sourceId ?? 'blank'}:${page.sourceIndex}:${rotation}:${scale.toFixed(4)}:${dpr}`;

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (renderedKey.current === key && state === 'ready') return;

    // A blank inserted page has no source to rasterise; it is just a fill.
    if (!page.sourceId) {
      const ctx = canvas.getContext('2d');
      const width = Math.max(1, Math.round(page.baseSize.width * scale * dpr));
      const height = Math.max(1, Math.round(page.baseSize.height * scale * dpr));
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${Math.round(width / dpr)}px`;
      canvas.style.height = `${Math.round(height / dpr)}px`;
      if (ctx) {
        ctx.fillStyle = page.blank?.background ?? '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }
      renderedKey.current = key;
      setState('ready');
      return;
    }

    const source = getSource(page.sourceId);
    if (!source) {
      setState('error');
      setErrorCode('UNKNOWN');
      return;
    }

    const token = new CancellationToken();
    setState((prev) => (prev === 'ready' ? prev : 'rendering'));

    void renderPageToCanvas(canvas, {
      doc: source.doc,
      pageNumber: page.sourceIndex + 1,
      userRotation: rotation,
      scale,
      dpr,
      token,
    })
      .then(() => {
        if (token.isCancelled) return;
        renderedKey.current = key;
        setErrorCode(null);
        setState('ready');
      })
      .catch((err: unknown) => {
        if (token.isCancelled || isCancellation(err)) return;
        setErrorCode(errorCodeOf(err));
        setState('error');
      });

    return () => token.cancel();
    // `state` is intentionally excluded: including it would restart the render
    // as soon as the render finished and set the state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active, page.sourceId, page.sourceIndex, page.baseSize.width, page.baseSize.height, page.blank, rotation, scale, dpr]);

  // Free the backing store when the page scrolls out of the mounted window.
  // Dropping the element alone leaves the pixels resident until GC, which on
  // WebKit is late enough to exhaust the per-tab canvas budget.
  useEffect(() => {
    const canvas = canvasRef.current;
    return () => {
      if (canvas) releaseCanvas(canvas);
    };
  }, []);

  const showSkeleton = state === 'rendering' && renderedKey.current === '';

  return (
    <div className={cn('relative', className)}>
      <canvas
        ref={canvasRef}
        // The page image is decorative here: its text is exposed to assistive
        // technology through the text layer, not through the raster.
        role="img"
        aria-label={`Page ${pageNumber}`}
        className={cn(
          'block bg-white',
          state === 'error' && 'opacity-30',
        )}
      />

      {showSkeleton && (
        <div className="absolute inset-0 grid place-items-center bg-white">
          <Skeleton className="h-full w-full" />
        </div>
      )}

      {state === 'error' && (
        <div
          role="alert"
          className="absolute inset-0 grid place-items-center bg-surface/95 p-6 text-center"
        >
          <div>
            <p className="text-sm font-medium text-content">Page {pageNumber} could not be rendered</p>
            <p className="mt-1 text-xs text-content-muted">
              {errorCode === 'OUT_OF_MEMORY'
                ? 'This page needs more memory than the browser allows. Try zooming out.'
                : 'The rest of the document is unaffected and can still be exported.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
});
