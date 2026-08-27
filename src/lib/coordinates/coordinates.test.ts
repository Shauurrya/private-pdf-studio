import { describe, expect, it } from 'vitest';
import type { PagePoint, PageRect, PdfPoint, Rotation } from '@/types/geometry';
import {
  type PageLayout,
  type PdfPageGeometry,
  CSS_PX_PER_POINT,
  canvasSizePx,
  displaySizePt,
  fitPageScale,
  fitWidthScale,
  localTopLeftToPdf,
  objectRotationToPdfDegrees,
  pageRectToPdf,
  pageRectToScreen,
  pageToPdf,
  pageToScreen,
  pdfRectToPage,
  pdfToPage,
  rotatedOriginBottomLeft,
  rotatedOriginTopLeft,
  screenRectToPage,
  screenToPage,
  screenToPdf,
  zoomToScale,
} from './index';

/**
 * The coordinate system is the piece of this app most likely to be subtly
 * wrong and least likely to be caught by eye: a sign error puts a signature a
 * few points off, or mirrors it on rotated pages only. These tests pin the
 * behaviour down with round-trips and with hand-checked corner mappings.
 */

const ROTATIONS: Rotation[] = [0, 90, 180, 270];

function layout(overrides: Partial<PageLayout> = {}): PageLayout {
  return {
    baseSize: { width: 400, height: 600 },
    rotation: 0,
    scale: 1,
    dpr: 1,
    offset: { x: 0, y: 0 },
    ...overrides,
  };
}

function closeTo(actual: { x: number; y: number }, expected: { x: number; y: number }, precision = 6) {
  expect(actual.x).toBeCloseTo(expected.x, precision);
  expect(actual.y).toBeCloseTo(expected.y, precision);
}

describe('display size', () => {
  it('swaps width and height only on quarter turns', () => {
    expect(displaySizePt({ baseSize: { width: 400, height: 600 }, rotation: 0 })).toEqual({ width: 400, height: 600 });
    expect(displaySizePt({ baseSize: { width: 400, height: 600 }, rotation: 90 })).toEqual({ width: 600, height: 400 });
    expect(displaySizePt({ baseSize: { width: 400, height: 600 }, rotation: 180 })).toEqual({ width: 400, height: 600 });
    expect(displaySizePt({ baseSize: { width: 400, height: 600 }, rotation: 270 })).toEqual({ width: 600, height: 400 });
  });

  it('rounds the canvas backing store, which must be integral', () => {
    const size = canvasSizePx(layout({ scale: 1.333333, dpr: 2 }));
    expect(Number.isInteger(size.width)).toBe(true);
    expect(Number.isInteger(size.height)).toBe(true);
  });
});

describe('screen <-> page', () => {
  it('round-trips at every rotation, scale and offset', () => {
    const point: PagePoint = { x: 123.5, y: 456.25 };
    for (const rotation of ROTATIONS) {
      for (const scale of [0.5, 1, 2.75]) {
        const l = layout({ rotation, scale, offset: { x: 37, y: -12 } });
        closeTo(screenToPage(pageToScreen(point, l), l), point);
      }
    }
  });

  it('maps the page origin to the expected screen corner under rotation', () => {
    // At 90 degrees clockwise the page's top-left corner ends up top-right.
    const l = layout({ rotation: 90 });
    const atOrigin = pageToScreen({ x: 0, y: 0 }, l);
    const display = displaySizePt(l);
    closeTo(atOrigin, { x: display.width, y: 0 });
  });

  it('applies zoom as a pure multiplier', () => {
    const a = pageToScreen({ x: 100, y: 100 }, layout({ scale: 1 }));
    const b = pageToScreen({ x: 100, y: 100 }, layout({ scale: 2 }));
    expect(b.x).toBeCloseTo(a.x * 2, 6);
    expect(b.y).toBeCloseTo(a.y * 2, 6);
  });
});

