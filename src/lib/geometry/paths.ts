/**
 * Path construction shared by the on-screen renderer and the PDF exporter.
 *
 * Both consume these in a y-down coordinate frame whose origin is the top-left
 * of the object's box: for the browser that is the SVG viewBox, and for pdf-lib
 * it is the frame `drawSvgPath` establishes with its `translate -> rotate ->
 * scale(s, -s)` transform. Because both sides call the same function with the
 * same inputs, what the user drags around on screen is exactly what lands in the
 * exported file - which is the only way "WYSIWYG" survives contact with a second
 * renderer.
 */

export interface NormalizedPoint {
  readonly x: number;
  readonly y: number;
}

/** Trims coordinates to 2dp. PDF content streams are text, and this halves them. */
function fmt(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}

/**
 * Converts a sampled pointer trail into a smoothed path.
 *
 * Successive midpoints are joined with quadratic curves that pass through the
 * captured points. That is the standard technique for making a polyline read as
 * a pen stroke, and it costs no extra points - important when a single long
 * stroke can carry a few thousand samples into the content stream.
 *
 * Points are normalised (0..1) fractions of the parent box; `width` and
 * `height` scale them into the local frame. Scaling here rather than relying on
 * a uniform path scale is what lets a drawing be stretched non-uniformly
 * without shearing its stroke width.
 */
export function strokeToSvgPath(
  points: readonly NormalizedPoint[],
  width: number,
  height: number,
): string | null {
  if (points.length === 0) return null;
  const p = points.map((pt) => ({ x: pt.x * width, y: pt.y * height }));

  const first = p[0];
  if (!first) return null;

  if (p.length === 1) {
    // A single tap. The degenerate segment gives the round cap something to
    // draw, so a dot appears rather than nothing at all.
    return `M ${fmt(first.x)} ${fmt(first.y)} L ${fmt(first.x + 0.01)} ${fmt(first.y)}`;
  }

  if (p.length === 2) {
    const second = p[1] as NormalizedPoint;
    return `M ${fmt(first.x)} ${fmt(first.y)} L ${fmt(second.x)} ${fmt(second.y)}`;
  }

  const parts: string[] = [`M ${fmt(first.x)} ${fmt(first.y)}`];
  for (let i = 1; i < p.length - 1; i++) {
    const current = p[i] as NormalizedPoint;
    const next = p[i + 1] as NormalizedPoint;
    parts.push(
      `Q ${fmt(current.x)} ${fmt(current.y)} ${fmt((current.x + next.x) / 2)} ${fmt((current.y + next.y) / 2)}`,
    );
  }
  const last = p[p.length - 1] as NormalizedPoint;
  parts.push(`L ${fmt(last.x)} ${fmt(last.y)}`);
  return parts.join(' ');
}

/** Rounded rectangle starting at (0,0) in a y-down frame. */
export function roundedRectPath(width: number, height: number, radius: number): string {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  if (r === 0) {
    return `M 0 0 H ${fmt(width)} V ${fmt(height)} H 0 Z`;
  }
  return [
    `M ${fmt(r)} 0`,
    `H ${fmt(width - r)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(width)} ${fmt(r)}`,
    `V ${fmt(height - r)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(width - r)} ${fmt(height)}`,
    `H ${fmt(r)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 0 ${fmt(height - r)}`,
    `V ${fmt(r)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(r)} 0`,
    'Z',
  ].join(' ');
}

export interface ArrowHeadGeometry {
  /** The two barb endpoints, in the same frame as `from`/`to`. */
  readonly barbs: readonly [NormalizedPoint, NormalizedPoint];
  readonly tip: NormalizedPoint;
}

/**
 * Barb positions for an arrow head.
 *
 * Shared so the arrow on screen has the same head angle and length as the
 * exported one. Returns null for a degenerate (zero length) arrow, where the
 * direction is undefined.
 */
export function arrowHead(
  from: NormalizedPoint,
  to: NormalizedPoint,
  strokeWidth: number,
): ArrowHeadGeometry | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.01) return null;

  const size = Math.max(4, strokeWidth * 3.5);
  const ux = dx / length;
  const uy = dy / length;
  // Perpendicular unit vector, for the two barbs.
  const px = -uy;
  const py = ux;
  const baseX = to.x - ux * size;
  const baseY = to.y - uy * size;
  const half = size * 0.45;

  return {
    tip: to,
    barbs: [
      { x: baseX + px * half, y: baseY + py * half },
      { x: baseX - px * half, y: baseY - py * half },
    ],
  };
}
