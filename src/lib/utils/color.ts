/**
 * Colour handling. pdf-lib wants components in 0..1, the DOM wants #rrggbb, and
 * accessibility checks want relative luminance - all three live here so no
 * component has to reimplement the conversions.
 */

export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Parses #rgb, #rgba, #rrggbb and #rrggbbaa into 0..1 components.
 * Returns null for anything else - callers decide on a fallback rather than
 * silently getting black.
 */
export function parseHexColor(input: string): (Rgb & { a: number }) | null {
  const m = HEX_RE.exec(input.trim());
  if (!m) return null;
  let hex = m[1] as string;
  if (hex.length === 3 || hex.length === 4) {
    hex = hex
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  const num = parseInt(hex.slice(0, 6), 16);
  const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
  return {
    r: ((num >> 16) & 0xff) / 255,
    g: ((num >> 8) & 0xff) / 255,
    b: (num & 0xff) / 255,
    a,
  };
}

/** Parses to 0..1 components, falling back to `fallback` on malformed input. */
export function toRgb(input: string, fallback: Rgb = { r: 0, g: 0, b: 0 }): Rgb {
  const parsed = parseHexColor(input);
  return parsed ? { r: parsed.r, g: parsed.g, b: parsed.b } : fallback;
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const c = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** #rrggbb + alpha -> `rgba(...)` for canvas/CSS. */
export function withAlpha(hex: string, alpha: number): string {
  const c = parseHexColor(hex);
  if (!c) return hex;
  const a = Math.min(1, Math.max(0, alpha * c.a));
  return `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${a})`;
}

/** WCAG relative luminance. */
export function relativeLuminance(hex: string): number {
  const c = parseHexColor(hex);
  if (!c) return 0;
  const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}

/** Picks black or white text for legibility on the given background. */
export function readableTextOn(hex: string): '#000000' | '#ffffff' {
  return relativeLuminance(hex) > 0.5 ? '#000000' : '#ffffff';
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export function isValidHexColor(input: string): boolean {
  return HEX_RE.test(input.trim());
}

/** Curated swatches. Chosen to stay distinguishable in both themes. */
export const COLOR_SWATCHES: readonly string[] = [
  '#000000',
  '#3f3f46',
  '#71717a',
  '#a1a1aa',
  '#ffffff',
  '#dc2626',
  '#ea580c',
  '#f59e0b',
  '#16a34a',
  '#0891b2',
  '#2563eb',
  '#7c3aed',
  '#db2777',
] as const;

/** Translucent-friendly swatches for highlighting. */
export const HIGHLIGHT_SWATCHES: readonly string[] = [
  '#fde047',
  '#86efac',
  '#7dd3fc',
  '#f9a8d4',
  '#fdba74',
  '#c4b5fd',
] as const;
