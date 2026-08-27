import {
  PDFCheckBox,
  type PDFDocument,
  PDFDropdown,
  type PDFField,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
} from 'pdf-lib';
import type { FormField, FormValues } from '@/types/document';
import { PdfStudioError } from '@/lib/utils/errors';

/**
 * AcroForm support.
 *
 * pdf-lib is used for both reading and writing here (rather than pdf.js for
 * reading, as elsewhere) because the field model has to round-trip: the same
 * object identity that reports a field's options must later receive its value.
 * Reading through one library and writing through another invites subtle
 * mismatches in how field names are qualified.
 *
 * XFA forms are explicitly out of scope. They are a different, XML-based
 * technology that happens to live inside a PDF container, deprecated in
 * PDF 2.0, and unsupported by pdf-lib. `detectXfa` exists so the UI can say so
 * rather than showing an empty field list.
 */

export interface ReadFormResult {
  readonly fields: readonly FormField[];
  readonly hasForm: boolean;
}

export function readForm(doc: PDFDocument, pageRefIndex: Map<string, number>): ReadFormResult {
  let raw: PDFField[];
  try {
    raw = doc.getForm().getFields();
  } catch {
    // A malformed /AcroForm makes getForm() throw. That is not fatal - the rest
    // of the document is still perfectly editable.
    return { fields: [], hasForm: false };
  }

  const fields: FormField[] = [];

  for (const field of raw) {
    const name = field.getName();
    const pageIndices = widgetPageIndices(field, pageRefIndex);
    const base = {
      name,
      pageIndices,
      readOnly: field.isReadOnly(),
      required: field.isRequired(),
    };

    if (field instanceof PDFTextField) {
      fields.push({
        ...base,
        kind: 'text',
        multiline: field.isMultiline(),
        maxLength: field.getMaxLength() ?? null,
        value: field.getText() ?? '',
      });
      continue;
    }

    if (field instanceof PDFCheckBox) {
      fields.push({ ...base, kind: 'checkbox', value: field.isChecked() });
      continue;
    }

    if (field instanceof PDFRadioGroup) {
      fields.push({
        ...base,
        kind: 'radio',
        options: field.getOptions(),
        value: field.getSelected() ?? null,
      });
      continue;
    }

    if (field instanceof PDFDropdown) {
      const selected = field.getSelected();
      fields.push({
        ...base,
        kind: 'dropdown',
        options: field.getOptions(),
        editable: field.isEditable(),
        value: selected.length > 0 ? (selected[0] as string) : null,
      });
      continue;
    }

    if (field instanceof PDFOptionList) {
      fields.push({
        ...base,
        kind: 'optionlist',
        options: field.getOptions(),
        multiSelect: field.isMultiselect(),
        value: field.getSelected(),
      });
      continue;
    }

    // Push buttons and anything unrecognised. Surfaced so the inspector's field
    // count matches the document, but not offered as fillable.
    fields.push({ ...base, kind: 'button' });
  }

  return { fields, hasForm: fields.length > 0 };
}

/**
 * Maps a field's widget annotations onto working-page indices.
 *
 * A single logical field can have widgets on several pages (a signature block
 * repeated in a footer, for instance), which is why this returns a list. Widgets
 * whose /P is missing are skipped rather than guessed at.
 */
function widgetPageIndices(field: PDFField, pageRefIndex: Map<string, number>): number[] {
  const out = new Set<number>();
  try {
    for (const widget of field.acroField.getWidgets()) {
      const ref = widget.P();
      if (!ref) continue;
      const index = pageRefIndex.get(ref.toString());
      if (index !== undefined) out.add(index);
    }
  } catch {
    // Widget traversal can fail on damaged files; an empty list is a safe answer.
  }
  return [...out].sort((a, b) => a - b);
}