describe('page <-> pdf', () => {
  const geometries: { rotation: Rotation; geom: PdfPageGeometry }[] = ROTATIONS.map((rotation) => ({
    rotation,
    geom: { mediaBox: { width: 400, height: 600 }, intrinsicRotation: rotation },
  }));

  it('round-trips at every intrinsic rotation', () => {
    for (const { geom } of geometries) {
      const display = displaySizePt({ baseSize: { width: 400, height: 600 }, rotation: geom.intrinsicRotation });
      // Probe a point that is inside the page for every rotation.
      const point: PagePoint = { x: display.width * 0.31, y: display.height * 0.67 };
      closeTo(pdfToPage(pageToPdf(point, geom), geom), point);
    }
  });

  it('flips y with no intrinsic rotation', () => {
    const geom: PdfPageGeometry = { mediaBox: { width: 400, height: 600 }, intrinsicRotation: 0 };
    // PAGE top-left is PDF bottom-left's opposite corner in y.
    closeTo(pageToPdf({ x: 0, y: 0 }, geom), { x: 0, y: 600 });
    closeTo(pageToPdf({ x: 400, y: 600 }, geom), { x: 400, y: 0 });
  });

  it('maps the displayed top-left corner to the corner a viewer would rotate into place', () => {
    const W = 400;
    const H = 600;
    // 90 clockwise brings the unrotated BOTTOM-LEFT to the displayed top-left.
    closeTo(
      pageToPdf({ x: 0, y: 0 }, { mediaBox: { width: W, height: H }, intrinsicRotation: 90 }),
      { x: 0, y: 0 },
    );
    // 180 brings the unrotated BOTTOM-RIGHT to the displayed top-left.
    closeTo(
      pageToPdf({ x: 0, y: 0 }, { mediaBox: { width: W, height: H }, intrinsicRotation: 180 }),
      { x: W, y: 0 },
    );
    // 270 brings the unrotated TOP-RIGHT to the displayed top-left.
    closeTo(
      pageToPdf({ x: 0, y: 0 }, { mediaBox: { width: W, height: H }, intrinsicRotation: 270 }),
      { x: W, y: H },
    );
  });

  it('keeps converted points inside the media box', () => {
    for (const { geom } of geometries) {
      const display = displaySizePt({ baseSize: { width: 400, height: 600 }, rotation: geom.intrinsicRotation });
      for (const [px, py] of [
        [0, 0],
        [display.width, 0],
        [0, display.height],
        [display.width, display.height],
      ] as const) {
        const pdf: PdfPoint = pageToPdf({ x: px, y: py }, geom);
        expect(pdf.x).toBeGreaterThanOrEqual(-1e-9);
        expect(pdf.x).toBeLessThanOrEqual(geom.mediaBox.width + 1e-9);
        expect(pdf.y).toBeGreaterThanOrEqual(-1e-9);
        expect(pdf.y).toBeLessThanOrEqual(geom.mediaBox.height + 1e-9);
      }
    }
  });
});

describe('rect conversion', () => {
  it('never produces a negative size, even on quarter turns', () => {
    const rect: PageRect = { x: 10, y: 20, width: 100, height: 50 };
    for (const rotation of ROTATIONS) {
      const screen = pageRectToScreen(rect, layout({ rotation, scale: 1.5 }));
      expect(screen.width).toBeGreaterThan(0);
      expect(screen.height).toBeGreaterThan(0);

      const pdf = pageRectToPdf(rect, { mediaBox: { width: 400, height: 600 }, intrinsicRotation: rotation });
      expect(pdf.width).toBeGreaterThan(0);
      expect(pdf.height).toBeGreaterThan(0);
    }
  });

  it('preserves area through a page-space round-trip', () => {
    const rect: PageRect = { x: 10, y: 20, width: 100, height: 50 };
    for (const rotation of ROTATIONS) {
      const geom: PdfPageGeometry = { mediaBox: { width: 400, height: 600 }, intrinsicRotation: rotation };
      const back = pdfRectToPage(pageRectToPdf(rect, geom), geom);
      expect(back.width * back.height).toBeCloseTo(rect.width * rect.height, 6);
    }
  });

  it('round-trips screen rects', () => {
    const rect: PageRect = { x: 10, y: 20, width: 100, height: 50 };
    for (const rotation of ROTATIONS) {
      const l = layout({ rotation, scale: 2 });
      const back = screenRectToPage(pageRectToScreen(rect, l), l);
      expect(back.x).toBeCloseTo(rect.x, 6);
      expect(back.y).toBeCloseTo(rect.y, 6);
      expect(back.width).toBeCloseTo(rect.width, 6);
      expect(back.height).toBeCloseTo(rect.height, 6);
    }
  });
});

describe('screenToPdf composition', () => {
  it('equals the two-step conversion', () => {
    const l = layout({ rotation: 90, scale: 1.25, offset: { x: 10, y: 5 } });
    const geom: PdfPageGeometry = { mediaBox: { width: 400, height: 600 }, intrinsicRotation: 270 };
    const screen = { x: 200, y: 300 };
    closeTo(screenToPdf(screen, l, geom), pageToPdf(screenToPage(screen, l), geom));
  });
});

