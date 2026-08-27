import { describe, expect, it } from 'vitest';
import type { PageId } from '@/types/document';
import type { AssetId } from '@/types/objects';
import { DEFAULT_TOOL_SETTINGS } from '@/store/uiStore';
import {
  createImageObject,
  createInkObject,
  createMarkupObject,
  createNoteObject,
  createRedactionObject,
  createShapeObject,
  createSignatureObject,
  createTextObject,
  defaultTextRect,
  normalizePoints,
  strokeBounds,
} from './factories';

/**
 * Object construction.
 *
 * Pure functions, so they are checked directly. The properties that matter are
 * the ones a later stage depends on: normalised ink coordinates that cannot
 * divide by zero, raster boxes that keep their aspect ratio and stay on the
 * page, and settings actually being carried through from the tool.
 */

const PAGE = 'page-1' as PageId;
const A4 = { width: 595.28, height: 841.89 };

describe('text', () => {
  it('carries the tool settings onto the object', () => {
    const settings = { ...DEFAULT_TOOL_SETTINGS.text, fontSize: 22, bold: true, color: '#ff0000' };
    const obj = createTextObject(PAGE, { x: 10, y: 20, width: 100, height: 40 }, settings, 'Hello');
    expect(obj.kind).toBe('text');
    expect(obj.fontSize).toBe(22);
    expect(obj.bold).toBe(true);
    expect(obj.color).toBe('#ff0000');
    expect(obj.text).toBe('Hello');
    expect(obj.pageId).toBe(PAGE);
  });

  it('gives every object a distinct id', () => {
    const a = createTextObject(PAGE, { x: 0, y: 0, width: 10, height: 10 }, DEFAULT_TOOL_SETTINGS.text);
    const b = createTextObject(PAGE, { x: 0, y: 0, width: 10, height: 10 }, DEFAULT_TOOL_SETTINGS.text);
    expect(a.id).not.toBe(b.id);
  });

  it('sizes a click-placed box around the click point', () => {
    const rect = defaultTextRect({ x: 200, y: 300 }, 14);
    expect(rect.x).toBe(200);
    // Vertically centred on the click, so the caret lands where you clicked.
    expect(rect.y + rect.height / 2).toBeCloseTo(300, 6);
    expect(rect.width).toBeGreaterThan(0);
    expect(rect.height).toBeGreaterThan(14);
  });
});

describe('shapes', () => {
  it('defaults the endpoints to the box diagonal', () => {
    const obj = createShapeObject(PAGE, { x: 0, y: 0, width: 100, height: 50 }, DEFAULT_TOOL_SETTINGS.shape);
    expect(obj.from).toEqual({ x: 0, y: 0 });
    expect(obj.to).toEqual({ x: 1, y: 1 });
  });

  it('accepts explicit normalised endpoints', () => {
    const obj = createShapeObject(
      PAGE,
      { x: 0, y: 0, width: 100, height: 50 },
      DEFAULT_TOOL_SETTINGS.shape,
      { from: { x: 1, y: 0 }, to: { x: 0, y: 1 } },
    );
    expect(obj.from).toEqual({ x: 1, y: 0 });
    expect(obj.to).toEqual({ x: 0, y: 1 });
  });

  it('copies the dash array rather than aliasing the settings', () => {
    const settings = { ...DEFAULT_TOOL_SETTINGS.shape, dash: [4, 2] };
    const obj = createShapeObject(PAGE, { x: 0, y: 0, width: 10, height: 10 }, settings);
    expect(obj.dash).toEqual([4, 2]);
    expect(obj.dash).not.toBe(settings.dash);
  });
});

describe('ink', () => {
  it('normalises points into the bounding box', () => {
    const points = [
      { x: 100, y: 100 },
      { x: 200, y: 150 },
    ];
    const bounds = strokeBounds(points, 2);
    expect(bounds).not.toBeNull();
    const normalized = normalizePoints(points, bounds!);
    for (const p of normalized) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(1);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(1);
    }
  });

  it('gives a perfectly straight stroke a non-zero extent on both axes', () => {
    // A horizontal line has zero height; normalising against it would divide by
    // zero and produce NaN coordinates in the exported path.
    const bounds = strokeBounds(
      [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      3,
    );
    expect(bounds!.height).toBeGreaterThan(0);
    const normalized = normalizePoints([{ x: 50, y: 50 }], bounds!);
    expect(Number.isFinite(normalized[0]!.x)).toBe(true);
    expect(Number.isFinite(normalized[0]!.y)).toBe(true);
  });

  it('returns null bounds for an empty stroke', () => {
    expect(strokeBounds([], 2)).toBeNull();
  });

  it('pads the bounds by the stroke width so the ink is not clipped', () => {
    const bounds = strokeBounds(
      [
        { x: 100, y: 100 },
        { x: 120, y: 140 },
      ],
      6,
    );
    expect(bounds!.x).toBeLessThan(100);
    expect(bounds!.y).toBeLessThan(100);
  });

  it('makes a highlighter stroke translucent', () => {
    const solid = createInkObject(PAGE, { x: 0, y: 0, width: 10, height: 10 }, [], {
      ...DEFAULT_TOOL_SETTINGS.draw,
      highlighter: false,
    });
    const marker = createInkObject(PAGE, { x: 0, y: 0, width: 10, height: 10 }, [], {
      ...DEFAULT_TOOL_SETTINGS.draw,
      highlighter: true,
    });
    expect(solid.opacity).toBe(1);
    expect(marker.opacity).toBeLessThan(1);
  });
});

