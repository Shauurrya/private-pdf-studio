import type * as PdfJsModule from 'pdfjs-dist';

/**
 * pdf.js module bootstrap.
 *
 * pdf.js is imported lazily for three reasons:
 *   1. It is ~350 KB gzipped and only the editor route needs it - the landing
 *      page must not pay for it.
 *   2. It touches `document` and `window` at module scope, so a static import
 *      would break the server render of any page that transitively reaches it.
 *   3. The worker path has to be configured *before* the first `getDocument`,
 *      and doing that inside a single memoised initialiser removes any chance of
 *      a race between two callers.
 */

export type PdfJs = typeof PdfJsModule;
export type PDFDocumentProxy = PdfJsModule.PDFDocumentProxy;
export type PDFPageProxy = PdfJsModule.PDFPageProxy;
export type PageViewport = PdfJsModule.PageViewport;
export type RenderTask = PdfJsModule.RenderTask;
export type TextContent = Awaited<ReturnType<PDFPageProxy['getTextContent']>>;

/** Served from `public/pdfjs/`, populated by `scripts/copy-pdf-worker.mjs`. */
export const PDFJS_ASSET_BASE = '/pdfjs';
export const WORKER_SRC = `${PDFJS_ASSET_BASE}/pdf.worker.min.mjs`;
export const CMAP_URL = `${PDFJS_ASSET_BASE}/cmaps/`;
export const STANDARD_FONT_URL = `${PDFJS_ASSET_BASE}/standard_fonts/`;

let modulePromise: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  if (!modulePromise) {
    modulePromise = import('pdfjs-dist').then((mod) => {
      // `workerSrc` is global state inside pdf.js; setting it here guarantees it
      // happens exactly once, before any document is opened.
      mod.GlobalWorkerOptions.workerSrc = WORKER_SRC;
      return mod;
    });
  }
  return modulePromise;
}

/**
 * Options shared by every `getDocument` call in the app.
 *
 * `isEvalSupported: false` is a deliberate security decision. pdf.js otherwise
 * compiles PDF function objects into JavaScript with `new Function`, which is
 * both a code-execution surface fed by untrusted input and a direct violation of
 * this app's CSP (no `unsafe-eval` in production). The cost is slower shading
 * on documents that use PostScript-calculator functions; the benefit is that a
 * hostile PDF has no path to executing script.
 *
 * `isOffscreenCanvasSupported` is left at its default so pdf.js can decode
 * images off the main thread where the browser allows it.
 */
export function baseDocumentOptions(): {
  cMapUrl: string;
  cMapPacked: boolean;
  standardFontDataUrl: string;
  isEvalSupported: boolean;
  useSystemFonts: boolean;
  verbosity: number;
} {
  return {
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: STANDARD_FONT_URL,
    isEvalSupported: false,
    // Falling back to system fonts keeps non-embedded fonts legible. It cannot
    // leak anything: pdf.js only picks from fonts already installed locally.
    useSystemFonts: true,
    // 0 = errors only. pdf.js is extremely chatty at the default level.
    verbosity: 0,
  };
}

/**
 * Confirms the worker file actually resolves.
 *
 * A missing or misconfigured worker is by far the most common way this app can
 * break in a new deployment (wrong base path, stale CDN, a build that skipped
 * `prebuild`). Failing loudly here produces an actionable error instead of a
 * document that silently never finishes loading.
 */
export async function verifyWorkerAvailable(): Promise<{ ok: boolean; detail: string }> {
  try {
    const res = await fetch(`${PDFJS_ASSET_BASE}/version.json`, { cache: 'no-store' });
    if (!res.ok) return { ok: false, detail: `version.json returned ${res.status}` };
    const info = (await res.json()) as { version?: string };
    return { ok: true, detail: `pdfjs-dist@${info.version ?? 'unknown'}` };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}
