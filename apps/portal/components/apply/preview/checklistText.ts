// The texts of the boxes of the preview checklist (R1-16 brief 3): "My <field label> is <value>",
// the name of the profile, the post, and the 2 checks of the uploads. The values are the stored
// answers of the draft as text (displayValue); React writes each text as text.
import {
  checklistProfileOf,
  profileKeyOf,
  type ChecklistItem,
  type DraftView,
} from '@prb/application/form';
import { t, type Lang, type MessageKey } from '@prb/ui';
import { createElement, type ReactNode } from 'react';
import { displayValue } from '../display';

/** In English, the label with a lower-case first letter when its second letter is lower case. */
export function labelInSentence(label: string, lang: Lang): string {
  if (lang !== 'en' || label.length < 2) return label;
  const second = label.charAt(1);
  if (second === second.toUpperCase()) return label;
  return label.charAt(0).toLowerCase() + label.slice(1);
}

/** The text of the value of a field of the item, or profile.notGiven. */
function valueOf(
  lang: Lang,
  view: DraftView,
  fieldId: string | null,
): {
  label: string;
  value: string;
} {
  const field = view.form.fields.find((item) => item.id === fieldId);
  if (field === undefined || fieldId === null) {
    return { label: '', value: t(lang, 'profile.notGiven') };
  }
  const text = displayValue(field, view.values[fieldId], lang);
  return { label: field.label[lang], value: text === '' ? t(lang, 'profile.notGiven') : text };
}

/** The text of the value of a profile box: the master name of the language, the code, or the text. */
function profileValueOf(lang: Lang, view: DraftView, item: ChecklistItem): string {
  const key = profileKeyOf(item.id);
  const notGiven = t(lang, 'profile.notGiven');
  if (key === null) return notGiven;
  const values = checklistProfileOf(view.profile);
  const address = view.profile.address?.permanent ?? null;
  const master = (
    name: { nameEn: string; nameBn: string } | null | undefined,
    text: string | null,
  ) => (name === null || name === undefined ? text : lang === 'bn' ? name.nameBn : name.nameEn);
  let text: string | null;
  switch (key) {
    case 'district':
      text = master(address?.district, address?.districtName ?? null);
      break;
    case 'policeStation':
      text = master(address?.policeStation, address?.policeStationName ?? null);
      break;
    case 'community': {
      const name: string | undefined =
        values.community === null
          ? undefined
          : t(lang, `profile.community.${values.community}` as MessageKey);
      text = name ?? values.community;
      break;
    }
    default:
      text = values[key];
  }
  return text === null || text === '' ? notGiven : text;
}

/** The text of a box: preview.check.name, .field, .profile.*, .exempted, .sportsPerson, .post,
 *  .photo or .signature. */
export function checklistTextOf(lang: Lang, view: DraftView, item: ChecklistItem): string {
  switch (item.kind) {
    case 'name':
      return t(lang, 'preview.check.name', { value: view.applicant.name });
    case 'field': {
      const { label, value } = valueOf(lang, view, item.fieldId);
      return t(lang, 'preview.check.field', { label: labelInSentence(label, lang), value });
    }
    case 'profile': {
      const key = profileKeyOf(item.id);
      if (key === null) return '';
      return t(lang, `preview.check.profile.${key}` as MessageKey, {
        value: profileValueOf(lang, view, item),
      });
    }
    case 'exempted':
      return t(lang, 'preview.check.exempted', { value: valueOf(lang, view, item.fieldId).value });
    case 'sportsPerson':
      return t(lang, 'preview.check.sportsPerson', {
        value: valueOf(lang, view, item.fieldId).value,
      });
    case 'post':
      return t(lang, 'preview.check.post', { value: valueOf(lang, view, item.fieldId).value });
    case 'photo':
      return t(lang, 'preview.check.photo');
    case 'signature':
      return t(lang, 'preview.check.signature');
  }
}

/**
 * The box text as a node: the same text as checklistTextOf, with the name of the community in a
 * span lang="en" on the Bengali page (design 9.4.1: the list names stay English; WCAG 3.1.2).
 */
export function checklistNodeOf(lang: Lang, view: DraftView, item: ChecklistItem): ReactNode {
  const text = checklistTextOf(lang, view, item);
  if (lang !== 'bn' || item.kind !== 'profile' || profileKeyOf(item.id) !== 'community') {
    return text;
  }
  const value = profileValueOf(lang, view, item);
  if (value === t(lang, 'profile.notGiven')) return text;
  const [before = '', after = ''] = t(lang, 'preview.check.profile.community', {
    value: '\u0000',
  }).split('\u0000');
  return [before, createElement('span', { key: 'name', lang: 'en' }, value), after];
}
