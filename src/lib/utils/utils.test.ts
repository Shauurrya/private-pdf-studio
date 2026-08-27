import { describe, expect, it } from 'vitest';
import { PdfStudioError, asStudioError, classifyUnknownError, errorCodeOf } from './errors';
import {
  extensionOf,
  findPdfHeaderOffset,
  formatBytes,
  readPdfVersion,
  sanitizeFileName,
  sniffType,
  stripExtension,
  suffixFileName,
  withPdfExtension,
} from './files';
import { contrastRatio, isValidHexColor, parseHexColor, readableTextOn, rgbToHex, toRgb, withAlpha } from './color';
import { contiguousRuns, formatPageRange, parsePageRange, tryParsePageRange } from './ranges';
import { cn } from './cn';

describe('file sniffing', () => {
  const withPrefix = (prefix: number[], body: string) =>
    new Uint8Array([...prefix, ...new TextEncoder().encode(body)]);

  it('identifies a PDF by its header, not its name', () => {
    expect(sniffType(new TextEncoder().encode('%PDF-1.7\n...'))).toBe('pdf');
  });

  it('tolerates junk before the header, as real-world files have', () => {
    const bytes = withPrefix([0x0a, 0x0a, 0x20], '%PDF-1.4 rest');
    expect(sniffType(bytes)).toBe('pdf');
    expect(findPdfHeaderOffset(bytes)).toBe(3);
  });

  it('rejects a header buried past the first kilobyte', () => {
    const filler = new Uint8Array(2000).fill(0x41);
    const bytes = new Uint8Array([...filler, ...new TextEncoder().encode('%PDF-1.4')]);
    expect(sniffType(bytes)).toBe('unknown');
  });

  it('recognises the image formats it accepts', () => {
    expect(sniffType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png');
    expect(sniffType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    const webp = new Uint8Array(12);
    webp.set([0x52, 0x49, 0x46, 0x46], 0);
    webp.set([0x57, 0x45, 0x42, 0x50], 8);
    expect(sniffType(webp)).toBe('webp');
  });

  it('does not mistake a text file for a PDF', () => {
    expect(sniffType(new TextEncoder().encode('just some text'))).toBe('unknown');
  });

  it('reads the version from the header', () => {
    expect(readPdfVersion(new TextEncoder().encode('%PDF-1.7\n'))).toBe('1.7');
    expect(readPdfVersion(new TextEncoder().encode('not a pdf'))).toBeNull();
  });
});

describe('filename handling', () => {
  it('strips characters no filesystem accepts', () => {
    expect(sanitizeFileName('a/b\\c:d*e?f"g<h>i|j.pdf')).toBe('a_b_c_d_e_f_g_h_i_j.pdf');
  });

  it('preserves spaces and hyphens', () => {
    expect(sanitizeFileName('Q3 report-final.pdf')).toBe('Q3 report-final.pdf');
  });

  it('removes control characters', () => {
    const nul = String.fromCharCode(0);
    const bell = String.fromCharCode(7);
    expect(sanitizeFileName(`re${nul}port${bell}.pdf`)).toBe('report.pdf');
  });

  it('never returns an empty name', () => {
    expect(sanitizeFileName('')).toBe('document');
    expect(sanitizeFileName('...')).toBe('document');
  });

  it('escapes Windows device names', () => {
    expect(sanitizeFileName('CON.pdf')).toBe('_CON.pdf');
    expect(sanitizeFileName('lpt1.pdf')).toBe('_lpt1.pdf');
  });

  it('drops leading dots and trailing dots or spaces', () => {
    expect(sanitizeFileName('.hidden.pdf')).toBe('hidden.pdf');
    expect(sanitizeFileName('name.pdf  ')).toBe('name.pdf');
  });

  it('caps the length while keeping the extension', () => {
    const long = `${'a'.repeat(400)}.pdf`;
    const result = sanitizeFileName(long);
    expect(result.length).toBeLessThanOrEqual(204);
    expect(result.endsWith('.pdf')).toBe(true);
  });

  it('adds the pdf extension exactly once', () => {
    expect(withPdfExtension('report')).toBe('report.pdf');
    expect(withPdfExtension('report.pdf')).toBe('report.pdf');
    expect(withPdfExtension('report.PDF')).toBe('report.PDF');
  });

  it('suffixes before the extension', () => {
    expect(suffixFileName('report.pdf', '-edited')).toBe('report-edited.pdf');
  });

  it('splits extensions without treating a leading dot as one', () => {
    expect(extensionOf('a.pdf')).toBe('.pdf');
    expect(extensionOf('.hidden')).toBe('');
    expect(stripExtension('a.b.pdf')).toBe('a.b');
  });
});

describe('formatBytes', () => {
  it('formats across units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1024 * 1024 * 3.5)).toBe('3.5 MB');
  });

  it('handles nonsense defensively', () => {
    expect(formatBytes(Number.NaN)).toBe('-');
    expect(formatBytes(-5)).toBe('-');
  });
});

describe('page ranges', () => {
  it('parses single pages, ranges and lists', () => {
    expect(parsePageRange('1-5', 10).indices).toEqual([0, 1, 2, 3, 4]);
    expect(parsePageRange('1,3,7', 10).indices).toEqual([0, 2, 6]);
    expect(parsePageRange('1-3,8-10', 10).indices).toEqual([0, 1, 2, 7, 8, 9]);
  });

  it('treats an empty expression and "all" as the whole document', () => {
    expect(parsePageRange('', 3).indices).toEqual([0, 1, 2]);
    expect(parsePageRange('all', 3).indices).toEqual([0, 1, 2]);
  });

  it('supports open-ended ranges', () => {
    expect(parsePageRange('3-', 5).indices).toEqual([2, 3, 4]);
    expect(parsePageRange('-2', 5).indices).toEqual([0, 1]);
  });

  it('normalises a backwards range rather than rejecting an obvious typo', () => {
    expect(parsePageRange('9-4', 10).indices).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it('de-duplicates overlapping ranges', () => {
    expect(parsePageRange('1-3,2-4', 10).indices).toEqual([0, 1, 2, 3]);
  });

  it('accepts unicode dashes a word processor may have substituted', () => {
    const enDash = String.fromCharCode(0x2013);
    expect(parsePageRange(`1${enDash}3`, 10).indices).toEqual([0, 1, 2]);
  });

  it('rejects out-of-range and malformed input', () => {
    expect(() => parsePageRange('0', 5)).toThrow(PdfStudioError);
    expect(() => parsePageRange('6', 5)).toThrow(PdfStudioError);
    expect(() => parsePageRange('abc', 5)).toThrow(PdfStudioError);
    expect(() => parsePageRange('-', 5)).toThrow(PdfStudioError);
  });

  it('reports failures without throwing, for live validation', () => {
    const bad = tryParsePageRange('99', 5);
    expect(bad.ok).toBe(false);
    const good = tryParsePageRange('2', 5);
    expect(good.ok).toBe(true);
  });

  it('formats indices back into the shortest notation', () => {
    expect(formatPageRange([0, 1, 2, 5, 7, 8])).toBe('1-3, 6, 8-9');
    expect(formatPageRange([])).toBe('');
  });

  it('groups contiguous runs, which decides the split output count', () => {
    expect(contiguousRuns([0, 1, 2, 7, 8])).toEqual([
      [0, 1, 2],
      [7, 8],
    ]);
  });
});

describe('colour', () => {
  it('parses the shorthand and full forms', () => {
    expect(parseHexColor('#fff')).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(parseHexColor('000000')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    const withAlphaChannel = parseHexColor('#ff000080');
    expect(withAlphaChannel?.a).toBeCloseTo(128 / 255, 3);
  });

  it('returns null rather than silently producing black', () => {
    expect(parseHexColor('nonsense')).toBeNull();
    expect(isValidHexColor('#12345')).toBe(false);
  });

  it('falls back explicitly when asked to', () => {
    expect(toRgb('nope', { r: 0.5, g: 0.5, b: 0.5 })).toEqual({ r: 0.5, g: 0.5, b: 0.5 });
  });

  it('round-trips through hex', () => {
    expect(rgbToHex(toRgb('#3366cc'))).toBe('#3366cc');
  });

  it('builds rgba strings for canvas use', () => {
    expect(withAlpha('#ff0000', 0.5)).toBe('rgba(255, 0, 0, 0.5)');
  });

  it('chooses legible text for a background', () => {
    expect(readableTextOn('#ffffff')).toBe('#000000');
    expect(readableTextOn('#000000')).toBe('#ffffff');
  });

  it('computes contrast ratios symmetrically', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
  });
});

describe('error taxonomy', () => {
  it('classifies pdf.js exceptions by name', () => {
    expect(classifyUnknownError({ name: 'PasswordException', message: 'No password given' })).toBe('PASSWORD_REQUIRED');
    expect(classifyUnknownError({ name: 'PasswordException', message: 'Incorrect Password' })).toBe('WRONG_PASSWORD');
    expect(classifyUnknownError({ name: 'InvalidPDFException', message: 'bad xref' })).toBe('CORRUPT_PDF');
    expect(classifyUnknownError({ name: 'AbortError', message: 'aborted' })).toBe('CANCELLED');
  });

  it('recognises storage and memory failures', () => {
    expect(classifyUnknownError({ name: 'QuotaExceededError', message: 'quota' })).toBe('STORAGE_QUOTA');
    expect(classifyUnknownError(new Error('Out of memory'))).toBe('OUT_OF_MEMORY');
  });

  it('always yields a presentable message', () => {
    const error = new PdfStudioError('CORRUPT_PDF');
    expect(error.presentation.title).toBeTruthy();
    expect(error.presentation.description).toBeTruthy();
  });

  it('preserves an existing studio error rather than re-wrapping it', () => {
    const original = new PdfStudioError('FILE_TOO_LARGE');
    expect(asStudioError(original)).toBe(original);
  });

  it('falls back to the supplied code for genuinely unknown errors', () => {
    expect(errorCodeOf(asStudioError(new Error('???'), 'EXPORT_FAILED'))).toBe('EXPORT_FAILED');
  });
});

describe('cn', () => {
  it('joins strings, arrays and conditional maps', () => {
    expect(cn('a', ['b', 'c'], { d: true, e: false }, null, undefined, false)).toBe('a b c d');
  });

  it('keeps zero but drops empty strings', () => {
    expect(cn(0, '', 'x')).toBe('0 x');
  });
});
