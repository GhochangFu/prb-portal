// The texts of the stored values of the application form (R1-14): the label of an option, yes or
// no, a date and a number in the language of the page.
import {
  PROFILE_DISPLAY_FIELDS,
  profileDisplayOf,
  type DraftView,
  type FormModel,
} from '@prb/application/form';
import { formatDate, formatDateTime, t, toBengaliDigits, type Lang } from '@prb/ui';

/** A field of the form of the configuration. */
export type FieldConfig = FormModel['fields'][number];

/**
 * The text of a value of a field: the option label, apply.yes or apply.no, formatDate, or the
 * number in the digits of the language (with no group separator: many numbers are years). No
 * value, or a value that is not a JSON scalar, gives ''. A value of another type shows as it is.
 */
export function displayValue(field: FieldConfig, value: unknown, lang: Lang): string {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    return '';
  }
  switch (field.type) {
    case 'pick_list': {
      const option = field.options.find((item) => item.code === value);
      return option === undefined ? String(value) : option.label[lang];
    }
    case 'yes_no':
      if (typeof value === 'boolean') return t(lang, value ? 'apply.yes' : 'apply.no');
      return String(value);
    case 'date':
      try {
        return typeof value === 'string' ? formatDate(value, lang) : String(value);
      } catch {
        return String(value);
      }
    case 'number':
      return lang === 'bn' ? toBengaliDigits(String(value)) : String(value);
    case 'text':
      return String(value);
  }
}

/**
 * R1-93: the text of a value of the form for the field: for a profile category EWS the category
 * shows apply.categoryEws (the stored value stays G or E); else displayValue.
 */
export function profileValueText(field: FieldConfig, view: DraftView, lang: Lang): string {
  if (field.id === PROFILE_DISPLAY_FIELDS.category && view.fromProfile.includes(field.id)) {
    if (profileDisplayOf(view).categoryEws) return t(lang, 'apply.categoryEws');
  }
  return displayValue(field, view.values[field.id], lang);
}

/** R1-93: the fields without the profile fields that do not show (the EWS line of profile EWS). */
export function profileFieldsShown<T extends { id: string }>(
  fields: readonly T[],
  view: DraftView,
): T[] {
  const hidden = profileDisplayOf(view).hidden;
  return fields.filter((field) => !hidden.includes(field.id));
}

/** The time part of formatDateTime(iso, lang) (the text after the last ", "). */
export function savedTimeOf(iso: string, lang: Lang): string {
  const text = formatDateTime(iso, lang);
  return text.slice(text.lastIndexOf(', ') + 2);
}
