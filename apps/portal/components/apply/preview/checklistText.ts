// The texts of the boxes of the preview checklist (R1-16 brief 3): "My <field label> is <value>",
// the name of the profile, the post, and the 2 checks of the uploads. The values are the stored
// answers of the draft as text (displayValue); React writes each text as text.
import type { ChecklistItem, DraftView } from '@prb/application/form';
import { t, type Lang } from '@prb/ui';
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

/** The text of a box: preview.check.name, .field, .post, .photo or .signature. */
export function checklistTextOf(lang: Lang, view: DraftView, item: ChecklistItem): string {
  switch (item.kind) {
    case 'name':
      return t(lang, 'preview.check.name', { value: view.applicant.name });
    case 'field': {
      const { label, value } = valueOf(lang, view, item.fieldId);
      return t(lang, 'preview.check.field', { label: labelInSentence(label, lang), value });
    }
    case 'post':
      return t(lang, 'preview.check.post', { value: valueOf(lang, view, item.fieldId).value });
    case 'photo':
      return t(lang, 'preview.check.photo');
    case 'signature':
      return t(lang, 'preview.check.signature');
  }
}
