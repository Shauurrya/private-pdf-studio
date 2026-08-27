'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import type { ObjectId, WorkingPage } from '@/types/document';
import type { PageRect, PagePoint } from '@/types/geometry';
import type { ResizeHandle } from '@/types/editor';
import type { EditorObject } from '@/types/objects';
import { preservesAspectRatio } from '@/types/objects';
import { rectFromCorners, rectsIntersect, rotatePointAround } from '@/types/geometry';
import { type PageLayout, pageRectToScreen, screenToPage } from '@/lib/coordinates';
import {
  type AlignmentGuide,
  DEFAULT_GRID_PT,
  SNAP_THRESHOLD_PX,
  angleFromCenter,
  applyResize,
  collectSnapTargets,
  snapAngle,
  snapRect,
  snapToGrid,
} from '@/lib/geometry/snapping';
import {
  createInkObject,
  createMarkupObject,
  createNoteObject,
  createRedactionObject,
  createShapeObject,
  createTextObject,
  defaultTextRect,
  normalizePoints,
  strokeBounds,
} from '@/lib/editor/factories';
import { textInRegion } from '@/lib/pdf/text';
import { cn } from '@/lib/utils/cn';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { ObjectView } from './ObjectView';
import { GuideLine, MarqueeBox, SelectionHandles } from './SelectionHandles';

/**
 * The interactive layer over one page.
 *
 * Owns a small gesture state machine. Every gesture follows the same shape:
 * pointerdown captures the pointer and records the starting state, pointermove
 * computes against that starting state (never incrementally, which would
 * accumulate rounding error over a long drag), and pointerup commits.
 *
 * Pointer events rather than mouse or touch events, deliberately - one code
 * path covers mouse, pen and finger, and pointer capture means a drag that
 * leaves the page still tracks correctly.
 */

type Gesture =
  | { kind: 'none' }
  | { kind: 'move'; start: PagePoint; originals: readonly { id: ObjectId; rect: PageRect }[] }
  | {
      kind: 'resize';
      handle: ResizeHandle;
      start: PagePoint;
      objectId: ObjectId;
      original: PageRect;
      rotation: number;
      preserveAspect: boolean;
    }
  | { kind: 'rotate'; objectId: ObjectId; center: PagePoint; startAngle: number; original: number }
  | { kind: 'endpoint'; objectId: ObjectId; which: 'from' | 'to'; rect: PageRect }
  | { kind: 'draw'; start: PagePoint; current: PagePoint }
  | { kind: 'ink'; points: PagePoint[] }
  | { kind: 'marquee'; start: PagePoint; current: PagePoint };

export interface PageOverlayProps {
  readonly page: WorkingPage;
  readonly layout: PageLayout;
  readonly pageNumber: number;
  readonly objects: readonly EditorObject[];
}

