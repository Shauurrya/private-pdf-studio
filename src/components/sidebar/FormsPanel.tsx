'use client';

import { Info, RotateCcw, TextCursorInput } from 'lucide-react';
import type { FormField } from '@/types/document';
import { isFillable } from '@/lib/pdf/forms';
import { useDocumentStore } from '@/store/documentStore';
import { useUiStore } from '@/store/uiStore';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Feedback';
import { Checkbox, Field, Select, TextArea, TextInput } from '@/components/ui/Fields';

/**
 * The form filler.
 *
 * Values are held in the document store and written into the PDF at export
 * time, not on every keystroke - re-serialising a document per character would
 * be unusable on anything but a trivial form.
 *
 * Flattening is deliberately not offered here. It is an export decision (it
 * changes the file you produce, not the values you hold), so it lives in the
 * Export dialog and this panel says so rather than duplicating the control.
 */

export function FormsPanel() {
  const fields = useDocumentStore((s) => s.formFields);
  const values = useDocumentStore((s) => s.formValues);
  const setFormValue = useDocumentStore((s) => s.setFormValue);
  const resetFormValues = useDocumentStore((s) => s.resetFormValues);
  const openDialog = useUiStore((s) => s.openDialog);

  if (fields.length === 0) {
    return (
      <EmptyState
        icon={<TextCursorInput className="h-8 w-8" aria-hidden="true" />}
        title="No form fields"
        description="This PDF has no interactive AcroForm fields. You can still add text with the text tool."
      />
    );
  }

  const fillable = fields.filter(isFillable);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <p className="text-2xs text-content-muted">
          {fillable.length} fillable field{fillable.length === 1 ? '' : 's'}
        </p>
        <Button size="sm" variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={resetFormValues}>
          Reset
        </Button>
      </div>

      <div className="scrollbar-slim min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {fields.map((field) => (
          <FormFieldControl
            key={field.name}
            field={field}
            value={values?.[field.name]}
            onChange={(next) => setFormValue(field.name, next)}
          />
        ))}
      </div>

      <div className="border-t border-border p-3">
        <div className="flex gap-2 rounded-lg bg-surface-sunken p-2.5">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-content-faint" aria-hidden="true" />
          <p className="text-2xs leading-relaxed text-content-muted">
            Values are written into the PDF when you export. To make them permanent and
            uneditable, turn on{' '}
            <button
              type="button"
              onClick={() => openDialog('export')}
              className="font-medium text-accent underline-offset-2 hover:underline"
            >
              Flatten form fields
            </button>{' '}
            in the export options.
          </p>
        </div>
      </div>
    </div>
  );
}

interface FormFieldControlProps {
  readonly field: FormField;
  readonly value: string | boolean | string[] | null | undefined;
  readonly onChange: (value: string | boolean | string[] | null) => void;
}

function FormFieldControl({ field, value, onChange }: FormFieldControlProps) {
  const label = friendlyName(field.name);

  if (field.kind === 'button') {
    return (
      <div className="rounded-lg border border-dashed border-border px-3 py-2">
        <p className="text-xs text-content-muted">{label}</p>
        <p className="mt-0.5 text-2xs text-content-faint">Push button - not fillable</p>
      </div>
    );
  }

  if (field.kind === 'checkbox') {
    return (
      <Checkbox
        label={label}
        checked={value === true}
        disabled={field.readOnly}
        onChange={(event) => onChange(event.currentTarget.checked)}
        {...(field.readOnly ? { hint: 'Read only' } : {})}
      />
    );
  }

  if (field.kind === 'text') {
    return (
      <Field
        label={label}
        required={field.required}
        {...(field.readOnly ? { hint: 'Read only' } : {})}
      >
        {({ id, describedBy }) =>
          field.multiline ? (
            <TextArea
              id={id}
              aria-describedby={describedBy}
              value={typeof value === 'string' ? value : ''}
              disabled={field.readOnly}
              maxLength={field.maxLength ?? undefined}
              onChange={(event) => onChange(event.currentTarget.value)}
            />
          ) : (
            <TextInput
              id={id}
              aria-describedby={describedBy}
              value={typeof value === 'string' ? value : ''}
              disabled={field.readOnly}
              maxLength={field.maxLength ?? undefined}
              onChange={(event) => onChange(event.currentTarget.value)}
            />
          )
        }
      </Field>
    );
  }

  if (field.kind === 'dropdown' || field.kind === 'radio') {
    const options = [
      { value: '', label: field.kind === 'radio' ? 'Not selected' : 'Choose...' },
      ...field.options.map((option) => ({ value: option, label: option })),
    ];
    return (
      <Field label={label} required={field.required} {...(field.readOnly ? { hint: 'Read only' } : {})}>
        {({ id, describedBy }) => (
          <Select
            id={id}
            aria-describedby={describedBy}
            options={options}
            disabled={field.readOnly}
            value={typeof value === 'string' ? value : ''}
            onChange={(event) => onChange(event.currentTarget.value || null)}
          />
        )}
      </Field>
    );
  }

  // Option list: a real multi-select, so the browser's own keyboard handling
  // and mobile picker apply.
  const selected = Array.isArray(value) ? value : [];
  return (
    <Field
      label={label}
      required={field.required}
      hint={field.readOnly ? 'Read only' : field.multiSelect ? 'Select one or more' : undefined}
    >
      {({ id, describedBy }) => (
        <select
          id={id}
          aria-describedby={describedBy}
          multiple={field.multiSelect}
          size={Math.min(5, Math.max(3, field.options.length))}
          disabled={field.readOnly}
          value={field.multiSelect ? selected : (selected[0] ?? '')}
          onChange={(event) => {
            const chosen = Array.from(event.currentTarget.selectedOptions, (option) => option.value);
            onChange(field.multiSelect ? chosen : (chosen[0] ?? null));
          }}
          className="w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-content focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
        >
          {field.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/**
 * Turns a qualified field name into something readable.
 * "applicant.name" and "form1[0].Name[0]" both become "Name".
 */
function friendlyName(name: string): string {
  const last = name.split('.').pop() ?? name;
  const withoutIndex = last.replace(/\[\d+\]$/, '');
  const spaced = withoutIndex.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1) || name;
}
