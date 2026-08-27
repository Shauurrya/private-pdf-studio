/**
 * Rasterises the app icons into real PNG files, with no dependencies at all.
 *
 * Turning `public/icons/icon.svg` into PNGs would normally mean pulling in a
 * rasteriser (sharp, resvg, node-canvas) - a native module, a prebuilt binary
 * download, and a supply-chain surface, all for four small files in a project
 * whose entire pitch is "audit the dependency list yourself". So the mark is
 * described a second time here as signed distance fields, sampled directly into
 * an RGBA buffer with analytic anti-aliasing, and encoded as PNG using nothing
 * but `node:zlib` plus hand-assembled IHDR/IDAT/IEND chunks.
 *
 * The geometry constants below are the same unit-box numbers used by the two
 * SVGs; edit them together or the vector and raster icons will drift apart.
 */
import { deflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const OUT_DIR = path.join(process.cwd(), 'public', 'icons');

/** Dark slate shell, matching `theme_color` in the web manifest. */
const BG = [0x0f, 0x17, 0x2a];
const PAGE = [0xf8, 0xfa, 0xfc];
const FOLD = [0xcb, 0xd5, 0xe1];
const RULE = [0x94, 0xa3, 0xb8];
const LOCK_BODY = [0x38, 0xbd, 0xf8];
const LOCK_SHACKLE = [0x7d, 0xd3, 0xfc];

const VARIANTS = [
  { file: 'icon-192.png', size: 192, rounded: true, markScale: 0.72 },
  { file: 'icon-512.png', size: 512, rounded: true, markScale: 0.72 },
  // Full bleed and a smaller mark: Android may crop up to 20% off every edge.
  { file: 'icon-maskable-512.png', size: 512, rounded: false, markScale: 0.54 },
  // iOS applies its own squircle mask and dislikes transparency, so no rounding.
  { file: 'apple-touch-icon.png', size: 180, rounded: false, markScale: 0.66 },
];

// --- Signed distance fields, all in the 0..1 unit box -----------------------
// Each returns the distance to the shape's edge: negative inside, positive out.

/** @returns {number} */
function sdRoundRect(px, py, x0, y0, x1, y1, r) {
  const hx = (x1 - x0) / 2 - r;
  const hy = (y1 - y0) / 2 - r;
  const qx = Math.abs(px - (x0 + x1) / 2) - hx;
  const qy = Math.abs(py - (y0 + y1) / 2) - hy;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** @returns {number} */
function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

/** An annulus of half-thickness `half` around a circle of radius `r`. */
function sdRing(px, py, cx, cy, r, half) {
  return Math.abs(Math.hypot(px - cx, py - cy) - r) - half;
}

/**
 * The dog-ear diagonal, running down-right from (ax, ay). Positive on the
 * corner side that the fold removes from the page.
 */
function sdFoldCut(px, py, ax, ay) {
  return (px - ax - (py - ay)) * Math.SQRT1_2;
}

const intersect = (a, b) => Math.max(a, b);
const union = (a, b) => Math.min(a, b);

/**
 * The document-plus-padlock mark, back to front.
 * @returns {Array<{ sdf: (x: number, y: number) => number, color: number[] }>}
 */
function markLayers() {
  const left = 0.03;
  const right = 0.69;
  const top = 0.03;
  const bottom = 0.97;
  const radius = 0.07;
  const fold = 0.22;
  const foldX = right - fold;

  const page = (x, y) =>
    intersect(sdRoundRect(x, y, left, top, right, bottom, radius), sdFoldCut(x, y, foldX, top));

  // The folded triangle: right angle at (foldX, top + fold), hypotenuse on the cut.
  const flap = (x, y) =>
    intersect(
      intersect(foldX - x, y - (top + fold)),
      sdFoldCut(x, y, foldX, top),
    );

  const rule = (x0, y0, x1, y1) => (x, y) => sdRoundRect(x, y, x0, y0, x1, y1, (y1 - y0) / 2);

  const bodyX0 = 0.48;
  const bodyY0 = 0.535;
  const shackleCx = 0.71;
  const body = (x, y) => sdRoundRect(x, y, bodyX0, bodyY0, 0.94, 0.905, 0.06);
  // Clipped to the upper half so the shackle meets the body top square-on.
  const shackle = (x, y) =>
    intersect(sdRing(x, y, shackleCx, bodyY0, 0.125, 0.035), y - bodyY0);
  const lock = (x, y) => union(body(x, y), shackle(x, y));
  // Dilating the whole lock by 0.03 gives a background-coloured keyline, which
  // is what keeps the silhouette readable where it crosses the white page.
  const halo = (x, y) => lock(x, y) - 0.03;
  // The page edge runs straight through the gap under the shackle. Filling that
  // gap with the background colour stops it reading as a chipped page corner.
  const shackleGap = (x, y) => intersect(sdCircle(x, y, shackleCx, bodyY0, 0.09), y - bodyY0);

  const keyhole = (x, y) =>
    union(sdCircle(x, y, shackleCx, 0.695, 0.045), sdRoundRect(x, y, 0.691, 0.695, 0.729, 0.8, 0.019));

  return [
    { sdf: page, color: PAGE },
    { sdf: flap, color: FOLD },
    { sdf: rule(0.13, 0.2525, 0.5, 0.3075), color: RULE },
    { sdf: rule(0.13, 0.3725, 0.5, 0.4275), color: RULE },
    { sdf: rule(0.13, 0.4925, 0.38, 0.5475), color: RULE },
    { sdf: halo, color: BG },
    { sdf: shackleGap, color: BG },
    { sdf: shackle, color: LOCK_SHACKLE },
    { sdf: body, color: LOCK_BODY },
    { sdf: keyhole, color: BG },
  ];
}

// --- Sampling ---------------------------------------------------------------

/**
 * Coverage from a distance measured in pixels. A linear ramp across the one
 * pixel straddling the edge is not exact area sampling, but for shapes whose
 * curvature is far larger than a pixel it is visually indistinguishable and it
 * costs one subtraction.
 */
function coverage(distancePx) {
  return Math.min(1, Math.max(0, 0.5 - distancePx));
}

/** Source-over composite of one shape into a non-premultiplied RGBA buffer. */
function fillShape(pixels, size, sdfPx, color) {
  const [r, g, b] = color;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const alpha = coverage(sdfPx(x + 0.5, y + 0.5));
      if (alpha <= 0) continue;
      const i = (y * size + x) * 4;
      const dstAlpha = pixels[i + 3] / 255;
      const outAlpha = alpha + dstAlpha * (1 - alpha);
      const keep = (dstAlpha * (1 - alpha)) / outAlpha;
      const add = alpha / outAlpha;
      pixels[i] = r * add + pixels[i] * keep;
      pixels[i + 1] = g * add + pixels[i + 1] * keep;
      pixels[i + 2] = b * add + pixels[i + 2] * keep;
      pixels[i + 3] = outAlpha * 255;
    }
  }
}

