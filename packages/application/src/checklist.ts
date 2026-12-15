// The boxes of the preview checklist (R1-16, TC-R1-16-05). The portal shows them and the server
// checks the ticked boxes of the submit with the same function (TC-R1-16-26).
import { PREVIEW_PSEUDO_IDS, PREVIEW_UPLOAD_IDS } from '@prb/drives';
import { PROFILE_FIELDS, STANDARD_FIELDS } from '@prb/eligibility';
import type { RuleConfig } from '@prb/rules';
import type { ChecklistItem } from './view-types.js';

const [NAME, POST] = PREVIEW_PSEUDO_IDS;
const [PHOTO, SIGNATURE] = PREVIEW_UPLOAD_IDS;

/** The default list: the name, the key fields of the profile and the post. */
function defaultList(rules: RuleConfig): string[] {
  const birthDate = rules.age === undefined ? [] : [rules.age.birthDateField];
  return [
    NAME,
    ...birthDate,
    PROFILE_FIELDS.gender,
    PROFILE_FIELDS.category,
    PROFILE_FIELDS.domicile,
    POST,
  ];
}

/**
 * The boxes of the preview checklist. The list of the drive, or the default list: name, the birth
 * date field of the age rule, PROFILE_FIELDS.gender, .category, .domicile, post. A field entry
 * gives a box only when the form has the field and the field is visible. `post` gives a box only
 * when STANDARD_FIELDS.post is a visible field. Then photo and signature, always.
 */
export function checklistOf(input: {
  previewChecklist: readonly string[] | null;
  rules: RuleConfig;
  visibleFields: readonly string[];
}): ChecklistItem[] {
  const { previewChecklist, rules } = input;
  const visible = new Set(input.visibleFields);
  const fields = new Set(rules.form.fields.map((field) => field.id));
  const shown = (id: string) => fields.has(id) && visible.has(id);
  const items: ChecklistItem[] = [];
  for (const id of previewChecklist ?? defaultList(rules)) {
    if (id === NAME) {
      items.push({ id, kind: 'name', fieldId: null });
    } else if (id === POST) {
      if (shown(STANDARD_FIELDS.post)) {
        items.push({ id, kind: 'post', fieldId: STANDARD_FIELDS.post });
      }
    } else if (shown(id)) {
      items.push({ id, kind: 'field', fieldId: id });
    }
  }
  items.push({ id: PHOTO, kind: 'photo', fieldId: null });
  items.push({ id: SIGNATURE, kind: 'signature', fieldId: null });
  return items;
}
