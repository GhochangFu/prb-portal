// The texts of the stored values of the application form (R1-14): the label of an option, yes or
// no, a date and a number in the language of the page.
import {
  PROFILE_DISPLAY_FIELDS,
  communityFieldOf,
  profileDisplayOf,
  type DraftView,
  type FormModel,
} from '@prb/application/form';
import { OBC_CATEGORY, obcCommunityName } from '@prb/profile/rules';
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

/**
 * R1-142: profileValueText for a line of the form: the category OBC has the OBC community of the
 * profile in brackets, for example `OBC (Kurmi)`. The summary strip shows only the category.
 */
export function profileLineText(field: FieldConfig, view: DraftView, lang: Lang): string {
  const text = profileValueText(field, view, lang);
  if (field.id !== PROFILE_DISPLAY_FIELDS.category || text === '') return text;
  const { category, obcCommunity } = view.profile.personal;
  if (category !== OBC_CATEGORY) return text;
  const name = obcCommunityName(obcCommunity);
  return name === null ? text : `${text} (${name})`;
}

/**
 * R1-142 (owner decision of 2026-12-28): the visible fields of a section in 2 groups: the values
 * of the profile and the questions of the drive. When the drive asks the community, the category
 * leaves the profile group: the questions start with the category and, beside it, the community.
 */
export function sectionGroupsOf<T extends { id: string }>(
  fields: readonly T[],
  view: DraftView,
): { profile: T[]; answers: T[] } {
  const isProfile = (field: T) => view.fromProfile.includes(field.id);
  const profile = profileFieldsShown(fields.filter(isProfile), view);
  const answers = fields.filter((field) => !isProfile(field));
  const community = answers.find((field) => field.id === communityFieldOf(view.form.fields));
  const category = profile.find((field) => field.id === PROFILE_DISPLAY_FIELDS.category);
  if (community === undefined || category === undefined) return { profile, answers };
  return {
    profile: profile.filter((field) => field !== category),
    answers: [category, community, ...answers.filter((field) => field !== community)],
  };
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
