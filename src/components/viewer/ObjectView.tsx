'use client';

import { memo, useEffect, useState, type CSSProperties } from 'react';
import type {
  EditorObject,
  InkObject,
  MarkupObject,
  NoteObject,
  RedactionObject,
  ShapeObject,
  TextObject,
} from '@/types/objects';
import type { PageRect } from '@/types/geometry';
import { type PageLayout, pageToScreen } from '@/lib/coordinates';
import { arrowHead, roundedRectPath, strokeToSvgPath } from '@/lib/geometry/paths';
import { cssFontFamily } from '@/lib/pdf/fonts';
import { getAssetObjectUrl } from '@/lib/storage/assets';
import { withAlpha } from '@/lib/utils/color';
import { cn } from '@/lib/utils/cn';

/**
 * On-screen rendering of editor objects.
 *
 * Objects are DOM elements rather than another canvas layer. That buys native
 * hit-testing, real text rendering with the browser's own shaping, and elements
 * that assistive technology can actually reach - none of which a canvas
 * overlay gives you without reimplementing it.
 *
 * PLACEMENT. Each object is positioned by its *centre* and then rotated about
 * that centre. Positioning by the top-left corner would be wrong the moment the
 * page itself is rotated: the object's box would have to swap width and height
 * to stay axis-aligned, and its contents would then be laid out in the wrong
 * frame. Anchoring the centre and rotating by (object rotation + page rotation)
 * is correct for every combination, and is the same decomposition the exporter
 * uses.
 *
 * Vector geometry (ink, rounded rectangles, arrow heads) comes from
 * `lib/geometry/paths`, the same module the exporter draws from, so the screen
 * and the PDF cannot drift apart.
 */

export interface ObjectViewProps {
  readonly object: EditorObject;
  readonly layout: PageLayout;
  readonly selected: boolean;
  readonly editing: boolean;
  readonly interactive: boolean;
  readonly onPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  readonly onDoubleClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  readonly onTextChange?: (text: string) => void;
  readonly onTextCommit?: () => void;
}

