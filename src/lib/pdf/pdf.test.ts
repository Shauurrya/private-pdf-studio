import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { PDFCheckBox, PDFDropdown, PDFTextField } from 'pdf-lib';
import {
  countPages,
  loadForAssert,
  makeFormPdf,
  makeNotAPdf,
  makePdf,
  makeTruncatedPdf,
} from '@/test/fixtures';
import { PdfStudioError } from '@/lib/utils/errors';
import { mergePdfs, suggestMergedName } from './merger';
import { describeSplit, planSplit, splitPdf } from './splitter';
import { applyMetadata, parsePdfDate, splitKeywords, stripAllMetadata, summarizeMetadata } from './metadata';
import {
  applyFormValues,
  buildPageRefIndex,
  countFillable,
  emptyFormValues,
  flattenForm,
  initialFormValues,
  readForm,
  resetForm,
} from './forms';
import {
  alignOffset,
  analyzeEncodability,
  cssFontFamily,
  isWinAnsiEncodable,
  measureText,
  sanitizeForStandardFont,
  textBlockHeight,
  wrapText,
} from './fonts';

/**
 * Integration tests against real PDFs.
 *
 * Fixtures are generated with pdf-lib at run time (see src/test/fixtures.ts), so
 * these assertions are made against genuine PDF structure rather than a mock.
 * pdf.js is not used here - it needs a worker, which jsdom does not provide;
 * anything that requires rendering is covered separately and honestly marked.
 */

describe('merge', () => {
  it('concatenates documents and preserves the page count', async () => {
    const a = await makePdf({ pageCount: 3, title: 'A' });
    const b = await makePdf({ pageCount: 2, title: 'B' });

    const result = await mergePdfs([
      { bytes: a, name: 'a.pdf' },
      { bytes: b, name: 'b.pdf' },
    ]);

    expect(result.pageCount).toBe(5);
    expect(await countPages(result.bytes)).toBe(5);
  });

  it('reports where each input landed', async () => {
    const a = await makePdf({ pageCount: 3 });
    const b = await makePdf({ pageCount: 2 });
    const result = await mergePdfs([
      { bytes: a, name: 'a.pdf' },
      { bytes: b, name: 'b.pdf' },
    ]);
    expect(result.segments).toEqual([
      { name: 'a.pdf', from: 0, to: 2 },
      { name: 'b.pdf', from: 3, to: 4 },
    ]);
  });

  it('preserves differing page sizes and orientations', async () => {
    const a4 = await makePdf({ pageCount: 1, size: [595.28, 841.89] });
    const landscape = await makePdf({ pageCount: 1, size: [841.89, 595.28] });
    const letter = await makePdf({ pageCount: 1, size: [612, 792] });

    const result = await mergePdfs([
      { bytes: a4, name: 'a4.pdf' },
      { bytes: landscape, name: 'landscape.pdf' },
      { bytes: letter, name: 'letter.pdf' },
    ]);

    const doc = await loadForAssert(result.bytes);
    const sizes = doc.getPages().map((p) => p.getSize());
    expect(sizes[0]?.width).toBeCloseTo(595.28, 1);
    expect(sizes[1]?.width).toBeCloseTo(841.89, 1);
    expect(sizes[1]?.height).toBeCloseTo(595.28, 1);
    expect(sizes[2]?.width).toBeCloseTo(612, 1);
  });

  it('preserves per-page rotation', async () => {
    const rotated = await makePdf({ pageCount: 3, rotations: [0, 90, 270] });
    const result = await mergePdfs([{ bytes: rotated, name: 'r.pdf' }]);
    const doc = await loadForAssert(result.bytes);
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([0, 90, 270]);
  });

  it('honours a page subset', async () => {
    const source = await makePdf({ pageCount: 10 });
    const result = await mergePdfs([{ bytes: source, name: 's.pdf', pageIndices: [0, 4, 9] }]);
    expect(result.pageCount).toBe(3);
  });

  it('rejects a non-PDF input by content, not by name', async () => {
    await expect(mergePdfs([{ bytes: makeNotAPdf(), name: 'evil.pdf' }])).rejects.toBeInstanceOf(
      PdfStudioError,
    );
  });

  it('refuses an empty input list', async () => {
    await expect(mergePdfs([])).rejects.toBeInstanceOf(PdfStudioError);
  });

  it('handles a 120-page document', async () => {
    const big = await makePdf({ pageCount: 120 });
    const result = await mergePdfs([{ bytes: big, name: 'big.pdf' }]);
    expect(result.pageCount).toBe(120);
  });

  it('suggests a sensible output name', () => {
    expect(suggestMergedName([{ name: 'report.pdf' }])).toBe('report-merged.pdf');
  });
});

