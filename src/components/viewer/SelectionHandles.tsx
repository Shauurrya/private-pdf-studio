'use client';

import type { EditorObject } from '@/types/objects';
import type { ResizeHandle } from '@/types/editor';
import type { PageLayout } from '@/lib/coordinates';
import { pageToScreen } from '@/lib/coordinates';
import { cn } from '@/lib/utils/cn';

/**
 * Resize and rotate affordances for the selected object.
 *
 * The handle ring is rendered in a box that carries the same centre-anchored
 * transform as the object itself, so the handles stay glued to the corners of a
 * rotated object instead of tracking a screen-aligned bounding box.
 *
 * Handles are real buttons. That is not decoration: it makes the whole
 * transform available from the keyboard, and gives each one an accessible name
 * describing what it does rather than leaving eight identical divs.
 */

const CORNER_HANDLES: readonly { id: ResizeHandle; label: string; style: React.CSSProperties; cursor: string }[] = [
  { id: 'nw', label: 'Resize from top left', style: { left: 0, top: 0 }, cursor: 'nwse-resize' },
  { id: 'n', label: 'Resize from top', style: { left: '50%', top: 0 }, cursor: 'ns-resize' },
  { id: 'ne', label: 'Resize from top right', style: { left: '100%', top: 0 }, cursor: 'nesw-resize' },
  { id: 'e', label: 'Resize from right', style: { left: '100%', top: '50%' }, cursor: 'ew-resize' },
  { id: 'se', label: 'Resize from bottom right', style: { left: '100%', top: '100%' }, cursor: 'nwse-resize' },
  { id: 's', label: 'Resize from bottom', style: { left: '50%', top: '100%' }, cursor: 'ns-resize' },
  { id: 'sw', label: 'Resize from bottom left', style: { left: 0, top: '100%' }, cursor: 'nesw-resize' },
  { id: 'w', label: 'Resize from left', style: { left: 0, top: '50%' }, cursor: 'ew-resize' },
];

export interface SelectionHandlesProps {
  readonly object: EditorObject;
  readonly layout: PageLayout;
  readonly onHandlePointerDown: (handle: ResizeHandle, event: React.PointerEvent) => void;
  /** Hidden while a gesture is running, to keep the drag preview clean. */
  readonly dimmed?: boolean;
}

export function SelectionHandles({
  object,
  layout,
  onHandlePointerDown,
  dimmed = false,
}: SelectionHandlesProps) {
  if (object.locked) return null;

  const center = pageToScreen(
    { x: object.rect.x + object.rect.width / 2, y: object.rect.y + object.rect.height / 2 },
    layout,
  );
  const width = object.rect.width * layout.scale;
  const height = object.rect.height * layout.scale;
  const angle = object.rotation + layout.rotation;

  const isLine = object.kind === 'shape' && (object.shape === 'line' || object.shape === 'arrow');

  return (
    <div
      style={{
        position: 'absolute',
        left: center.x,
        top: center.y,
        width,
        height,
        transform: `translate(-50%, -50%) rotate(${angle}deg)`,
        transformOrigin: 'center center',
      }}
      className={cn('pointer-events-none', dimmed && 'opacity-40')}
    >
      <div
        className="absolute inset-0 border border-accent"
        aria-hidden="true"
      />

      {/* A line is defined by its endpoints, so it gets those instead of a
          resize ring - dragging a corner of its bounding box is meaningless. */}
      {isLine ? (
        <>
          <Handle
            id="line-from"
            label="Move line start"
            cursor="move"
            style={{ left: `${object.shape === 'line' || object.shape === 'arrow' ? object.from.x * 100 : 0}%`, top: `${object.from.y * 100}%` }}
            onPointerDown={onHandlePointerDown}
          />
          <Handle
            id="line-to"
            label="Move line end"
            cursor="move"
            style={{ left: `${object.to.x * 100}%`, top: `${object.to.y * 100}%` }}
            onPointerDown={onHandlePointerDown}
          />
        </>
      ) : (
        CORNER_HANDLES.map((handle) => (
          <Handle
            key={handle.id}
            id={handle.id}
            label={handle.label}
            cursor={handle.cursor}
            style={handle.style}
            onPointerDown={onHandlePointerDown}
          />
        ))
      )}

      {/* Rotation handle, on a stalk above the box. */}
      <div
        className="absolute left-1/2 top-0 h-5 w-px -translate-x-1/2 -translate-y-full bg-accent"
        aria-hidden="true"
      />
      <Handle
        id="rotate"
        label="Rotate"
        cursor="grab"
        style={{ left: '50%', top: 0, transform: 'translate(-50%, -50%) translateY(-20px)' }}
        onPointerDown={onHandlePointerDown}
        round
      />
    </div>
  );
}

function Handle({
  id,
  label,
  cursor,
  style,
  onPointerDown,
  round = false,
}: {
  id: ResizeHandle;
  label: string;
  cursor: string;
  style: React.CSSProperties;
  onPointerDown: (handle: ResizeHandle, event: React.PointerEvent) => void;
  round?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(event) => {
        event.stopPropagation();
        onPointerDown(id, event);
      }}
      style={{
        position: 'absolute',
        cursor,
        transform: style.transform ?? 'translate(-50%, -50%)',
        ...style,
      }}
      className={cn(
        'pointer-events-auto h-2.5 w-2.5 border border-white bg-accent shadow-sm',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        // Coarse pointers get a larger hit area via a transparent inset ring,
        // without the handle itself growing and obscuring the content.
        'after:absolute after:-inset-2 after:content-[""]',
        round ? 'rounded-full' : 'rounded-[2px]',
      )}
    />
  );
}

/** Marching-ants box drawn while a marquee selection is in progress. */
export function MarqueeBox({ rect }: { rect: { x: number; y: number; width: number; height: number } }) {
  return (
    <div
      aria-hidden="true"
      style={{ position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      className="pointer-events-none border border-dashed border-accent bg-accent/10"
    />
  );
}

/** Alignment guide line shown while an object snaps. */
export function GuideLine({
  axis,
  position,
  from,
  to,
  layout,
}: {
  axis: 'x' | 'y';
  position: number;
  from: number;
  to: number;
  layout: PageLayout;
}) {
  const a = pageToScreen(axis === 'x' ? { x: position, y: from } : { x: from, y: position }, layout);
  const b = pageToScreen(axis === 'x' ? { x: position, y: to } : { x: to, y: position }, layout);

  const left = Math.min(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const width = Math.max(Math.abs(b.x - a.x), 1);
  const height = Math.max(Math.abs(b.y - a.y), 1);

  return (
    <div
      aria-hidden="true"
      style={{ position: 'absolute', left, top, width, height }}
      className="pointer-events-none bg-accent/80"
    />
  );
}
