/**
 * Fails CI when a text file in the repository contains a byte that has no
 * business being there.
 *
 * The motivation is a specific, recurring corruption: an escape sequence that
 * was meant to stay two characters ("backslash u 0 0 0 0") instead materialises
 * as the literal byte it names. The file still parses often enough to pass a
 * casual read, most editors draw nothing at all where the byte sits, and the
 * diff looks clean - so the damage survives review and only surfaces later as an
 * impossible-to-reproduce parser bug. Bytes are the only level at which this is
 * visible, so it gets checked at the byte level, in CI, on every push.
 *
 * A leading byte-order mark is rejected for the same class of reason: Node runs
 * an ESM file with a BOM, but the BOM survives into anything that concatenates
 * or hashes the file, and a BOM on a JSON or shell file breaks the consumer
 * outright.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();

/** Directory trees that are walked in full. */
const SOURCE_DIRS = ['src', 'scripts'];

/** Hand-written source that lives outside those trees. */
const SOURCE_FILES = [path.join('public', 'sw.js')];

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.vercel',
  'out',
  'coverage',
  'android',
]);

/**
 * Binary fixtures legitimately contain control bytes, and this project's tests
 * are built on real PDFs and real images. They are excluded by extension rather
 * than by content sniffing, because a heuristic that guesses "this looks binary"
 * would eventually guess wrong about a text file and skip the very check this
 * script exists to perform.
 */
const BINARY_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.bmp',
  '.ico',
  '.icns',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.bcmap',
  '.wasm',
  '.zip',
  '.gz',
  '.br',
  '.mp4',
  '.webm',
  '.wav',
  '.bin',
  '.keystore',
  '.jks',
]);

const TAB = 9;
const LINE_FEED = 10;
const CARRIAGE_RETURN = 13;
/** Everything below this is a C0 control character. */
const CONTROL_CEILING = 0x20;

/** Names for the offenders that actually turn up, so the report reads clearly. */
const CONTROL_NAMES = new Map([
  [0x00, 'NUL'],
  [0x01, 'SOH'],
  [0x02, 'STX'],
  [0x03, 'ETX'],
  [0x04, 'EOT'],
  [0x07, 'BEL'],
  [0x08, 'BS'],
  [0x0b, 'VT'],
  [0x0c, 'FF'],
  [0x0e, 'SO'],
  [0x0f, 'SI'],
  [0x1a, 'SUB'],
  [0x1b, 'ESC'],
]);

/** How many offences to print per file before saying "and N more". */
const MAX_REPORTED_PER_FILE = 5;

/** @param {number} byte */
function describeByte(byte) {
  const name = CONTROL_NAMES.get(byte);
  const hex = `0x${byte.toString(16).padStart(2, '0').toUpperCase()}`;
  return name ? `${hex} (${name})` : hex;
}

/**
 * A 1-based line number for a byte offset, counting LF only. CR-only files are
 * rare enough that reporting line 1 for them is acceptable; the byte offset is
 * the authoritative locator either way.
 *
 * @param {Buffer} buf
 * @param {number} offset
 */
function lineNumberAt(buf, offset) {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (buf[i] === LINE_FEED) line += 1;
  }
  return line;
}

/**
 * Detects a leading byte-order mark of any encoding we could plausibly meet.
 *
 * @param {Buffer} buf
 * @returns {string | null} the BOM's name, or null
 */
function detectBom(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return 'UTF-8';
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return 'UTF-16 LE';
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return 'UTF-16 BE';
  return null;
}

/**
 * @param {string} dir absolute
 * @param {string[]} out accumulator of absolute paths
 */
async function walk(dir, out) {
  /** @type {import('node:fs').Dirent[]} */
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    // A missing tree is not a failure: `public/` only exists once the pdf.js
    // copy step has run, and `src/` subtrees appear as the app grows.
    if (isNotFound(err)) return;
    throw err;
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(full, out);
    } else if (entry.isFile()) {
      if (BINARY_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      out.push(full);
    }
  }
}

/** @param {unknown} err */
function isNotFound(err) {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    /** @type {{ code?: unknown }} */ (err).code === 'ENOENT'
  );
}

/**
 * @param {string} file absolute
 * @returns {Promise<string[]>} human-readable problems, empty when the file is clean
 */
async function inspect(file) {
  /** @type {Buffer} */
  let buf;
  try {
    buf = await readFile(file);
  } catch (err) {
    if (isNotFound(err)) return [];
    throw err;
  }

  const rel = path.relative(root, file).split(path.sep).join('/');
  /** @type {string[]} */
  const problems = [];

  const bom = detectBom(buf);
  if (bom) {
    problems.push(`${rel}: starts with a ${bom} byte-order mark (offset 0)`);
  }

  let found = 0;
  for (let i = 0; i < buf.length; i += 1) {
    const byte = buf[i];
    if (byte === undefined) continue;
    if (byte >= CONTROL_CEILING) continue;
    if (byte === TAB || byte === LINE_FEED || byte === CARRIAGE_RETURN) continue;

    found += 1;
    if (found <= MAX_REPORTED_PER_FILE) {
      problems.push(
        `${rel}: control byte ${describeByte(byte)} at offset ${i} (line ${lineNumberAt(buf, i)})`
      );
    }
  }
  if (found > MAX_REPORTED_PER_FILE) {
    problems.push(`${rel}: ...and ${found - MAX_REPORTED_PER_FILE} further control bytes`);
  }

  return problems;
}

async function main() {
  /** @type {string[]} */
  const files = [];
  for (const dir of SOURCE_DIRS) {
    await walk(path.join(root, dir), files);
  }
  for (const rel of SOURCE_FILES) {
    if (BINARY_EXTENSIONS.has(path.extname(rel).toLowerCase())) continue;
    files.push(path.join(root, rel));
  }

  /** @type {string[]} */
  const problems = [];
  let scanned = 0;
  for (const file of files.sort()) {
    const found = await inspect(file);
    scanned += 1;
    problems.push(...found);
  }

  if (problems.length > 0) {
    console.error('[check-source-bytes] Disallowed bytes found:');
    for (const problem of problems) console.error(`  ${problem}`);
    console.error(
      '\n[check-source-bytes] Only tab (9), LF (10) and CR (13) are permitted below 0x20, ' +
        'and no file may begin with a byte-order mark.'
    );
    process.exitCode = 1;
    return;
  }

  console.log(`[check-source-bytes] ${scanned} files scanned, all clean.`);
}

main().catch((err) => {
  console.error('[check-source-bytes] Failed to run:', err);
  process.exitCode = 1;
});