describe('split planning', () => {
  it('produces one group per contiguous run', () => {
    expect(planSplit('ranges', 10, { rangeExpression: '1-3,8-10' })).toEqual([
      [0, 1, 2],
      [7, 8, 9],
    ]);
  });

  it('produces one file per page', () => {
    expect(planSplit('every-page', 3, {})).toEqual([[0], [1], [2]]);
  });

  it('chunks by a fixed size, with a short final chunk', () => {
    expect(planSplit('fixed-size', 5, { chunkSize: 2 })).toEqual([[0, 1], [2, 3], [4]]);
  });

  it('collapses everything into one file when asked', () => {
    expect(planSplit('single-file', 5, { rangeExpression: '1,3,5' })).toEqual([[0, 2, 4]]);
  });

  it('previews without doing any work', () => {
    const preview = describeSplit('ranges', 10, { rangeExpression: '1-3,8-10' });
    expect(preview).toEqual({ fileCount: 2, pageCount: 6, detail: '1-3 | 8-10' });
  });

  it('reports an invalid range as an error rather than throwing', () => {
    const preview = describeSplit('ranges', 5, { rangeExpression: '99' });
    expect('error' in preview).toBe(true);
  });
});

describe('split', () => {
  it('writes one file per range with the right pages', async () => {
    const source = await makePdf({ pageCount: 10 });
    const outputs = await splitPdf({
      bytes: source,
      fileName: 'source.pdf',
      mode: 'ranges',
      rangeExpression: '1-3,8-10',
    });

    expect(outputs).toHaveLength(2);
    expect(await countPages(outputs[0]!.bytes)).toBe(3);
    expect(await countPages(outputs[1]!.bytes)).toBe(3);
    expect(outputs[0]!.fileName).toBe('source-p1-3.pdf');
    expect(outputs[1]!.fileName).toBe('source-p8-10.pdf');
  });

  it('splits a single-page document into exactly one file', async () => {
    const source = await makePdf({ pageCount: 1 });
    const outputs = await splitPdf({ bytes: source, fileName: 'one.pdf', mode: 'every-page' });
    expect(outputs).toHaveLength(1);
    expect(await countPages(outputs[0]!.bytes)).toBe(1);
  });

  it('rejects a corrupt document', async () => {
    await expect(
      splitPdf({ bytes: await makeTruncatedPdf(), fileName: 'broken.pdf', mode: 'every-page' }),
    ).rejects.toBeInstanceOf(PdfStudioError);
  });
});

describe('metadata', () => {
  it('parses PDF date strings', () => {
    const iso = parsePdfDate("D:20240115103000+01'00'");
    expect(iso).not.toBeNull();
    expect(new Date(iso as string).getUTCFullYear()).toBe(2024);
    expect(parsePdfDate(undefined)).toBeNull();
    expect(parsePdfDate('garbage')).toBeNull();
  });

  it('splits keywords on commas and semicolons', () => {
    expect(splitKeywords('a, b; c ,, d')).toEqual(['a', 'b', 'c', 'd']);
  });

  it('writes the fields it is given', async () => {
    const doc = await PDFDocument.load(await makePdf({ pageCount: 1 }), { updateMetadata: false });
    applyMetadata(doc, {
      values: { title: 'New title', author: 'Ada', keywords: 'x, y' },
      remove: false,
      stampProducer: true,
    });
    const reloaded = await loadForAssert(await doc.save());
    expect(reloaded.getTitle()).toBe('New title');
    expect(reloaded.getAuthor()).toBe('Ada');
    expect(reloaded.getProducer()).toBe('Private PDF Studio');
  });

  it('removes the Info dictionary entries entirely', async () => {
    const doc = await PDFDocument.load(
      await makePdf({ pageCount: 1, title: 'Secret report', author: 'Jane Doe' }),
      { updateMetadata: false },
    );
    expect(doc.getTitle()).toBe('Secret report');

    stripAllMetadata(doc);
    const reloaded = await loadForAssert(await doc.save());

    // Absent, not blanked - a reader must not show "Author: (empty)".
    expect(reloaded.getTitle()).toBeUndefined();
    expect(reloaded.getAuthor()).toBeUndefined();
    expect(reloaded.getSubject()).toBeUndefined();
  });

  it('does not leave the removed values recoverable in the saved bytes', async () => {
    const doc = await PDFDocument.load(
      await makePdf({ pageCount: 1, title: 'Secret report', author: 'Jane Doe' }),
      { updateMetadata: false },
    );
    stripAllMetadata(doc);
    // `useObjectStreams: false` keeps the output greppable, so this asserts on
    // the real bytes rather than on the API's view of them.
    const saved = await doc.save({ useObjectStreams: false });
    const text = new TextDecoder('latin1').decode(saved);
    expect(text).not.toContain('Secret report');
    expect(text).not.toContain('Jane Doe');
  });

  it('summarises only the fields that are actually populated', () => {
    const rows = summarizeMetadata({
      title: 'T',
      author: '',
      subject: '   ',
      keywords: 'k',
      creator: '',
      producer: '',
      creationDate: null,
      modificationDate: null,
    });
    expect(rows.map((r) => r.label)).toEqual(['Title', 'Keywords']);
  });
});

