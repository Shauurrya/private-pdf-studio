import { type PDFDocument, type PDFFont, StandardFonts } from 'pdf-lib';
import type { FontFamily } from '@/types/objects';

/**
 * Font handling for exported text.
 *
 * The app uses the PDF standard-14 fonts. They need no font file, so exports
 * stay small and - the reason that actually matters here - nothing has to be
 * fetched from a network at export time. The cost is their encoding: the
 * standard fonts are WinAnsi (roughly Latin-1 plus a handful of typographic
 * characters), so they cannot represent Greek, Cyrillic, Hebrew, Arabic or CJK.
 *
 * pdf-lib throws when asked to encode an unrepresentable character. Rather than
 * let an export fail at the last step, `analyzeEncodability` is checked up front
 * and the UI warns the user while they are still typing. A user-supplied font
 * file can be embedded through `embedFontFile` to lift the restriction; see
 * README "Limitations".
 */

export interface FontStyle {
  readonly family: FontFamily;
  readonly bold: boolean;
  readonly italic: boolean;
}

function standardFontFor({ family, bold, italic }: FontStyle): StandardFonts {
  switch (family) {
    case 'times':
      if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
      if (bold) return StandardFonts.TimesRomanBold;
      if (italic) return StandardFonts.TimesRomanItalic;
      return StandardFonts.TimesRoman;
    case 'courier':
      if (bold && italic) return StandardFonts.CourierBoldOblique;
      if (bold) return StandardFonts.CourierBold;
      if (italic) return StandardFonts.CourierOblique;
      return StandardFonts.Courier;
    case 'helvetica':
    default:
      if (bold && italic) return StandardFonts.HelveticaBoldOblique;
      if (bold) return StandardFonts.HelveticaBold;
      if (italic) return StandardFonts.HelveticaOblique;
      return StandardFonts.Helvetica;
  }
}

/** CSS stack that approximates each PDF family for on-screen editing. */
export function cssFontFamily(family: FontFamily): string {
  switch (family) {
    case 'times':
      return '"Times New Roman", Times, "Liberation Serif", serif';
    case 'courier':
      return '"Courier New", Courier, "Liberation Mono", monospace';
    case 'helvetica':
    default:
      return 'Helvetica, Arial, "Liberation Sans", sans-serif';
  }
}

export const FONT_FAMILY_LABELS: Record<FontFamily, string> = {
  helvetica: 'Helvetica / Arial',
  times: 'Times',
  courier: 'Courier',
};

/**
 * Per-document font cache.
 *
 * `embedFont` adds a font dictionary to the PDF every time it is called, so
 * embedding Helvetica once per text box would bloat a document with hundreds of
 * duplicate font objects. A WeakMap keyed on the PDFDocument keeps one instance
 * per style per export without leaking after the export finishes.
 */
const fontCache = new WeakMap<PDFDocument, Map<string, PDFFont>>();

export async function getStandardFont(doc: PDFDocument, style: FontStyle): Promise<PDFFont> {
  let perDoc = fontCache.get(doc);
  if (!perDoc) {
    perDoc = new Map();
    fontCache.set(doc, perDoc);
  }
  const name = standardFontFor(style);
  const cached = perDoc.get(name);
  if (cached) return cached;
  const font = await doc.embedFont(name);
  perDoc.set(name, font);
  return font;
}

/**
 * Embeds a user-supplied font file (TTF/OTF).
 *
 * Requires `doc.registerFontkit(fontkit)` to have been called. Exposed so the
 * text tool can offer "embed a font from this device" for scripts the standard
 * fonts cannot represent - the file never leaves the browser.
 */
export async function embedFontFile(
  doc: PDFDocument,
  bytes: Uint8Array,
  options: { subset?: boolean } = {},
): Promise<PDFFont> {
  return doc.embedFont(bytes, { subset: options.subset ?? true });
}

// ---------------------------------------------------------------------------
// WinAnsi encodability
// ---------------------------------------------------------------------------

/**
 * Code points WinAnsiEncoding can represent beyond ASCII and Latin-1.
 * Listed numerically so no exotic literal ends up in this source file.
 */
const WINANSI_EXTRAS = new Set<number>([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152,
  0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
  0x0153, 0x017e, 0x0178,
]);

export function isWinAnsiEncodable(codePoint: number): boolean {
  if (codePoint === 0x0a || codePoint === 0x0d || codePoint === 0x09) return true;
  if (codePoint >= 0x20 && codePoint <= 0x7e) return true;
  if (codePoint >= 0xa0 && codePoint <= 0xff) return true;
  return WINANSI_EXTRAS.has(codePoint);
}

export interface EncodabilityReport {
  readonly ok: boolean;
  /** Distinct characters that cannot be encoded, in order of first appearance. */
  readonly unsupported: readonly string[];
}