export function PageOverlay({ page, layout, pageNumber, objects }: PageOverlayProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture>({ kind: 'none' });
  const [preview, setPreview] = useState<Gesture>({ kind: 'none' });
  const [guides, setGuides] = useState<readonly AlignmentGuide[]>([]);

  const tool = useUiStore((s) => s.tool);
  const toolSettings = useUiStore((s) => s.toolSettings);
  const selection = useUiStore((s) => s.selection);
  const snapEnabled = useUiStore((s) => s.view.snapEnabled);
  const showGrid = useUiStore((s) => s.view.showGrid);
  const selectObjects = useUiStore((s) => s.selectObjects);
  const setEditingObject = useUiStore((s) => s.setEditingObject);
  const setInteracting = useUiStore((s) => s.setInteracting);
  const setTool = useUiStore((s) => s.setTool);

  const addObject = useDocumentStore((s) => s.addObject);
  const updateObject = useDocumentStore((s) => s.updateObject);
  const updateObjects = useDocumentStore((s) => s.updateObjects);
  const textLayer = useDocumentStore((s) => s.textLayers.get(page.id));

  const selectedIds = useMemo(() => new Set(selection.objectIds), [selection.objectIds]);
  const snapThresholdPt = SNAP_THRESHOLD_PX / layout.scale;

  /** Pointer position in PAGE space, relative to this page's element. */
  const toPage = useCallback(
    (event: { clientX: number; clientY: number }): PagePoint => {
      const host = hostRef.current;
      if (!host) return { x: 0, y: 0 };
      const box = host.getBoundingClientRect();
      return screenToPage({ x: event.clientX - box.left, y: event.clientY - box.top }, layout);
    },
    [layout],
  );

  const snapTargets = useMemo(
    () =>
      collectSnapTargets(
        page.baseSize,
        objects.filter((o) => !selectedIds.has(o.id)).map((o) => o.rect),
      ),
    [page.baseSize, objects, selectedIds],
  );

  const beginGesture = useCallback(
    (gesture: Gesture, event: React.PointerEvent) => {
      gestureRef.current = gesture;
      setPreview(gesture);
      setInteracting(true);
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    },
    [setInteracting],
  );

  const endGesture = useCallback(() => {
    gestureRef.current = { kind: 'none' };
    setPreview({ kind: 'none' });
    setGuides([]);
    setInteracting(false);
  }, [setInteracting]);

  // ---- object pointer down (move / select) --------------------------------

  const onObjectPointerDown = useCallback(
    (object: EditorObject) => (event: React.PointerEvent<HTMLDivElement>) => {
      if (tool !== 'select' || object.locked) return;
      event.stopPropagation();

      const additive = event.shiftKey || event.metaKey || event.ctrlKey;
      const alreadySelected = selectedIds.has(object.id);

      if (additive) {
        selectObjects([object.id], 'toggle');
      } else if (!alreadySelected) {
        selectObjects([object.id], 'replace');
      }

      // Move whatever ends up selected, which includes the rest of a
      // multi-selection when the user grabs one of its members.
      const movingIds = additive || !alreadySelected ? [object.id] : selection.objectIds;
      const originals = objects
        .filter((o) => movingIds.includes(o.id) && !o.locked)
        .map((o) => ({ id: o.id, rect: o.rect }));

      beginGesture({ kind: 'move', start: toPage(event), originals }, event);
    },
    [tool, selectedIds, selection.objectIds, objects, selectObjects, beginGesture, toPage],
  );

  const onHandlePointerDown = useCallback(
    (object: EditorObject) => (handle: ResizeHandle, event: React.PointerEvent) => {
      if (handle === 'rotate') {
        beginGesture(
          {
            kind: 'rotate',
            objectId: object.id,
            center: {
              x: object.rect.x + object.rect.width / 2,
              y: object.rect.y + object.rect.height / 2,
            },
            startAngle: angleFromCenter(
              {
                x: object.rect.x + object.rect.width / 2,
                y: object.rect.y + object.rect.height / 2,
              },
              toPage(event),
            ),
            original: object.rotation,
          },
          event,
        );
        return;
      }

      if (handle === 'line-from' || handle === 'line-to') {
        beginGesture(
          {
            kind: 'endpoint',
            objectId: object.id,
            which: handle === 'line-from' ? 'from' : 'to',
            rect: object.rect,
          },
          event,
        );
        return;
      }

      beginGesture(
        {
          kind: 'resize',
          handle,
          start: toPage(event),
          objectId: object.id,
          original: object.rect,
          rotation: object.rotation,
          preserveAspect: preservesAspectRatio(object) && !event.altKey,
        },
        event,
      );
    },
    [beginGesture, toPage],
  );

  // ---- background pointer down (tool actions) -----------------------------

  const onBackgroundPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      // Only the primary button starts a gesture; right-click is for menus.
      if (event.button !== 0) return;
      const at = toPage(event);

      switch (tool) {
        case 'select':
          if (!event.shiftKey) selectObjects([], 'replace');
          beginGesture({ kind: 'marquee', start: at, current: at }, event);
          break;

        case 'text': {
          const rect = defaultTextRect(at, toolSettings.text.fontSize);
          const object = createTextObject(page.id, rect, toolSettings.text);
          addObject(object);
          selectObjects([object.id], 'replace');
          setEditingObject(object.id);
          setTool('select');
          break;
        }

        case 'note': {
          const object = createNoteObject(page.id, at, toolSettings.note);
          addObject(object);
          selectObjects([object.id], 'replace');
          setEditingObject(object.id);
          setTool('select');
          break;
        }

        case 'draw':
        case 'highlight':
          beginGesture({ kind: 'ink', points: [at] }, event);
          break;

        case 'shape':
        case 'redact':
        case 'markup':
          beginGesture({ kind: 'draw', start: at, current: at }, event);
          break;

        default:
          break;
      }
    },
    [
      tool,
      toPage,
      selectObjects,
      beginGesture,
      toolSettings,
      page.id,
      addObject,
      setEditingObject,
      setTool,
    ],
  );

  // ---- pointer move --------------------------------------------------------

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const gesture = gestureRef.current;
      if (gesture.kind === 'none') return;
      const at = toPage(event);

      switch (gesture.kind) {
        case 'move': {
          const dx = at.x - gesture.start.x;
          const dy = at.y - gesture.start.y;

          const first = gesture.originals[0];
          let adjustX = 0;
          let adjustY = 0;

          if (first && snapEnabled && !event.altKey) {
            const moved: PageRect = { ...first.rect, x: first.rect.x + dx, y: first.rect.y + dy };
            const snapped = snapRect(moved, snapTargets, snapThresholdPt);
            adjustX = snapped.dx;
            adjustY = snapped.dy;
            setGuides(snapped.guides);
          } else {
            setGuides([]);
          }

          updateObjects(
            gesture.originals.map(({ id, rect }) => {
              let next: PageRect = {
                ...rect,
                x: rect.x + dx + adjustX,
                y: rect.y + dy + adjustY,
              };
              if (showGrid && !event.altKey) next = snapToGrid(next, DEFAULT_GRID_PT);
              return { id, patch: { rect: next } };
            }),
            'Move object',
          );
          break;
        }

        case 'resize': {
          // The pointer delta is rotated into the object's own frame, so a
          // handle on a rotated box resizes along the direction it points.
          const raw = { x: at.x - gesture.start.x, y: at.y - gesture.start.y };
          const local = rotatePointAround(raw, { x: 0, y: 0 }, -gesture.rotation);
          const next = applyResize(gesture.original, gesture.handle, local.x, local.y, {
            preserveAspect: gesture.preserveAspect || event.shiftKey,
          });
          updateObject(gesture.objectId, { rect: next }, 'Resize object');
          break;
        }

        case 'rotate': {
          const angle = angleFromCenter(gesture.center, at);
          const delta = angle - gesture.startAngle;
          const next = snapAngle(gesture.original + delta, snapEnabled !== event.altKey);
          updateObject(gesture.objectId, { rotation: next }, 'Rotate object');
          break;
        }

        case 'endpoint': {
          const rect = gesture.rect;
          const fraction = {
            x: (at.x - rect.x) / Math.max(rect.width, 1e-6),
            y: (at.y - rect.y) / Math.max(rect.height, 1e-6),
          };
          updateObject(
            gesture.objectId,
            gesture.which === 'from' ? { from: fraction } : { to: fraction },
            'Adjust line',
          );
          break;
        }

        case 'ink': {
          const points = gesture.points;
          const last = points[points.length - 1];
          // Sub-pixel samples add nothing but bytes in the exported path.
          if (!last || Math.hypot(at.x - last.x, at.y - last.y) > 0.75 / layout.scale) {
            points.push(at);
            setPreview({ kind: 'ink', points: [...points] });
          }
          break;
        }

        case 'draw':
        case 'marquee': {
          const next = { ...gesture, current: at };
          gestureRef.current = next;
          setPreview(next);
          break;
        }
      }
    },
    [
      toPage,
      snapEnabled,
      snapTargets,
      snapThresholdPt,
      showGrid,
      updateObject,
      updateObjects,
      layout.scale,
    ],
  );

  // ---- pointer up ----------------------------------------------------------

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const gesture = gestureRef.current;
      if (gesture.kind === 'none') return;

      if (gesture.kind === 'ink') {
        const bounds = strokeBounds(gesture.points, toolSettings.draw.strokeWidth);
        // Two samples is a tap, not a stroke; committing it would litter the
        // page with invisible dots.
        if (bounds && gesture.points.length >= 2) {
          const settings =
            tool === 'highlight'
              ? { ...toolSettings.draw, highlighter: true, color: toolSettings.markup.color }
              : toolSettings.draw;
          addObject(
            createInkObject(page.id, bounds, normalizePoints(gesture.points, bounds), settings),
          );
        }
      }

      if (gesture.kind === 'draw') {
        const rect = rectFromCorners(gesture.start, gesture.current);
        const isLine =
          tool === 'shape' &&
          (toolSettings.shape.shape === 'line' || toolSettings.shape.shape === 'arrow');

        if (rect.width > 2 || rect.height > 2 || isLine) {
          if (tool === 'shape') {
            // Endpoints follow the actual drag direction, so a line drawn up and
            // to the left points up and to the left.
            const from = {
              x: rect.width > 0 ? (gesture.start.x - rect.x) / rect.width : 0,
              y: rect.height > 0 ? (gesture.start.y - rect.y) / rect.height : 0,
            };
            const to = {
              x: rect.width > 0 ? (gesture.current.x - rect.x) / rect.width : 1,
              y: rect.height > 0 ? (gesture.current.y - rect.y) / rect.height : 1,
            };
            const object = createShapeObject(page.id, sized(rect), toolSettings.shape, { from, to });
            addObject(object);
            selectObjects([object.id], 'replace');
          } else if (tool === 'redact') {
            // Capturing the covered text is what lets the export verify, after
            // the fact, that the text really is gone.
            const covered = textLayer ? textInRegion(textLayer, rect) : '';
            const object = createRedactionObject(page.id, rect, toolSettings.redact, covered);
            addObject(object);
            selectObjects([object.id], 'replace');
          } else if (tool === 'markup' && textLayer) {
            const quads = textLayer.runs
              .filter((run) =>
                rectsIntersect(rect, {
                  x: run.x,
                  y: run.y,
                  width: run.width,
                  height: run.height,
                }),
              )
              .map((run) => ({ x: run.x, y: run.y, width: run.width, height: run.height }));
            const object = createMarkupObject(
              page.id,
              quads,
              toolSettings.markup,
              textInRegion(textLayer, rect),
            );
            if (object) {
              addObject(object);
              selectObjects([object.id], 'replace');
            }
          }
        }
      }

      if (gesture.kind === 'marquee') {
        const rect = rectFromCorners(gesture.start, gesture.current);
        if (rect.width > 2 && rect.height > 2) {
          const hits = objects
            .filter((o) => !o.locked && rectsIntersect(rect, o.rect))
            .map((o) => o.id);
          selectObjects(hits, event.shiftKey ? 'add' : 'replace');
        }
      }

      endGesture();
    },
    [
      tool,
      toolSettings,
      page.id,
      addObject,
      selectObjects,
      objects,
      textLayer,
      endGesture,
    ],
  );

  const interactive = tool === 'select';
  const cursor =
    tool === 'select'
      ? 'default'
      : tool === 'draw' || tool === 'highlight'
        ? 'crosshair'
        : tool === 'text'
          ? 'text'
          : 'crosshair';

  return (
    <div
      ref={hostRef}
      className={cn('absolute inset-0 touch-none-safe', showGrid && 'page-grid')}
      style={{
        cursor,
        backgroundSize: showGrid
          ? `${DEFAULT_GRID_PT * layout.scale}px ${DEFAULT_GRID_PT * layout.scale}px`
          : undefined,
      }}
      onPointerDown={onBackgroundPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={endGesture}
      // The page is a labelled region so screen reader users can navigate
      // between pages by landmark rather than by scrolling.
      role="group"
      aria-label={`Page ${pageNumber} content`}
    >
      {objects.map((object) => (
        <ObjectView
          key={object.id}
          object={object}
          layout={layout}
          selected={selectedIds.has(object.id)}
          editing={selection.editingObjectId === object.id}
          interactive={interactive}
          onPointerDown={onObjectPointerDown(object)}
          onDoubleClick={() => {
            if (object.kind === 'text' || object.kind === 'note') setEditingObject(object.id);
          }}
          onTextChange={(text) => updateObject(object.id, { text }, 'Edit text')}
          onTextCommit={() => setEditingObject(null)}
        />
      ))}

      {interactive &&
        objects
          .filter((o) => selectedIds.has(o.id))
          .map((object) => (
            <SelectionHandles
              key={`handles-${object.id}`}
              object={object}
              layout={layout}
              onHandlePointerDown={onHandlePointerDown(object)}
              dimmed={preview.kind !== 'none'}
            />
          ))}

      {guides.map((guide, i) => (
        <GuideLine key={`${guide.axis}-${i}`} {...guide} layout={layout} />
      ))}

      {preview.kind === 'marquee' && (
        <MarqueeBox rect={pageRectToScreen(rectFromCorners(preview.start, preview.current), layout)} />
      )}

      {preview.kind === 'draw' && <DrawPreview gesture={preview} layout={layout} tool={tool} />}

      {preview.kind === 'ink' && (
        <InkPreview
          points={preview.points}
          layout={layout}
          color={tool === 'highlight' ? toolSettings.markup.color : toolSettings.draw.color}
          strokeWidth={toolSettings.draw.strokeWidth}
          highlighter={tool === 'highlight' || toolSettings.draw.highlighter}
        />
      )}
    </div>
  );
}