/** Screen-space box for an object, anchored on its centre. */
export function objectBoxStyle(rect: PageRect, rotation: number, layout: PageLayout): CSSProperties {
  const center = pageToScreen(
    { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
    layout,
  );
  return {
    position: 'absolute',
    left: center.x,
    top: center.y,
    width: rect.width * layout.scale,
    height: rect.height * layout.scale,
    // The page's own rotation is added here, so an object rides along when the
    // user rotates the page - matching what the exported /Rotate will do.
    transform: `translate(-50%, -50%) rotate(${rotation + layout.rotation}deg)`,
    transformOrigin: 'center center',
  };
}

export const ObjectView = memo(function ObjectView({
  object,
  layout,
  selected,
  editing,
  interactive,
  onPointerDown,
  onDoubleClick,
  onTextChange,
  onTextCommit,
}: ObjectViewProps) {
  // Text markup is a set of independent quads rather than a single box.
  if (object.kind === 'markup') {
    return <MarkupView object={object} layout={layout} selected={selected} onPointerDown={onPointerDown} interactive={interactive} />;
  }

  const style = objectBoxStyle(object.rect, object.rotation, layout);

  return (
    <div
      data-object-id={object.id}
      data-selected={selected || undefined}
      style={{ ...style, opacity: object.kind === 'redaction' ? 1 : object.opacity }}
      onPointerDown={interactive && !object.locked ? onPointerDown : undefined}
      onDoubleClick={interactive ? onDoubleClick : undefined}
      className={cn(
        'select-none',
        interactive && !object.locked ? 'cursor-move' : 'pointer-events-none',
        editing && 'cursor-text',
        selected && 'outline outline-1 outline-offset-0 outline-accent/70',
      )}
    >
      {renderContent(object, layout, editing, onTextChange, onTextCommit)}
    </div>
  );
});

function renderContent(
  object: EditorObject,
  layout: PageLayout,
  editing: boolean,
  onTextChange?: (text: string) => void,
  onTextCommit?: () => void,
) {
  switch (object.kind) {
    case 'text':
      return <TextView object={object} layout={layout} editing={editing} onTextChange={onTextChange} onTextCommit={onTextCommit} />;
    case 'image':
    case 'signature':
      return <RasterView object={object} />;
    case 'shape':
      return <ShapeView object={object} layout={layout} />;
    case 'ink':
      return <InkView object={object} layout={layout} />;
    case 'note':
      return <NoteView object={object} layout={layout} />;
    case 'redaction':
      return <RedactionView object={object} layout={layout} />;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

function TextView({
  object,
  layout,
  editing,
  onTextChange,
  onTextCommit,
}: {
  object: TextObject;
  layout: PageLayout;
  editing: boolean;
  onTextChange?: (text: string) => void;
  onTextCommit?: () => void;
}) {
  const shared: CSSProperties = {
    fontFamily: cssFontFamily(object.fontFamily),
    fontSize: object.fontSize * layout.scale,
    lineHeight: object.lineHeight,
    fontWeight: object.bold ? 700 : 400,
    fontStyle: object.italic ? 'italic' : 'normal',
    textDecoration: object.underline ? 'underline' : 'none',
    textAlign: object.align,
    color: object.color,
    padding: object.padding * layout.scale,
    backgroundColor: object.backgroundColor ?? 'transparent',
  };

  if (editing) {
    return (
      <textarea
        autoFocus
        value={object.text}
        aria-label="Edit text"
        spellCheck={false}
        onChange={(e) => onTextChange?.(e.currentTarget.value)}
        onBlur={() => onTextCommit?.()}
        onKeyDown={(e) => {
          // Escape leaves the field; Enter must insert a newline, so it is not
          // intercepted. Both are stopped from reaching the global shortcuts.
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            onTextCommit?.();
          }
        }}
        // Pointer events must not bubble to the drag handler while editing.
        onPointerDown={(e) => e.stopPropagation()}
        style={shared}
        className="h-full w-full resize-none overflow-hidden border-0 bg-transparent outline outline-2 outline-accent"
      />
    );
  }

  return (
    <div
      style={{ ...shared, whiteSpace: 'pre-wrap', overflowWrap: 'break-word', overflow: 'hidden' }}
      className="h-full w-full"
    >
      {object.text || <span className="opacity-40">Text</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Images and signatures
// ---------------------------------------------------------------------------

function RasterView({ object }: { object: Extract<EditorObject, { kind: 'image' | 'signature' }> }) {
  const url = useAssetUrl(object.assetId);

  if (!url) {
    return <div className="h-full w-full animate-pulse rounded bg-surface-sunken/60" aria-hidden="true" />;
  }

  const crop = object.kind === 'image' ? object.crop : null;

  // A crop is applied for display by scaling the image up inside a clipping box,
  // mirroring what `cropImage` does to the bytes at export time.
  const style: CSSProperties = crop
    ? {
        position: 'absolute',
        width: `${100 / crop.width}%`,
        height: `${100 / crop.height}%`,
        left: `${(-crop.x / crop.width) * 100}%`,
        top: `${(-crop.y / crop.height) * 100}%`,
        objectFit: 'fill',
      }
    : { width: '100%', height: '100%', objectFit: 'fill' };

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={object.kind === 'signature' ? 'Signature' : 'Placed image'}
        style={style}
        className="drag-none pointer-events-none"
        draggable={false}
      />
    </div>
  );
}

/**
 * Resolves an asset id to an object URL.
 *
 * URLs are cached and reference-counted by the asset store, so the same image
 * placed on twenty pages creates one URL. Revocation is the store's job - doing
 * it here would break the other nineteen.
 */
function useAssetUrl(assetId: string): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAssetObjectUrl(assetId as never).then((value) => {
      if (active) setUrl(value);
    });
    return () => {
      active = false;
    };
  }, [assetId]);

  return url;
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

function ShapeView({ object, layout }: { object: ShapeObject; layout: PageLayout }) {
  const w = Math.max(1, object.rect.width);
  const h = Math.max(1, object.rect.height);
  const strokeWidth = object.strokeWidth;
  const dash = object.dash.length > 0 ? object.dash.join(' ') : undefined;

  // The viewBox is the object's own point-space box, so the SVG scales with the
  // element and no coordinate has to be multiplied by the zoom.
  const common = {
    stroke: object.strokeColor,
    strokeWidth,
    fill: object.fillColor ?? 'none',
    strokeDasharray: dash,
    vectorEffect: 'non-scaling-stroke' as const,
  };

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      className="overflow-visible"
      aria-hidden="true"
      style={{ strokeWidth: strokeWidth * layout.scale }}
    >
      {object.shape === 'rectangle' &&
        (object.cornerRadius > 0 ? (
          <path d={roundedRectPath(w, h, object.cornerRadius)} {...common} />
        ) : (
          <rect x={0} y={0} width={w} height={h} {...common} />
        ))}

      {object.shape === 'ellipse' && (
        <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...common} />
      )}

      {(object.shape === 'line' || object.shape === 'arrow') && (
        <LineShape object={object} width={w} height={h} common={common} />
      )}
    </svg>
  );
}

