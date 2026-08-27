import { describe, expect, it } from 'vitest';
import type { PageId, PageTextLayer, TextRun } from '@/types/document';
import {
  DEFAULT_SEARCH_OPTIONS,
  documentHasTextLayer,
  rectsForCharRange,
  searchTextLayers,
  textInRegion,
} from './text';

/**
 * Search and text-region queries.
 *
 * These run against hand-built text layers rather than a real PDF, which is the
 * point: extraction is pdf.js' job and is exercised elsewhere, while the
 * matching, offset-to-rectangle mapping and region capture are ours and are
 * where the bugs would be.
 */

const PAGE = 'p1' as PageId;

function run(text: string, charStart: number, x: number, y: number, width = 50, height = 12): TextRun {
  return { text, x, y, width, height, charStart, fontName: 'g_d0_f1', endsLine: false };
}

/** Builds a layer whose `text` and run offsets are guaranteed consistent. */
function layer(parts: readonly { text: string; x: number; y: number; width?: number }[]): PageTextLayer {
  let cursor = 0;
  const runs: TextRun[] = [];
  let text = '';
  for (const part of parts) {
    runs.push(run(part.text, cursor, part.x, part.y, part.width ?? part.text.length * 6));
    text += part.text;
    cursor += part.text.length;
  }
  return { pageId: PAGE, text, runs, isEmpty: runs.length === 0 };
}

describe('search', () => {
  const doc = [
    {
      pageIndex: 0,
      layer: layer([
        { text: 'The quick brown fox ', x: 50, y: 100 },
        { text: 'jumps over the lazy dog', x: 50, y: 120 },
      ]),
    },
  ];

  it('finds a simple match', () => {
    const matches = searchTextLayers(doc, 'brown');
    expect(matches).toHaveLength(1);
    expect(matches[0]?.pageIndex).toBe(0);
    expect(matches[0]?.charStart).toBe(10);
    expect(matches[0]?.charEnd).toBe(15);
  });

  it('is case-insensitive by default', () => {
    expect(searchTextLayers(doc, 'BROWN')).toHaveLength(1);
    expect(searchTextLayers(doc, 'BROWN', { ...DEFAULT_SEARCH_OPTIONS, caseSensitive: true })).toHaveLength(0);
  });

  it('finds every occurrence', () => {
    const repeated = [{ pageIndex: 0, layer: layer([{ text: 'aa aa aa', x: 0, y: 0 }]) }];
    expect(searchTextLayers(repeated, 'aa')).toHaveLength(3);
  });

  it('does not loop forever on an empty needle', () => {
    expect(searchTextLayers(doc, '   ')).toHaveLength(0);
    expect(searchTextLayers(doc, '')).toHaveLength(0);
  });

  it('honours whole-word matching', () => {
    const words = [{ pageIndex: 0, layer: layer([{ text: 'cat concatenate cat', x: 0, y: 0 }]) }];
    expect(searchTextLayers(words, 'cat')).toHaveLength(3);
    expect(searchTextLayers(words, 'cat', { ...DEFAULT_SEARCH_OPTIONS, wholeWord: true })).toHaveLength(2);
  });

  it('ignores diacritics by default, without shifting offsets', () => {
    const accented = [{ pageIndex: 0, layer: layer([{ text: 'cafe and café', x: 0, y: 0 }]) }];
    const matches = searchTextLayers(accented, 'cafe');
    expect(matches).toHaveLength(2);
    // The second match must still point at the original string's offsets.
    expect(accented[0]!.layer.text.slice(matches[1]!.charStart, matches[1]!.charEnd)).toBe('café');
  });

  it('can be told to respect diacritics', () => {
    const accented = [{ pageIndex: 0, layer: layer([{ text: 'cafe and café', x: 0, y: 0 }]) }];
    expect(
      searchTextLayers(accented, 'café', { ...DEFAULT_SEARCH_OPTIONS, ignoreDiacritics: false }),
    ).toHaveLength(1);
  });

  it('skips pages with no text layer instead of reporting a miss', () => {
    const scanned = [
      { pageIndex: 0, layer: { pageId: PAGE, text: '', runs: [], isEmpty: true } },
      { pageIndex: 1, layer: layer([{ text: 'findable', x: 0, y: 0 }]) },
    ];
    const matches = searchTextLayers(scanned, 'findable');
    expect(matches).toHaveLength(1);
    expect(matches[0]?.pageIndex).toBe(1);
  });

  it('produces a preview with the match span marked', () => {
    const match = searchTextLayers(doc, 'brown')[0];
    expect(match).toBeDefined();
    const marked = match!.preview.slice(match!.previewMatchStart, match!.previewMatchEnd);
    expect(marked).toBe('brown');
  });

  it('reports whether any page carried text', () => {
    expect(documentHasTextLayer([{ pageId: PAGE, text: '', runs: [], isEmpty: true }])).toBe(false);
    expect(documentHasTextLayer([doc[0]!.layer])).toBe(true);
  });
});

