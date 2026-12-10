// The control of 1 field of the application form (R1-14, Application-form.md): radios for a yes/no
// answer and for a short list, a select for a long list, the 3 boxes of a date, a number box and a
// text box. No answer is selected before the candidate selects it (L4). A value of the profile is
// a read-only box with no name, so it is never sent.
import type { DraftView } from '@prb/application/form';
import { ChoiceGroup, DateOfBirth, SelectField, TextField, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import type { FieldConfig } from './display';
import { ProfileValue } from './ProfileValue';

/** A list of this many options or fewer shows as radios; a longer list is a select. */
const MAX_RADIOS = 6;

const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

function dateParts(value: unknown): { day: string; month: string; year: string } | undefined {
  const match = typeof value === 'string' ? DATE.exec(value) : null;
  if (match === null) return undefined;
  return { day: match[3] ?? '', month: match[2] ?? '', year: match[1] ?? '' };
}

function scalarText(value: unknown): string | undefined {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

export function FieldControl({
  lang,
  field,
  view,
  error,
}: {
  lang: Lang;
  field: FieldConfig;
  view: DraftView;
  error: string | undefined;
}): ReactElement {
  if (view.fromProfile.includes(field.id)) {
    return <ProfileValue lang={lang} field={field} view={view} />;
  }
  const label = field.label[lang];
  const hint = field.help?.[lang];
  const stored = Object.hasOwn(view.values, field.id) ? view.values[field.id] : undefined;
  switch (field.type) {
    case 'yes_no':
      return (
        <ChoiceGroup
          type="radio"
          name={field.id}
          lang={lang}
          legend={label}
          hint={hint}
          error={error}
          required={field.required}
          inline
          options={[
            { value: 'true', label: t(lang, 'apply.yes') },
            { value: 'false', label: t(lang, 'apply.no') },
          ]}
          defaultValues={typeof stored === 'boolean' ? [String(stored)] : undefined}
        />
      );
    case 'pick_list': {
      const allowed = Object.hasOwn(view.allowedOptions, field.id)
        ? view.allowedOptions[field.id]
        : undefined;
      const options = field.options
        .filter((option) => allowed === undefined || allowed.includes(option.code))
        .map((option) => ({ value: option.code, label: option.label[lang] }));
      const value = typeof stored === 'string' ? stored : undefined;
      if (options.length <= MAX_RADIOS) {
        return (
          <ChoiceGroup
            type="radio"
            name={field.id}
            lang={lang}
            legend={label}
            hint={hint}
            error={error}
            required={field.required}
            options={options}
            defaultValues={value === undefined ? undefined : [value]}
          />
        );
      }
      return (
        <SelectField
          id={field.id}
          name={field.id}
          lang={lang}
          label={label}
          hint={hint}
          error={error}
          required={field.required}
          placeholder={t(lang, 'apply.select')}
          options={options}
          defaultValue={value}
        />
      );
    }
    case 'date':
      // The date of birth comes from the profile: no date of the form is a birth date, so the
      // parts have no bday token (WCAG 1.3.5).
      return (
        <DateOfBirth
          id={field.id}
          name={field.id}
          lang={lang}
          legend={label}
          hint={hint}
          autoComplete="off"
          error={error}
          required={field.required}
          defaultValue={dateParts(stored)}
        />
      );
    case 'number':
      return (
        <TextField
          id={field.id}
          name={field.id}
          lang={lang}
          label={label}
          hint={hint}
          error={error}
          required={field.required}
          // A number with decimals needs the '.' key: the numeric keypad of a phone has none.
          inputMode={field.decimals > 0 ? 'decimal' : 'numeric'}
          width="sm"
          defaultValue={scalarText(stored)}
        />
      );
    case 'text':
      return (
        <TextField
          id={field.id}
          name={field.id}
          lang={lang}
          label={label}
          hint={hint}
          error={error}
          required={field.required}
          maxLength={field.maxLength}
          defaultValue={scalarText(stored)}
        />
      );
  }
}