function LineShape({
  object,
  width,
  height,
  common,
}: {
  object: ShapeObject;
  width: number;
  height: number;
  common: Record<string, unknown>;
}) {
  const from = { x: object.from.x * width, y: object.from.y * height };
  const to = { x: object.to.x * width, y: object.to.y * height };
  const head = object.shape === 'arrow' ? arrowHead(from, to, object.strokeWidth) : null;

  return (
    <g {...common} fill="none" strokeLinecap="round">
      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
      {head && (
        <>
          <line x1={head.tip.x} y1={head.tip.y} x2={head.barbs[0].x} y2={head.barbs[0].y} />
          <line x1={head.tip.x} y1={head.tip.y} x2={head.barbs[1].x} y2={head.barbs[1].y} />
        </>
      )}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Ink
// ---------------------------------------------------------------------------

function InkView({ object, layout }: { object: InkObject; layout: PageLayout }) {
  const w = Math.max(1, object.rect.width);
  const h = Math.max(1, object.rect.height);

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{
        // Matches the Multiply blend the exporter applies to highlighter ink.
        mixBlendMode: object.highlighter ? 'multiply' : 'normal',
      }}
    >
      {object.strokes.map((stroke, i) => {
        const d = strokeToSvgPath(stroke.points, w, h);
        if (!d) return null;
        return (
          <path
            key={i}
            d={d}
            fill="none"
            stroke={object.strokeColor}
            strokeWidth={object.strokeWidth * layout.scale}
            strokeLinecap={object.highlighter ? 'butt' : 'round'}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------

function MarkupView({
  object,
  layout,
  selected,
  interactive,
  onPointerDown,
}: {
  object: MarkupObject;
  layout: PageLayout;
  selected: boolean;
  interactive: boolean;
  onPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <>
      {object.quads.map((quad, i) => {
        const style = objectBoxStyle(quad, 0, layout);
        const isHighlight = object.markup === 'highlight';

        return (
          <div
            key={i}
            data-object-id={object.id}
            style={{
              ...style,
              // Multiply keeps a highlight readable over the text it marks,
              // exactly as the exported annotation does.
              mixBlendMode: isHighlight ? 'multiply' : 'normal',
              backgroundColor: isHighlight ? withAlpha(object.color, object.opacity) : 'transparent',
            }}
            onPointerDown={interactive && !object.locked ? onPointerDown : undefined}
            className={cn(
              interactive && !object.locked ? 'cursor-move' : 'pointer-events-none',
              selected && 'outline outline-1 outline-accent/70',
            )}
          >
            {!isHighlight && (
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  height: Math.max(1, quad.height * 0.07 * layout.scale),
                  backgroundColor: object.color,
                  opacity: object.opacity,
                  // Underline sits near the baseline; strikethrough at mid-height.
                  top: object.markup === 'underline' ? '88%' : '52%',
                }}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------------
// Note and redaction
// ---------------------------------------------------------------------------

function NoteView({ object, layout }: { object: NoteObject; layout: PageLayout }) {
  return (
    <div
      className="h-full w-full overflow-hidden rounded-sm border shadow-sm"
      style={{
        backgroundColor: object.color,
        borderColor: withAlpha(object.color, 0.7),
        padding: 6 * layout.scale,
        fontSize: 9 * layout.scale,
        lineHeight: 1.25,
        color: '#1a1a1a',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'break-word',
      }}
    >
      {object.text}
    </div>
  );
}

function RedactionView({ object, layout }: { object: RedactionObject; layout: PageLayout }) {
  return (
    <div
      className="grid h-full w-full place-items-center overflow-hidden"
      style={{ backgroundColor: object.fillColor }}
      // The mode is a real semantic difference, so it is announced rather than
      // conveyed only by the dashed border below.
      aria-label={object.mode === 'remove' ? 'Permanent redaction' : 'Visual cover'}
    >
      {object.mode === 'cover' && (
        <span
          className="pointer-events-none absolute inset-0 border-2 border-dashed"
          style={{ borderColor: withAlpha('#ffffff', 0.5) }}
          aria-hidden="true"
        />
      )}
      {object.label.trim() && (
        <span
          className="truncate px-1 font-semibold"
          style={{
            color: object.labelColor,
            fontSize: Math.min(12, object.rect.height * 0.55) * layout.scale,
          }}
        >
          {object.label}
        </span>
      )}
    </div>
  );
}