/** @returns {Uint8ClampedArray} */
function renderIcon(size, rounded, markScale) {
  const pixels = new Uint8ClampedArray(size * size * 4);

  const cornerRadius = rounded ? size * 0.22 : 0;
  fillShape(pixels, size, (x, y) => sdRoundRect(x, y, 0, 0, size, size, cornerRadius), BG);

  // Uniform scale, so a unit-space distance converts to pixels by multiplying.
  const span = size * markScale;
  const offset = (size - span) / 2;
  for (const { sdf, color } of markLayers()) {
    fillShape(pixels, size, (x, y) => sdf((x - offset) / span, (y - offset) / span) * span, color);
  }
  return pixels;
}

// --- PNG encoding -----------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) === 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

/** @returns {number} */
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** length + type + data + CRC over (type + data), as PNG requires. */
function chunk(type, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** @returns {Buffer} 8-bit RGBA, non-interlaced. */
function encodePng(size, pixels) {
  const stride = size * 4;
  // Filter type 0 (None) per scanline. The art is mostly flat colour, so deflate
  // already does the heavy lifting and adaptive filtering buys almost nothing.
  const raw = Buffer.alloc((stride + 1) * size);
  const source = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  for (let y = 0; y < size; y += 1) {
    source.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: truecolour with alpha
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filtering
  ihdr[12] = 0; // no interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  for (const { file, size, rounded, markScale } of VARIANTS) {
    const png = encodePng(size, renderIcon(size, rounded, markScale));
    await writeFile(path.join(OUT_DIR, file), png);
    console.log(`[generate-icons] ${file} - ${size}x${size}, ${png.length} bytes`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