export function analyzeEncodability(text: string): EncodabilityReport {
  const unsupported: string[] = [];
  const seen = new Set<string>();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined || isWinAnsiEncodable(cp)) continue;
    if (seen.has(ch)) continue;
    seen.add(ch);
    unsupported.push(ch);
  }
  return { ok: unsupported.length === 0, unsupported };
}

/**
 * Replaces unencodable characters so an export can still complete.
 *
 * Common typographic substitutions are mapped to their ASCII equivalents (a
 * non-breaking hyphen becomes a hyphen), and anything genuinely outside the
 * codepage becomes "?". The caller is expected to have already warned the user -
 * this is the last line of defence, not a silent downgrade.
 */
export function sanitizeForStandardFont(text: string): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (isWinAnsiEncodable(cp)) {
      out += ch;
      continue;
    }
    out += SUBSTITUTIONS.get(cp) ?? '?';
  }
  return out;
}

const SUBSTITUTIONS = new Map<number, string>([
  [0x2010, '-'],
  [0x2011, '-'],
  [0x2012, '-'],
  [0x2015, '-'],
  [0x2212, '-'],
  [0x00a0, ' '],
  [0x2007, ' '],
  [0x2009, ' '],
  [0x200a, ' '],
  [0x200b, ''],
  [0x2028, '\n'],
  [0x2029, '\n'],
  [0x2032, "'"],
  [0x2033, '"'],
  [0x2044, '/'],
]);

// ---------------------------------------------------------------------------
// Measurement and wrapping
// ---------------------------------------------------------------------------

/**
 * Measures a string, tolerating characters the font cannot encode.
 *
 * `widthOfTextAtSize` throws on unencodable input for embedded fonts, so the
 * text is sanitised first. Measuring the sanitised form is also the correct
 * thing to do, because that is what will actually be drawn.
 */
export function measureText(font: PDFFont, text: string, size: number): number {
  if (!text) return 0;
  try {
    return font.widthOfTextAtSize(sanitizeForStandardFont(text), size);
  } catch {
    // Fall back to an approximation rather than failing an export outright.
    return text.length * size * 0.5;
  }
}

export interface WrappedLine {
  readonly text: string;
  readonly width: number;
}

/**
 * Greedy word wrap.
 *
 * Explicit newlines always break. A word longer than the box (a URL, a long
 * identifier) is broken mid-word rather than allowed to overflow, because a
 * fixed-size text box in a PDF has nowhere to overflow to.
 */
export function wrapText(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): WrappedLine[] {
  const lines: WrappedLine[] = [];
  if (maxWidth <= 0) return lines;

  for (const paragraph of text.split(/\r\n|\r|\n/)) {
    if (paragraph.length === 0) {
      lines.push({ text: '', width: 0 });
      continue;
    }

    // Keep the trailing space with each word so widths stay accurate.
    const words = paragraph.split(/(\s+)/).filter((w) => w.length > 0);
    let current = '';
    let emitted = 0;

    // Trailing whitespace is dropped before measuring, otherwise a centred or
    // right-aligned line would be offset by the width of its invisible spaces.
    const flush = () => {
      if (current.length === 0) return;
      const trimmed = current.replace(/\s+$/, '');
      lines.push({ text: trimmed, width: measureText(font, trimmed, fontSize) });
      emitted += 1;
      current = '';
    };

    for (const word of words) {
      const candidate = current + word;
      const candidateWidth = measureText(font, candidate, fontSize);

      if (candidateWidth <= maxWidth || current.length === 0) {
        if (candidateWidth > maxWidth && current.length === 0 && !/^\s+$/.test(word)) {
          // A single word wider than the box: break it by characters.
          let chunk = '';
          for (const ch of word) {
            const next = chunk + ch;
            if (measureText(font, next, fontSize) > maxWidth && chunk.length > 0) {
              lines.push({ text: chunk, width: measureText(font, chunk, fontSize) });
              emitted += 1;
              chunk = ch;
            } else {
              chunk = next;
            }
          }
          current = chunk;
          continue;
        }
        current = candidate;
      } else {
        flush();
        if (!/^\s+$/.test(word)) {
          current = word;
        }
      }
    }
    flush();
    // A whitespace-only paragraph still occupies exactly one line, otherwise the
    // caret would have nowhere to sit. `emitted` is tracked per paragraph so
    // this never double-counts a line flush() already produced.
    if (emitted === 0) lines.push({ text: '', width: 0 });
  }

  return lines;
}

/** Total height occupied by `lineCount` lines at the given size and leading. */
export function textBlockHeight(lineCount: number, fontSize: number, lineHeight: number): number {
  return Math.max(1, lineCount) * fontSize * lineHeight;
}

/** X offset of a line within a box of `boxWidth`, for the given alignment. */
export function alignOffset(
  align: 'left' | 'center' | 'right',
  lineWidth: number,
  boxWidth: number,
): number {
  if (align === 'center') return (boxWidth - lineWidth) / 2;
  if (align === 'right') return boxWidth - lineWidth;
  return 0;
}