describe('forms', () => {
  it('reads every supported field type', async () => {
    const doc = await loadForAssert(await makeFormPdf());
    const { fields, hasForm } = readForm(doc, buildPageRefIndex(doc));

    expect(hasForm).toBe(true);
    const byName = new Map(fields.map((f) => [f.name, f]));
    expect(byName.get('applicant.name')?.kind).toBe('text');
    expect(byName.get('applicant.agree')?.kind).toBe('checkbox');
    expect(byName.get('applicant.plan')?.kind).toBe('radio');
    expect(byName.get('applicant.country')?.kind).toBe('dropdown');
    expect(byName.get('applicant.languages')?.kind).toBe('optionlist');
  });

  it('reports which page a widget sits on', async () => {
    const doc = await loadForAssert(await makeFormPdf());
    const { fields } = readForm(doc, buildPageRefIndex(doc));
    for (const field of fields) {
      expect(field.pageIndices).toEqual([0]);
    }
  });

  it('detects a multiline text field', async () => {
    const doc = await loadForAssert(await makeFormPdf());
    const { fields } = readForm(doc, buildPageRefIndex(doc));
    const notes = fields.find((f) => f.name === 'applicant.notes');
    expect(notes?.kind === 'text' && notes.multiline).toBe(true);
  });

  it('returns an empty result for a document with no form', async () => {
    const doc = await loadForAssert(await makePdf({ pageCount: 1 }));
    const { fields, hasForm } = readForm(doc, buildPageRefIndex(doc));
    expect(hasForm).toBe(false);
    expect(fields).toHaveLength(0);
  });

  it('writes values back into the document', async () => {
    const doc = await loadForAssert(await makeFormPdf());
    const result = applyFormValues(doc, {
      'applicant.name': 'Ada Lovelace',
      'applicant.agree': true,
      'applicant.plan': 'pro',
      'applicant.country': 'Japan',
      'applicant.languages': ['English', 'Japanese'],
    });

    expect(result.failures).toHaveLength(0);
    expect(result.applied).toBe(5);

    const form = doc.getForm();
    expect((form.getField('applicant.name') as PDFTextField).getText()).toBe('Ada Lovelace');
    expect((form.getField('applicant.agree') as PDFCheckBox).isChecked()).toBe(true);
    expect((form.getField('applicant.country') as PDFDropdown).getSelected()).toEqual(['Japan']);
  });

  it('survives a round-trip through save and reload', async () => {
    const doc = await loadForAssert(await makeFormPdf());
    applyFormValues(doc, { 'applicant.name': 'Persisted' });
    const reloaded = await loadForAssert(await doc.save());
    expect((reloaded.getForm().getField('applicant.name') as PDFTextField).getText()).toBe('Persisted');
  });

  it('collects per-field failures instead of losing every other value', async () => {
    const doc = await loadForAssert(await makeFormPdf());
    const result = applyFormValues(doc, {
      'applicant.name': 'Kept',
      'does.not.exist': 'ignored',
    });
    expect(result.applied).toBe(1);
    expect(result.failures.map((f) => f.name)).toEqual(['does.not.exist']);
  });

  it('flattens so the fields no longer exist', async () => {
    const doc = await loadForAssert(await makeFormPdf());
    applyFormValues(doc, { 'applicant.name': 'Flattened value' });

    expect(flattenForm(doc).ok).toBe(true);

    const reloaded = await loadForAssert(await doc.save());
    expect(reloaded.getForm().getFields()).toHaveLength(0);
  });

  it('clears every field on reset', async () => {
    const doc = await loadForAssert(await makeFormPdf());
    applyFormValues(doc, { 'applicant.name': 'Something', 'applicant.agree': true });
    resetForm(doc);
    const form = doc.getForm();
    expect((form.getField('applicant.name') as PDFTextField).getText()).toBeUndefined();
    expect((form.getField('applicant.agree') as PDFCheckBox).isChecked()).toBe(false);
  });

  it('builds initial and empty value maps', async () => {
    const doc = await loadForAssert(await makeFormPdf());
    const { fields } = readForm(doc, buildPageRefIndex(doc));
    const initial = initialFormValues(fields);
    const empty = emptyFormValues(fields);
    expect(Object.keys(initial).length).toBe(countFillable(fields));
    expect(empty['applicant.agree']).toBe(false);
    expect(empty['applicant.languages']).toEqual([]);
  });
});

