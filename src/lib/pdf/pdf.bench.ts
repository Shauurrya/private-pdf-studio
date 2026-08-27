import { bench, describe } from 'vitest';
import { makeFormPdf, makePdf } from '@/test/fixtures';
import { mergePdfs } from './merger';
import { planSplit, splitPdf } from './splitter';
import { parsePageRange } from '@/lib/utils/ranges';
import {
  displaySizePt,
  pageRectToPdf,
  pageToPdf,
  screenToPage,
  type PageLayout,
  type PdfPageGeometry,
} from '@/lib/coordinates';

/**
 * Benchmarks for the parts that run per page or per pointer event.
 *
 * These measure the pdf-lib and pure-computation paths, which is what can be
 * measured meaningfully in Node. Rendering throughput cannot: it needs a real
 * canvas and a real compositor, so it is measured in the browser instead - see
 * `/dev/benchmarks` in a development build, and the Performance section of the
 * README for the numbers.
 *
 * Run with: npm run bench
 */

const A4: PageLayout = {
  baseSize: { width: 595.28, height: 841.89 },
  rotation: 0,
  scale: 1.333,
  dpr: 2,
  offset: { x: 0, y: 0 },
};

const ROTATED: PageLayout = { ...A4, rotation: 90 };
const GEOM: PdfPageGeometry = {
  mediaBox: { width: 595.28, height: 841.89 },
  intrinsicRotation: 0,
};

describe('coordinate conversion', () => {
  // These run on every pointer move during a drag, so they have to be cheap.
  bench('screenToPage, unrotated', () => {
    screenToPage({ x: 512, y: 733 }, A4);
  });

  bench('screenToPage, rotated 90', () => {
    screenToPage({ x: 512, y: 733 }, ROTATED);
  });

  bench('pageToPdf', () => {
    pageToPdf({ x: 120, y: 340 }, GEOM);
  });

  bench('pageRectToPdf', () => {
    pageRectToPdf({ x: 120, y: 340, width: 200, height: 40 }, GEOM);
  });

  bench('displaySizePt', () => {
    displaySizePt(ROTATED);
  });
});

describe('page range parsing', () => {
  bench('simple range', () => {
    parsePageRange('1-50', 100);
  });

  bench('complex expression', () => {
    parsePageRange('1-3, 8-10, 15, 20-40, 55, 60-99', 100);
  });
});

describe('split planning', () => {
  bench('every page of 100', () => {
    planSplit('every-page', 100, {});
  });

  bench('fixed chunks of 100', () => {
    planSplit('fixed-size', 100, { chunkSize: 10 });
  });
});

// Fixtures are built once at module scope, so each benchmark measures the
// operation rather than the cost of constructing its input.
const onePage = await makePdf({ pageCount: 1 });
const tenPages = await makePdf({ pageCount: 10 });
const fiftyPages = await makePdf({ pageCount: 50 });
const hundredPages = await makePdf({ pageCount: 100 });
const form = await makeFormPdf();

describe('document assembly', () => {

  bench('merge 1 page', async () => {
    await mergePdfs([{ bytes: onePage.slice(), name: 'a.pdf' }]);
  });

  bench('merge 10 pages', async () => {
    await mergePdfs([{ bytes: tenPages.slice(), name: 'a.pdf' }]);
  });

  bench('merge 50 pages', async () => {
    await mergePdfs([{ bytes: fiftyPages.slice(), name: 'a.pdf' }]);
  });

  bench('merge 100 pages', async () => {
    await mergePdfs([{ bytes: hundredPages.slice(), name: 'a.pdf' }]);
  });

  bench('merge 3 documents', async () => {
    await mergePdfs([
      { bytes: tenPages.slice(), name: 'a.pdf' },
      { bytes: tenPages.slice(), name: 'b.pdf' },
      { bytes: onePage.slice(), name: 'c.pdf' },
    ]);
  });

  bench('split 50 pages into ranges', async () => {
    await splitPdf({
      bytes: fiftyPages.slice(),
      fileName: 'a.pdf',
      mode: 'ranges',
      rangeExpression: '1-10,20-30,40-50',
    });
  });

  bench('load a form document', async () => {
    await mergePdfs([{ bytes: form.slice(), name: 'form.pdf' }]);
  });
});