/** Builds the ref -> page-index map `readForm` needs. */
export function buildPageRefIndex(doc: PDFDocument): Map<string, number> {
  const map = new Map<string, number>();
  doc.getPages().forEach((page, index) => {
    map.set(page.ref.toString(), index);
  });
  return map;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export interface ApplyFormResult {
  readonly applied: number;
  /** Fields that could not be written, with the reason. */
  readonly failures: readonly { name: string; reason: string }[];
}

/**
 * Writes user-supplied values back into the form.
 *
 * Individual field failures are collected rather than thrown: one field with a
 * broken appearance stream should not cost the user every other value they
 * typed. The caller surfaces the failures.
 */
export function applyFormValues(doc: PDFDocument, values: FormValues): ApplyFormResult {
  const failures: { name: string; reason: string }[] = [];
  let applied = 0;

  let form;
  try {
    form = doc.getForm();
  } catch (cause) {
    throw new PdfStudioError('FORM_FLATTEN_FAILED', { cause, detail: 'Document has no usable form' });
  }

  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) continue;
    try {
      const field = form.getField(name);

      if (field instanceof PDFTextField) {
        field.setText(typeof value === 'string' ? value : value === null ? '' : String(value));
        applied += 1;
      } else if (field instanceof PDFCheckBox) {
        if (value === true) field.check();
        else field.uncheck();
        applied += 1;
      } else if (field instanceof PDFRadioGroup) {
        if (typeof value === 'string' && value.length > 0) field.select(value);
        else field.clear();
        applied += 1;
      } else if (field instanceof PDFDropdown) {
        if (typeof value === 'string' && value.length > 0) field.select(value);
        else field.clear();
        applied += 1;
      } else if (field instanceof PDFOptionList) {
        const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
        if (list.length > 0) field.select(list);
        else field.clear();
        applied += 1;
      }
    } catch (err) {
      failures.push({ name, reason: err instanceof Error ? err.message : String(err) });
    }
  }

  return { applied, failures };
}

/**
 * Flattens the form: field values are painted into the page content and the
 * interactive fields are removed. After this the values are no longer editable,
 * which is the whole point - it is how you send a filled form to someone
 * without them being able to change what you entered.
 *
 * `updateFieldAppearances: true` regenerates appearance streams first. Without
 * it, a viewer that had been relying on /NeedAppearances would flatten blank
 * boxes: the values would be in the file but invisible on the page.
 */
export function flattenForm(doc: PDFDocument): { ok: boolean; reason?: string } {
  try {
    const form = doc.getForm();
    if (form.getFields().length === 0) return { ok: true };
    form.flatten({ updateFieldAppearances: true });
    return { ok: true };
  } catch (err) {
    // Fall back to flattening without regenerating appearances: on some
    // documents the appearance generator trips over an exotic font, but the
    // existing streams are perfectly good.
    try {
      doc.getForm().flatten({ updateFieldAppearances: false });
      return { ok: true, reason: 'Flattened using existing field appearances' };
    } catch {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  }
}

/** Clears every field back to its empty state. */
export function resetForm(doc: PDFDocument): void {
  const form = doc.getForm();
  for (const field of form.getFields()) {
    try {
      if (field instanceof PDFTextField) field.setText('');
      else if (field instanceof PDFCheckBox) field.uncheck();
      else if (field instanceof PDFRadioGroup) field.clear();
      else if (field instanceof PDFDropdown) field.clear();
      else if (field instanceof PDFOptionList) field.clear();
    } catch {
      // A field that refuses to clear is left as it was.
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers for the UI
// ---------------------------------------------------------------------------

export function initialFormValues(fields: readonly FormField[]): FormValues {
  const out: FormValues = {};
  for (const field of fields) {
    switch (field.kind) {
      case 'text':
        out[field.name] = field.value;
        break;
      case 'checkbox':
        out[field.name] = field.value;
        break;
      case 'radio':
      case 'dropdown':
        out[field.name] = field.value;
        break;
      case 'optionlist':
        out[field.name] = [...field.value];
        break;
      case 'button':
        break;
    }
  }
  return out;
}

export function emptyFormValues(fields: readonly FormField[]): FormValues {
  const out: FormValues = {};
  for (const field of fields) {
    switch (field.kind) {
      case 'text':
        out[field.name] = '';
        break;
      case 'checkbox':
        out[field.name] = false;
        break;
      case 'radio':
      case 'dropdown':
        out[field.name] = null;
        break;
      case 'optionlist':
        out[field.name] = [];
        break;
      case 'button':
        break;
    }
  }
  return out;
}

export function isFillable(field: FormField): boolean {
  return field.kind !== 'button' && !field.readOnly;
}

export function countFillable(fields: readonly FormField[]): number {
  return fields.filter(isFillable).length;
}