describe('fonts', () => {
  it('maps families to a real CSS stack', () => {
    expect(cssFontFamily('times')).toContain('Times');
    expect(cssFontFamily('courier')).toContain('Courier');
    expect(cssFontFamily('helvetica')).toContain('Helvetica');
  });

  it('knows what WinAnsi can encode', () => {
    expect(isWinAnsiEncodable('A'.codePointAt(0) as number)).toBe(true);
    expect(isWinAnsiEncodable(0x00e9)).toBe(true); // e-acute
    expect(isWinAnsiEncodable(0x20ac)).toBe(true); // euro
    expect(isWinAnsiEncodable(0x4e2d)).toBe(false); // CJK
    expect(isWinAnsiEncodable(0x0416)).toBe(false); // Cyrillic
  });

  it('reports unsupported characters up front rather than failing at export', () => {
    const report = analyzeEncodability('Hello 中文');
    expect(report.ok).toBe(false);
    expect(report.unsupported).toEqual(['中', '文']);
  });

  it('accepts ordinary Latin text', () => {
    expect(analyzeEncodability('Café naïve — façade').ok).toBe(true);
  });

  it('substitutes rather than dropping when it has to', () => {
    // Non-breaking hyphen becomes a plain hyphen; CJK becomes a question mark.
    expect(sanitizeForStandardFont(`a${String.fromCharCode(0x2011)}b`)).toBe('a-b');
    expect(sanitizeForStandardFont('中')).toBe('?');
  });

  it('wraps text to the available width', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const lines = wrapText('The quick brown fox jumps over the lazy dog', font, 12, 100);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(line.width).toBeLessThanOrEqual(100.5);
    }
  });

  it('honours explicit newlines', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    expect(wrapText('a\nb\nc', font, 12, 500).map((l) => l.text)).toEqual(['a', 'b', 'c']);
  });

  it('gives a whitespace-only paragraph exactly one line', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    expect(wrapText('   ', font, 12, 200)).toHaveLength(1);
    expect(wrapText('', font, 12, 200)).toHaveLength(1);
  });

  it('breaks a word that cannot fit rather than overflowing', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const lines = wrapText('supercalifragilisticexpialidocious', font, 14, 60);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line.width).toBeLessThanOrEqual(60.5);
  });

  it('measures trimmed line widths, so alignment is not skewed by trailing spaces', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const lines = wrapText('hello world', font, 12, 40);
    const first = lines[0];
    expect(first).toBeDefined();
    expect(first!.width).toBeCloseTo(measureText(font, first!.text, 12), 5);
  });

  it('computes block height and alignment offsets', () => {
    expect(textBlockHeight(3, 10, 1.2)).toBeCloseTo(36, 6);
    expect(alignOffset('left', 50, 100)).toBe(0);
    expect(alignOffset('center', 50, 100)).toBe(25);
    expect(alignOffset('right', 50, 100)).toBe(50);
  });
});
