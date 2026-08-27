/**
 * Copies the pdf.js worker + cmaps + standard fonts out of node_modules into
 * `public/` so they can be served as static assets.
 *
 * Why not bundle the worker? pdf.js spawns it via `new Worker(url)`, and the
 * bundled-worker story differs between dev (Turbopack/webpack) and the Vercel
 * production build. Serving a copied, versioned file from `public/` is the one
 * approach that behaves identically in dev, in `next build`, in a static
 * export (Capacitor/Android) and inside the service worker's precache.
 */
import { cp, mkdir, access, readFile, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

const require = createRequire(import.meta.url);
const root = process.cwd();

/** @param {string} p */
async function exists(p) {
  try {
    await access(p, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  let pkgJsonPath;
  try {
    pkgJsonPath = require.resolve('pdfjs-dist/package.json');
  } catch {
    console.warn('[copy-pdf-worker] pdfjs-dist is not installed yet - skipping.');
    return;
  }

  const pdfjsRoot = path.dirname(pkgJsonPath);
  const { version } = JSON.parse(await readFile(pkgJsonPath, 'utf8'));

  const publicDir = path.join(root, 'public');
  const vendorDir = path.join(publicDir, 'pdfjs');
  await mkdir(vendorDir, { recursive: true });

  // 1. Worker ------------------------------------------------------------
  const workerCandidates = [
    'build/pdf.worker.min.mjs',
    'build/pdf.worker.mjs',
    'build/pdf.worker.min.js',
    'build/pdf.worker.js',
  ];
  let copiedWorker = null;
  for (const rel of workerCandidates) {
    const from = path.join(pdfjsRoot, rel);
    if (await exists(from)) {
      await cp(from, path.join(vendorDir, 'pdf.worker.min.mjs'));
      copiedWorker = rel;
      break;
    }
  }
  if (!copiedWorker) {
    throw new Error(
      `[copy-pdf-worker] Could not find a pdf.js worker build inside ${pdfjsRoot}. ` +
        `Looked for: ${workerCandidates.join(', ')}`
    );
  }

  // 2. CMaps (CJK / non-Latin encodings) --------------------------------
  const cmapsFrom = path.join(pdfjsRoot, 'cmaps');
  if (await exists(cmapsFrom)) {
    await cp(cmapsFrom, path.join(vendorDir, 'cmaps'), { recursive: true });
  }

  // 3. Standard 14 fonts (PDFs that reference base fonts without embedding)
  const fontsFrom = path.join(pdfjsRoot, 'standard_fonts');
  if (await exists(fontsFrom)) {
    await cp(fontsFrom, path.join(vendorDir, 'standard_fonts'), { recursive: true });
  }

  // 4. Stamp the version so the runtime can assert worker/API parity ----
  await writeFile(
    path.join(vendorDir, 'version.json'),
    `${JSON.stringify({ version, worker: copiedWorker }, null, 2)}\n`,
    'utf8'
  );

  console.log(`[copy-pdf-worker] pdfjs-dist@${version}: copied ${copiedWorker} + assets -> public/pdfjs/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
