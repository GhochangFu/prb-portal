// The control of 1 field of the application form (R1-14, Application-form.md): radios for a yes/no
// answer and for a short list, a select for a long list, the 3 boxes of a date, a number box and a
// text box. No answer is selected before the candidate selects it (L4). A value of the profile is
// a read-only field with no name, so it is never sent.
import { communityFieldOf, type DraftView } from '@prb/application/form';
import { ChoiceGroup, DateOfBirth, SelectField, TextField, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { isProfileField, type FieldConfig } from './display';
import { joinHints, limitHintOf } from './hints';
import { ProfileValue } from './ProfileValue';
import { controlOf, inlineChoices, shownOptions } from './span';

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
  extraHint,
}: {
  lang: Lang;
  field: FieldConfig;
  view: DraftView;
  error: string | undefined;
  /** R1-153: a hint of the portal, after the help text of the drive file. */
  extraHint?: string | undefined;
}): ReactElement {
  if (isProfileField(view, field.id)) {
    return <ProfileValue lang={lang} field={field} view={view} error={error} />;
  }
  const label = field.label[lang];
  const hint = joinHints(
    field.help?.[lang],
    extraHint,
    field.type === 'number' ? undefined : limitHintOf(lang, field),
  );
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
      // R1-142: the community of the drive is beside the category, so the 2 boxes are level.
      const hintBelow = field.id === communityFieldOf(view.form.fields);
      const shown = new Set(shownOptions(field, view).map((option) => option.code));
      const options = field.options
        .filter((option) => shown.has(option.code))
        .map((option) => ({ value: option.code, label: option.label[lang] }));
      const value = typeof stored === 'string' ? stored : undefined;
      if (controlOf(field, view) === 'radios') {
        return (
          <ChoiceGroup
            type="radio"
            name={field.id}
            lang={lang}
            legend={label}
            hint={hint}
            hintBelow={hintBelow}
            error={error}
            required={field.required}
            inline={inlineChoices(field, view)}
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
          hintBelow={hintBelow}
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
          icon
          error={error}
          required={field.required}
          defaultValue={dateParts(stored)}
        />
      );
    case 'number':
      return (
        <>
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
            describedBy={`${field.id}-limit`}
          />
          {/* Below the box (R1-157): the boxes of a row of the grid stay level. */}
          <p className="rb-hint rb-hint-limit" id={`${field.id}-limit`}>
            {limitHintOf(lang, field)}
          </p>
        </>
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
