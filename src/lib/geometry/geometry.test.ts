import { describe, expect, it } from 'vitest';
import type { PageRect } from '@/types/geometry';
import {
  addRotation,
  clamp,
  intersectionArea,
  normalizeRect,
  normalizeRotation,
  rectContainsPoint,
  rectContainsRect,
  rectFromCorners,
  rectsIntersect,
  rotatedBounds,
  rotatePointAround,
  unionRects,
} from '@/types/geometry';
import { arrowHead, roundedRectPath, strokeToSvgPath } from './paths';
import {
  DEFAULT_GRID_PT,
  angleFromCenter,
  applyResize,
  collectSnapTargets,
  snapAngle,
  snapRect,
  snapToGrid,
} from './snapping';

describe('rotation helpers', () => {
  it('snaps and wraps into the quarter-turn domain', () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(44)).toBe(0);
    expect(normalizeRotation(46)).toBe(90);
  });

  it('adds rotations without escaping the domain', () => {
    expect(addRotation(270, 90)).toBe(0);
    expect(addRotation(0, -90)).toBe(270);
  });
});

describe('rect maths', () => {
  it('builds a normalised rect from any drag direction', () => {
    const a = rectFromCorners({ x: 100, y: 100 }, { x: 20, y: 40 });
    expect(a).toEqual({ x: 20, y: 40, width: 80, height: 60 });
  });

  it('normalises negative sizes by moving the origin', () => {
    expect(normalizeRect({ x: 50, y: 50, width: -20, height: -10 })).toEqual({
      x: 30,
      y: 40,
      width: 20,
      height: 10,
    });
  });

  it('tests containment and intersection', () => {
    const outer: PageRect = { x: 0, y: 0, width: 100, height: 100 };
    expect(rectContainsPoint(outer, { x: 50, y: 50 })).toBe(true);
    expect(rectContainsPoint(outer, { x: 150, y: 50 })).toBe(false);
    expect(rectContainsRect(outer, { x: 10, y: 10, width: 10, height: 10 })).toBe(true);
    expect(rectContainsRect(outer, { x: 95, y: 10, width: 10, height: 10 })).toBe(false);
    expect(rectsIntersect(outer, { x: 90, y: 90, width: 20, height: 20 })).toBe(true);
    expect(rectsIntersect(outer, { x: 200, y: 200, width: 10, height: 10 })).toBe(false);
  });

  it('computes overlap area', () => {
    expect(
      intersectionArea({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 10, height: 10 }),
    ).toBe(25);
    expect(
      intersectionArea({ x: 0, y: 0, width: 10, height: 10 }, { x: 50, y: 50, width: 10, height: 10 }),
    ).toBe(0);
  });

  it('unions rects, and returns null for none', () => {
    expect(unionRects([])).toBeNull();
    expect(
      unionRects([
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 20, y: 30, width: 10, height: 10 },
      ]),
    ).toEqual({ x: 0, y: 0, width: 30, height: 40 });
  });

  it('rotates a point about an origin, clockwise in a y-down space', () => {
    const rotated = rotatePointAround({ x: 10, y: 0 }, { x: 0, y: 0 }, 90);
    expect(rotated.x).toBeCloseTo(0, 6);
    expect(rotated.y).toBeCloseTo(10, 6);
  });

  it('computes the bounding box of a rotated rect', () => {
    // A square rotated 45 degrees has a bounding box sqrt(2) times as wide.
    const bounds = rotatedBounds({ x: 0, y: 0, width: 10, height: 10 }, 45);
    expect(bounds.width).toBeCloseTo(Math.SQRT2 * 10, 4);
    expect(bounds.height).toBeCloseTo(Math.SQRT2 * 10, 4);
  });

  it('leaves an unrotated rect alone', () => {
    expect(rotatedBounds({ x: 1, y: 2, width: 3, height: 4 }, 0)).toEqual({
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    });
  });

  it('clamps', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(50, 0, 10)).toBe(10);
  });
});

describe('snapping', () => {
  const pageSize = { width: 600, height: 800 };

  it('offers page edges and the page centre as targets', () => {
    const targets = collectSnapTargets(pageSize, []);
    expect(targets.x.map((t) => t.position)).toEqual([0, 300, 600]);
    expect(targets.y.map((t) => t.position)).toEqual([0, 400, 800]);
  });

  it('adds the edges and centre of every other object', () => {
    const targets = collectSnapTargets(pageSize, [{ x: 100, y: 200, width: 50, height: 40 }]);
    expect(targets.x.map((t) => t.position)).toContain(100);
    expect(targets.x.map((t) => t.position)).toContain(125);
    expect(targets.x.map((t) => t.position)).toContain(150);
  });

  it('snaps a near-miss onto the page centre', () => {
    const targets = collectSnapTargets(pageSize, []);
    // A 100-wide box whose centre sits 3pt left of the page centre.
    const moving: PageRect = { x: 247, y: 100, width: 100, height: 20 };
    const result = snapRect(moving, targets, 6);
    expect(result.dx).toBeCloseTo(3, 6);
    expect(result.guides.some((g) => g.axis === 'x' && g.kind === 'page')).toBe(true);
  });

  it('leaves a distant rect alone', () => {
    const targets = collectSnapTargets(pageSize, []);
    const result = snapRect({ x: 200, y: 300, width: 40, height: 20 }, targets, 6);
    expect(result.dx).toBe(0);
    expect(result.dy).toBe(0);
    expect(result.guides).toHaveLength(0);
  });

  it('aligns an edge to another object', () => {
    const targets = collectSnapTargets(pageSize, [{ x: 100, y: 50, width: 80, height: 30 }]);
    const result = snapRect({ x: 102, y: 200, width: 40, height: 20 }, targets, 6);
    expect(result.dx).toBeCloseTo(-2, 6);
  });

  it('rounds to the grid', () => {
    const snapped = snapToGrid({ x: 14, y: 25, width: 40, height: 20 }, DEFAULT_GRID_PT);
    expect(snapped.x % DEFAULT_GRID_PT).toBe(0);
    expect(snapped.y % DEFAULT_GRID_PT).toBe(0);
    // Size is never changed by a grid snap, only position.
    expect(snapped.width).toBe(40);
    expect(snapped.height).toBe(20);
  });
});