describe('character range to rectangles', () => {
  it('produces one rect for a match inside a single run', () => {
    const l = layer([{ text: 'abcdefghij', x: 100, y: 200, width: 100 }]);
    const rects = rectsForCharRange(l, 0, 5);
    expect(rects).toHaveLength(1);
    // Half the characters, so half the width, starting at the run's origin.
    expect(rects[0]?.x).toBeCloseTo(100, 6);
    expect(rects[0]?.width).toBeCloseTo(50, 6);
  });

  it('offsets a match that starts mid-run', () => {
    const l = layer([{ text: 'abcdefghij', x: 100, y: 200, width: 100 }]);
    const rects = rectsForCharRange(l, 5, 10);
    expect(rects[0]?.x).toBeCloseTo(150, 6);
    expect(rects[0]?.width).toBeCloseTo(50, 6);
  });

  it('emits a rect per line when a match spans runs on different lines', () => {
    const l = layer([
      { text: 'hello ', x: 50, y: 100, width: 60 },
      { text: 'world', x: 50, y: 130, width: 50 },
    ]);
    const rects = rectsForCharRange(l, 0, 11);
    expect(rects).toHaveLength(2);
    expect(rects[0]?.y).toBe(100);
    expect(rects[1]?.y).toBe(130);
  });

  it('merges touching runs on the same line into one rect', () => {
    const l = layer([
      { text: 'foo', x: 50, y: 100, width: 30 },
      { text: 'bar', x: 80, y: 100, width: 30 },
    ]);
    const rects = rectsForCharRange(l, 0, 6);
    expect(rects).toHaveLength(1);
    expect(rects[0]?.x).toBeCloseTo(50, 6);
    expect(rects[0]?.width).toBeCloseTo(60, 6);
  });

  it('returns nothing for a range that touches no run', () => {
    const l = layer([{ text: 'abc', x: 0, y: 0 }]);
    expect(rectsForCharRange(l, 100, 110)).toHaveLength(0);
  });
});

describe('textInRegion', () => {
  const l: PageTextLayer = {
    pageId: PAGE,
    text: 'SECRETVISIBLE',
    runs: [run('SECRET', 0, 50, 100, 60, 14), run('VISIBLE', 6, 50, 300, 70, 14)],
    isEmpty: false,
  };

  it('captures a run the region covers', () => {
    expect(textInRegion(l, { x: 40, y: 95, width: 100, height: 25 })).toBe('SECRET');
  });

  it('ignores a run the region only grazes', () => {
    // Overlaps the very bottom edge of the first run, well under half its area.
    expect(textInRegion(l, { x: 40, y: 112, width: 100, height: 4 })).toBe('');
  });

  it('captures several runs when the region spans them', () => {
    expect(textInRegion(l, { x: 0, y: 0, width: 500, height: 500 })).toBe('SECRET VISIBLE');
  });

  it('returns an empty string for a region over nothing', () => {
    expect(textInRegion(l, { x: 400, y: 400, width: 50, height: 50 })).toBe('');
  });
});