/** Ensures a drawn box is never degenerate, which would break normalisation. */
function sized(rect: PageRect): PageRect {
  return { ...rect, width: Math.max(rect.width, 1), height: Math.max(rect.height, 1) };
}

function DrawPreview({
  gesture,
  layout,
  tool,
}: {
  gesture: { start: PagePoint; current: PagePoint };
  layout: PageLayout;
  tool: string;
}) {
  const screen = pageRectToScreen(rectFromCorners(gesture.start, gesture.current), layout);
  return (
    <div
      aria-hidden="true"
      style={{ position: 'absolute', left: screen.x, top: screen.y, width: screen.width, height: screen.height }}
      className={cn(
        'pointer-events-none border-2',
        tool === 'redact' ? 'border-danger bg-black/70' : 'border-accent bg-accent/10',
      )}
    />
  );
}

function InkPreview({
  points,
  layout,
  color,
  strokeWidth,
  highlighter,
}: {
  points: readonly PagePoint[];
  layout: PageLayout;
  color: string;
  strokeWidth: number;
  highlighter: boolean;
}) {
  if (points.length < 2) return null;
  const screen = points.map((p) => {
    const s = pageRectToScreen({ x: p.x, y: p.y, width: 0, height: 0 }, layout);
    return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
  });

  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
      <polyline
        points={screen.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth * layout.scale}
        strokeLinecap={highlighter ? 'butt' : 'round'}
        strokeLinejoin="round"
        opacity={highlighter ? 0.4 : 1}
      />
    </svg>
  );
}