describe('resize', () => {
  const original: PageRect = { x: 100, y: 100, width: 200, height: 100 };

  it('grows from the south-east corner without moving the origin', () => {
    const next = applyResize(original, 'se', 50, 25);
    expect(next).toEqual({ x: 100, y: 100, width: 250, height: 125 });
  });

  it('moves the origin when dragging the north-west corner', () => {
    const next = applyResize(original, 'nw', 20, 10);
    expect(next).toEqual({ x: 120, y: 110, width: 180, height: 90 });
  });

  it('resizes on one axis only for an edge handle', () => {
    expect(applyResize(original, 'e', 30, 999)).toEqual({
      x: 100,
      y: 100,
      width: 230,
      height: 100,
    });
  });

  it('enforces a minimum size rather than collapsing', () => {
    const next = applyResize(original, 'se', -1000, -1000, { minSize: 8 });
    expect(next.width).toBe(8);
    expect(next.height).toBe(8);
  });

  it('does not let a west drag push the origin past the far edge', () => {
    const next = applyResize(original, 'w', 1000, 0, { minSize: 8 });
    expect(next.width).toBeGreaterThanOrEqual(8);
    expect(next.x).toBeLessThanOrEqual(original.x + original.width);
  });

  it('preserves the aspect ratio on a corner when asked', () => {
    const next = applyResize(original, 'se', 100, 0, { preserveAspect: true });
    expect(next.width / next.height).toBeCloseTo(original.width / original.height, 4);
  });
});

describe('angles', () => {
  it('measures clockwise from straight up', () => {
    const centre = { x: 0, y: 0 };
    expect(angleFromCenter(centre, { x: 0, y: -10 })).toBeCloseTo(0, 6);
    expect(angleFromCenter(centre, { x: 10, y: 0 })).toBeCloseTo(90, 6);
    expect(angleFromCenter(centre, { x: 0, y: 10 })).toBeCloseTo(180, 6);
  });

  it('snaps near a multiple of the step, and not otherwise', () => {
    expect(snapAngle(43, true)).toBe(45);
    expect(snapAngle(38, true)).toBe(38);
    expect(snapAngle(43, false)).toBe(43);
  });
});

describe('path building', () => {
  it('returns null for an empty stroke', () => {
    expect(strokeToSvgPath([], 100, 100)).toBeNull();
  });

  it('emits a visible segment for a single tap', () => {
    const path = strokeToSvgPath([{ x: 0.5, y: 0.5 }], 100, 100);
    expect(path).toContain('M 50 50');
    expect(path).toContain('L');
  });

  it('emits a straight line for two points', () => {
    expect(strokeToSvgPath([{ x: 0, y: 0 }, { x: 1, y: 1 }], 100, 200)).toBe('M 0 0 L 100 200');
  });

  it('smooths three or more points with quadratic curves', () => {
    const path = strokeToSvgPath(
      [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.5 },
        { x: 1, y: 0 },
      ],
      100,
      100,
    );
    expect(path).toContain('Q');
    expect(path?.startsWith('M 0 0')).toBe(true);
  });

  it('scales normalised points by the box, so a stretch does not shear', () => {
    const wide = strokeToSvgPath([{ x: 0, y: 0 }, { x: 1, y: 1 }], 200, 100);
    expect(wide).toBe('M 0 0 L 200 100');
  });

  it('closes a rounded rectangle path', () => {
    const path = roundedRectPath(100, 50, 10);
    expect(path.startsWith('M 10 0')).toBe(true);
    expect(path.endsWith('Z')).toBe(true);
    expect(path).toContain('A 10 10');
  });

  it('degrades a zero radius to a plain rectangle', () => {
    expect(roundedRectPath(100, 50, 0)).toBe('M 0 0 H 100 V 50 H 0 Z');
  });

  it('clamps the radius to half the shorter side', () => {
    // A 20x10 box cannot have a 40pt radius; it becomes 5.
    expect(roundedRectPath(20, 10, 40)).toContain('A 5 5');
  });

  it('returns no arrow head for a zero-length arrow', () => {
    expect(arrowHead({ x: 10, y: 10 }, { x: 10, y: 10 }, 2)).toBeNull();
  });

  it('places both barbs behind the tip', () => {
    const head = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 2);
    expect(head).not.toBeNull();
    expect(head?.tip).toEqual({ x: 100, y: 0 });
    for (const barb of head?.barbs ?? []) {
      expect(barb.x).toBeLessThan(100);
    }
    // Symmetric about the arrow's axis.
    const [a, b] = head?.barbs ?? [];
    expect((a?.y ?? 0) + (b?.y ?? 0)).toBeCloseTo(0, 6);
  });
});
