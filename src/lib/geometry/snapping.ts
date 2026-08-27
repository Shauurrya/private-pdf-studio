import type { PageRect, Size } from '@/types/geometry';

/**
 * Snapping and alignment guides.
 *
 * Pure functions over rectangles in PAGE space, deliberately independent of
 * React and of the pointer code, because this is the logic most likely to be
 * subtly wrong and it is far easier to prove correct in a unit test than by
 * dragging things around.
 *
 * The threshold is expressed in *screen* pixels and converted to points by the
 * caller. A fixed point threshold would feel sticky when zoomed out and
 * unusable when zoomed in, because what the user is judging is the distance
 * their finger or cursor has to travel.
 */

export type GuideAxis = 'x' | 'y';

export interface AlignmentGuide {
  readonly axis: GuideAxis;
  /** Position in PAGE space along that axis. */
  readonly position: number;
  /** Extent of the guide line, so it only spans the relevant region. */
  readonly from: number;
  readonly to: number;
  readonly kind: 'edge' | 'center' | 'page';
}

export interface SnapCandidate {
  readonly position: number;
  readonly kind: AlignmentGuide['kind'];
  /** Span of the object that produced this candidate, for drawing the guide. */
  readonly from: number;
  readonly to: number;
}

export interface SnapResult {
  /** Offset to add to the moving rect. */
  readonly dx: number;
  readonly dy: number;
  readonly guides: readonly AlignmentGuide[];
}

/** Collects the x/y positions worth snapping to. */
export function collectSnapTargets(
  pageSize: Size,
  others: readonly PageRect[],
): { x: SnapCandidate[]; y: SnapCandidate[] } {
  const x: SnapCandidate[] = [
    { position: 0, kind: 'page', from: 0, to: pageSize.height },
    { position: pageSize.width / 2, kind: 'page', from: 0, to: pageSize.height },
    { position: pageSize.width, kind: 'page', from: 0, to: pageSize.height },
  ];
  const y: SnapCandidate[] = [
    { position: 0, kind: 'page', from: 0, to: pageSize.width },
    { position: pageSize.height / 2, kind: 'page', from: 0, to: pageSize.width },
    { position: pageSize.height, kind: 'page', from: 0, to: pageSize.width },
  ];

  for (const rect of others) {
    x.push(
      { position: rect.x, kind: 'edge', from: rect.y, to: rect.y + rect.height },
      { position: rect.x + rect.width / 2, kind: 'center', from: rect.y, to: rect.y + rect.height },
      { position: rect.x + rect.width, kind: 'edge', from: rect.y, to: rect.y + rect.height },
    );
    y.push(
      { position: rect.y, kind: 'edge', from: rect.x, to: rect.x + rect.width },
      { position: rect.y + rect.height / 2, kind: 'center', from: rect.x, to: rect.x + rect.width },
      { position: rect.y + rect.height, kind: 'edge', from: rect.x, to: rect.x + rect.width },
    );
  }

  return { x, y };
}

/**
 * Finds the nearest snap for a moving rectangle.
 *
 * All three of the rect's positions on each axis (leading edge, centre,
 * trailing edge) are tested against every candidate, and the single closest
 * match per axis wins. Testing only the leading edge is the common shortcut and
 * it makes centring an object on the page impossible.
 */