describe('object rotation', () => {
  it('turns a clockwise screen rotation into a negative pdf angle', () => {
    const geom: PdfPageGeometry = { mediaBox: { width: 400, height: 600 }, intrinsicRotation: 0 };
    // 30 degrees clockwise on screen is 330 (i.e. -30) counter-clockwise in PDF.
    expect(objectRotationToPdfDegrees(30, geom)).toBeCloseTo(330, 6);
  });

  it('cancels the intrinsic page rotation for an unrotated object', () => {
    const geom: PdfPageGeometry = { mediaBox: { width: 400, height: 600 }, intrinsicRotation: 90 };
    // Drawn at +90 so the viewer's own 90 clockwise turn brings it upright.
    expect(objectRotationToPdfDegrees(0, geom)).toBeCloseTo(90, 6);
  });

  it('always returns a value in [0, 360)', () => {
    const geom: PdfPageGeometry = { mediaBox: { width: 1, height: 1 }, intrinsicRotation: 0 };
    for (const angle of [-720, -45, 0, 45, 359, 361, 1080]) {
      const value = objectRotationToPdfDegrees(angle, geom);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(360);
    }
  });
});

describe('rotated drawing origins', () => {
  const rect = { x: 100, y: 200, width: 80, height: 40 };

  it('returns the plain corners when unrotated', () => {
    closeTo(rotatedOriginBottomLeft(rect, 0), { x: 100, y: 200 });
    closeTo(rotatedOriginTopLeft(rect, 0), { x: 100, y: 240 });
  });

  it('keeps the box centre fixed under rotation', () => {
    const centre = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    for (const angle of [0, 30, 90, 180, 270]) {
      const origin = rotatedOriginBottomLeft(rect, angle);
      // The origin sits half a diagonal from the centre, whatever the angle.
      const distance = Math.hypot(origin.x - centre.x, origin.y - centre.y);
      expect(distance).toBeCloseTo(Math.hypot(rect.width / 2, rect.height / 2), 6);
    }
  });

  it('places local-frame points consistently with the top-left origin', () => {
    // The local origin itself must land exactly on the frame origin.
    const origin = rotatedOriginTopLeft(rect, 35);
    closeTo(localTopLeftToPdf({ x: 0, y: 0 }, origin, 35), origin);
  });

  it('moves down the page as local y increases, when unrotated', () => {
    const origin = rotatedOriginTopLeft(rect, 0);
    const below = localTopLeftToPdf({ x: 0, y: 10 }, origin, 0);
    // PDF space is y-up, so "10 further down" is 10 lower.
    expect(below.y).toBeCloseTo(origin.y - 10, 6);
  });
});

describe('zoom helpers', () => {
  it('treats 100% as 96/72 css pixels per point', () => {
    expect(zoomToScale(1)).toBeCloseTo(CSS_PX_PER_POINT, 10);
  });

  it('fits width to the viewport minus padding', () => {
    const scale = fitWidthScale(
      { baseSize: { width: 400, height: 600 }, rotation: 0 },
      { viewport: { width: 840, height: 1000 }, padding: 20, minZoom: 0.1, maxZoom: 10 },
    );
    expect(scale).toBeCloseTo(800 / 400, 6);
  });

  it('fits a whole page by the tighter axis', () => {
    const scale = fitPageScale(
      { baseSize: { width: 400, height: 600 }, rotation: 0 },
      { viewport: { width: 840, height: 640 }, padding: 20, minZoom: 0.1, maxZoom: 10 },
    );
    // Height is the constraint: 600 / 600 = 1, against 800 / 400 = 2.
    expect(scale).toBeCloseTo(1, 6);
  });

  it('respects the zoom clamps', () => {
    const scale = fitWidthScale(
      { baseSize: { width: 10, height: 10 }, rotation: 0 },
      { viewport: { width: 4000, height: 4000 }, padding: 0, minZoom: 0.25, maxZoom: 4 },
    );
    expect(scale).toBe(4);
  });

  it('accounts for rotation when fitting', () => {
    const portrait = fitWidthScale(
      { baseSize: { width: 400, height: 600 }, rotation: 0 },
      { viewport: { width: 640, height: 640 }, padding: 20, minZoom: 0.1, maxZoom: 10 },
    );
    const landscape = fitWidthScale(
      { baseSize: { width: 400, height: 600 }, rotation: 90 },
      { viewport: { width: 640, height: 640 }, padding: 20, minZoom: 0.1, maxZoom: 10 },
    );
    // Rotated, the page is wider, so it has to be scaled down further.
    expect(landscape).toBeLessThan(portrait);
  });
});