describe('markup', () => {
  it('sets the bounding rect to the union of its quads', () => {
    const obj = createMarkupObject(
      PAGE,
      [
        { x: 10, y: 10, width: 50, height: 12 },
        { x: 10, y: 30, width: 80, height: 12 },
      ],
      DEFAULT_TOOL_SETTINGS.markup,
      'two lines',
    );
    expect(obj).not.toBeNull();
    expect(obj!.rect).toEqual({ x: 10, y: 10, width: 80, height: 32 });
    expect(obj!.quads).toHaveLength(2);
  });

  it('returns null when there is nothing to mark', () => {
    expect(createMarkupObject(PAGE, [], DEFAULT_TOOL_SETTINGS.markup, '')).toBeNull();
  });

  it('keeps a highlight translucent but draws rules opaque', () => {
    const quads = [{ x: 0, y: 0, width: 10, height: 10 }];
    const highlight = createMarkupObject(PAGE, quads, { markup: 'highlight', color: '#ff0' }, '');
    const underline = createMarkupObject(PAGE, quads, { markup: 'underline', color: '#f00' }, '');
    expect(highlight!.opacity).toBeLessThan(1);
    expect(underline!.opacity).toBe(1);
  });
});

describe('raster placement', () => {
  const raster = { assetId: 'a1' as AssetId, naturalWidth: 1000, naturalHeight: 500 };

  it('sizes an image to a fraction of the page and preserves the aspect ratio', () => {
    const obj = createImageObject(PAGE, raster, A4);
    expect(obj.rect.width / obj.rect.height).toBeCloseTo(2, 4);
    expect(obj.rect.width).toBeLessThan(A4.width);
  });

  it('never places an image outside the page', () => {
    const obj = createImageObject(PAGE, raster, A4, { x: -500, y: 9999 });
    expect(obj.rect.x).toBeGreaterThanOrEqual(0);
    expect(obj.rect.y).toBeGreaterThanOrEqual(0);
    expect(obj.rect.x + obj.rect.width).toBeLessThanOrEqual(A4.width + 0.001);
    expect(obj.rect.y + obj.rect.height).toBeLessThanOrEqual(A4.height + 0.001);
  });

  it('caps a very tall image at half the page height', () => {
    const tall = { assetId: 'a2' as AssetId, naturalWidth: 100, naturalHeight: 4000 };
    const obj = createImageObject(PAGE, tall, A4);
    expect(obj.rect.height).toBeLessThanOrEqual(A4.height * 0.5 + 0.001);
    expect(obj.rect.width / obj.rect.height).toBeCloseTo(100 / 4000, 3);
  });

  it('places a signature smaller than a general image', () => {
    const image = createImageObject(PAGE, raster, A4);
    const signature = createSignatureObject(PAGE, raster, A4, '#000080');
    expect(signature.rect.width).toBeLessThan(image.rect.width);
    expect(signature.color).toBe('#000080');
    expect(signature.kind).toBe('signature');
  });
});

describe('notes and redactions', () => {
  it('creates an empty note at the click point', () => {
    const obj = createNoteObject(PAGE, { x: 40, y: 60 }, DEFAULT_TOOL_SETTINGS.note);
    expect(obj.text).toBe('');
    expect(obj.rect.x).toBe(40);
    expect(obj.rect.width).toBeGreaterThan(0);
  });

  it('records the covered text so the export can verify removal', () => {
    const obj = createRedactionObject(
      PAGE,
      { x: 10, y: 10, width: 100, height: 20 },
      { ...DEFAULT_TOOL_SETTINGS.redact, mode: 'remove' },
      'CONFIDENTIAL NAME',
    );
    expect(obj.mode).toBe('remove');
    expect(obj.coveredText).toBe('CONFIDENTIAL NAME');
  });

  it('defaults to the permanent mode, which is the safe one', () => {
    expect(DEFAULT_TOOL_SETTINGS.redact.mode).toBe('remove');
  });
});