export function snapRect(
  moving: PageRect,
  targets: { x: readonly SnapCandidate[]; y: readonly SnapCandidate[] },
  thresholdPt: number,
): SnapResult {
  const guides: AlignmentGuide[] = [];

  const probesX = [moving.x, moving.x + moving.width / 2, moving.x + moving.width];
  const probesY = [moving.y, moving.y + moving.height / 2, moving.y + moving.height];

  const best = (probes: number[], candidates: readonly SnapCandidate[]) => {
    let bestDelta = Infinity;
    let bestCandidate: SnapCandidate | null = null;
    for (const candidate of candidates) {
      for (const probe of probes) {
        const delta = candidate.position - probe;
        if (Math.abs(delta) < Math.abs(bestDelta)) {
          bestDelta = delta;
          bestCandidate = candidate;
        }
      }
    }
    return Math.abs(bestDelta) <= thresholdPt && bestCandidate
      ? { delta: bestDelta, candidate: bestCandidate }
      : null;
  };

  const matchX = best(probesX, targets.x);
  const matchY = best(probesY, targets.y);

  if (matchX) {
    guides.push({
      axis: 'x',
      position: matchX.candidate.position,
      from: Math.min(matchX.candidate.from, moving.y),
      to: Math.max(matchX.candidate.to, moving.y + moving.height),
      kind: matchX.candidate.kind,
    });
  }
  if (matchY) {
    guides.push({
      axis: 'y',
      position: matchY.candidate.position,
      from: Math.min(matchY.candidate.from, moving.x),
      to: Math.max(matchY.candidate.to, moving.x + moving.width),
      kind: matchY.candidate.kind,
    });
  }

  return { dx: matchX?.delta ?? 0, dy: matchY?.delta ?? 0, guides };
}

/** Rounds a rect to a grid, used when the optional grid is switched on. */
export function snapToGrid(rect: PageRect, gridPt: number): PageRect {
  if (gridPt <= 0) return rect;
  const round = (v: number) => Math.round(v / gridPt) * gridPt;
  return { x: round(rect.x), y: round(rect.y), width: rect.width, height: rect.height };
}

export const DEFAULT_GRID_PT = 12;
/** Screen pixels within which a snap engages. */
export const SNAP_THRESHOLD_PX = 6;

/**
 * Applies a resize handle to a rectangle.
 *
 * Works in the object's own unrotated frame; the caller is responsible for
 * mapping the pointer delta into that frame first, which is what makes resizing
 * a rotated object drag in the direction the handle points rather than in
 * screen axes.
 *
 * A minimum size is enforced so a box cannot be collapsed to nothing and become
 * impossible to grab again. `preserveAspect` locks the ratio for corner handles,
 * which is what images and signatures want by default.
 */
export function applyResize(
  original: PageRect,
  handle: string,
  dx: number,
  dy: number,
  options: { preserveAspect?: boolean; minSize?: number } = {},
): PageRect {
  const min = options.minSize ?? 8;
  let { x, y, width, height } = original;

  const affectsLeft = handle.includes('w');
  const affectsRight = handle.includes('e');
  const affectsTop = handle.includes('n');
  const affectsBottom = handle.includes('s');

  if (affectsLeft) {
    const next = Math.min(dx, width - min);
    x += next;
    width -= next;
  }
  if (affectsRight) {
    width = Math.max(min, width + dx);
  }
  if (affectsTop) {
    const next = Math.min(dy, height - min);
    y += next;
    height -= next;
  }
  if (affectsBottom) {
    height = Math.max(min, height + dy);
  }

  if (options.preserveAspect && affectsLeft !== affectsRight && affectsTop !== affectsBottom) {
    const ratio = original.width / Math.max(original.height, 1e-6);
    // Drive the smaller relative change from the larger one so the corner
    // tracks the pointer on its dominant axis.
    if (Math.abs(width / Math.max(original.width, 1e-6) - 1) > Math.abs(height / Math.max(original.height, 1e-6) - 1)) {
      const nextHeight = Math.max(min, width / ratio);
      if (affectsTop) y += height - nextHeight;
      height = nextHeight;
    } else {
      const nextWidth = Math.max(min, height * ratio);
      if (affectsLeft) x += width - nextWidth;
      width = nextWidth;
    }
  }

  return { x, y, width: Math.max(min, width), height: Math.max(min, height) };
}

/** Angle in degrees from a centre to a point, clockwise, y down, 0 = up. */
export function angleFromCenter(
  center: { x: number; y: number },
  point: { x: number; y: number },
): number {
  return (Math.atan2(point.x - center.x, center.y - point.y) * 180) / Math.PI;
}

/** Rotation snapping, so 0/45/90 and friends are easy to hit exactly. */
export function snapAngle(angle: number, enabled: boolean, stepDeg = 15, thresholdDeg = 4): number {
  if (!enabled) return angle;
  const nearest = Math.round(angle / stepDeg) * stepDeg;
  return Math.abs(angle - nearest) <= thresholdDeg ? nearest : angle;
}
