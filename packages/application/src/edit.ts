// R1-22 (design §8.6): the edit of a submitted application in the edit window. Pure functions; the
// service reads the row, checks the window, the count, the version and the token, and writes.
import { DOCUMENT_SLOT_PREFIX, type CandidateResult, type EditWindowFacts } from '@prb/drives';
import { PROFILE_FIELDS } from '@prb/eligibility';
import type { RuleConfig } from '@prb/rules';
import { z } from 'zod';
import { checkSection, paramsOf } from './check.js';
import { effectiveValues } from './merge.js';
import { isDraftValue, ownValue } from './own.js';
import type { DraftValues, FieldIssue, ProfileFormValues } from './types.js';

/** The body of the save of an edit (`POST .../application/edit`). */
export interface EditBody {
  /** The version of the application that the page showed: edit count + 1. */
  version: number;
  changes: Record<string, unknown>;
  /** The verification token of the SMS code (owner answer Q5 (b): both tokens are necessary). */
  smsToken: string;
  /** The verification token of the e-mail code. */
  emailToken: string;
}

/** The highest version: 1 + the highest `maxEdits` of a drive file (10). */
const MAX_VERSION = 11;
const MAX_CHANGES = 50;
const MAX_TEXT = 2000;
const MAX_LIST = 50;
const MAX_TOKEN = 200;

const changeValue = z.union([
  z.string().max(MAX_TEXT),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string().max(MAX_TEXT)).max(MAX_LIST),
]);

const planBody = z.strictObject({
  version: z.number().int().min(1).max(MAX_VERSION),
  changes: z
    .record(z.string(), changeValue)
    .refine((changes) => Object.keys(changes).length <= MAX_CHANGES),
});

const editBody = planBody.extend({
  smsToken: z.string().min(1).max(MAX_TOKEN),
  emailToken: z.string().min(1).max(MAX_TOKEN),
});

/** The body of an edit, or null for a body of a wrong shape (`400 bad_request`). */
export function parseEditBody(body: unknown): EditBody | null {
  const parsed = editBody.safeParse(body);
  return parsed.success ? parsed.data : null;
}

/** The version and the changes of a request that saves nothing yet (the link of a document, R1-85). */
export type EditChanges = Pick<EditBody, 'version' | 'changes'>;

/** Exactly { version, changes } with the limits of the save, else null. */
export function parseEditChanges(value: unknown): EditChanges | null {
  const parsed = planBody.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * The profile values of an application after its edits (planner decision P10). `base` is
 * profileFormValues of the profile snapshot. For each editable field that comes from the profile,
 * the stored value of the application applies: it goes into `values`, it leaves `fromProfile` and
 * its entry of `allowedOptions` goes. The inputs do not change.
 */
export function editedProfileValues(
  base: ProfileFormValues,
  stored: DraftValues,
  editable: readonly string[],
): ProfileFormValues {
  const values: DraftValues = { ...base.values };
  const allowedOptions: Record<string, string[]> = { ...base.allowedOptions };
  const moved = editable.filter((id) => base.fromProfile.includes(id));
  for (const id of moved) {
    const value = ownValue(stored, id);
    if (isDraftValue(value)) {
      values[id] = value;
    } else {
      Reflect.deleteProperty(values, id);
    }
    Reflect.deleteProperty(allowedOptions, id);
  }
  return {
    values,
    fromProfile: base.fromProfile.filter((id) => !moved.includes(id)),
    allowedOptions,
  };
}

/** The result of planEdit. */
export type EditPlan =
  | { ok: false; code: 'bad_request' }
  | { ok: false; code: 'field_not_editable'; fields: string[] }
  | { ok: false; code: 'draft_invalid'; issues: FieldIssue[] }
  | { ok: false; code: 'category_change_not_allowed' }
  | { ok: false; code: 'no_change' }
  /** The document IDs that the change makes necessary and that the application does not have. */
  | { ok: false; code: 'document_needed'; documents: string[] }
  | { ok: false; code: 'not_eligible'; rules: string[] }
  | {
      ok: true;
      /** The changed fields only: the values before the edit. */
      oldValues: DraftValues;
      /** The changed fields only: the values after the edit. */
      newValues: DraftValues;
      effective: DraftValues;
      result: CandidateResult;
    };

/**
 * The document IDs that the application needs now, before an edit (R1-85): the files of these
 * documents are part of the submitted application, so an upload never replaces them.
 */
export function requiredDocumentsOfEdit(input: {
  rules: RuleConfig;
  editWindow: EditWindowFacts;
  stored: DraftValues;
  /** editedProfileValues of the profile snapshot. */
  profile: ProfileFormValues;
}): string[] {
  const profile = mergeProfile(input.profile, input.editWindow.fields);
  return [...effectiveValues(input.rules, input.stored, profile).result.requiredDocuments];
}

/** The issue of a value of a field that is hidden after the change. */
const NOT_VISIBLE = 'not_visible';

/**
 * The profile for the merge of an edit: the editable fields are not on top of the stored values
 * (the merge puts each value of `values` on top), so a change of such a field takes effect.
 */
function mergeProfile(profile: ProfileFormValues, editable: readonly string[]): ProfileFormValues {
  const values: DraftValues = { ...profile.values };
  for (const id of editable) {
    if (!profile.fromProfile.includes(id)) Reflect.deleteProperty(values, id);
  }
  return { ...profile, values };
}

/** The changed fields, in the field order of the form. */
function diffOf(
  rules: RuleConfig,
  before: DraftValues,
  after: DraftValues,
): { oldValues: DraftValues; newValues: DraftValues } {
  const oldValues: DraftValues = {};
  const newValues: DraftValues = {};
  for (const field of rules.form.fields) {
    const old = ownValue(before, field.id);
    const next = ownValue(after, field.id);
    if (old === next) continue;
    // A field ID of a parsed configuration matches ^[a-z][a-z0-9_]*$: never __proto__.
    if (isDraftValue(old)) oldValues[field.id] = old;
    if (isDraftValue(next)) newValues[field.id] = next;
  }
  return { oldValues, newValues };
}

/** The field ID of a `values.<fieldId>` path, else ''. */
function fieldOfPath(path: string): string {
  return path.startsWith('values.') ? path.slice('values.'.length) : '';
}

/** The issues of the changed values: the field check of R1-14 (checkSection), section by section. */
function checkChanges(
  rules: RuleConfig,
  stored: DraftValues,
  profile: ProfileFormValues,
  changes: Record<string, unknown>,
  day: string | undefined,
): { issues: FieldIssue[]; stored: Record<string, unknown> } {
  const keys = Object.keys(changes);
  const fromProfile = new Set(profile.fromProfile);
  let current: Record<string, unknown> = { ...stored };
  const issues: FieldIssue[] = [];
  for (const section of rules.form.sections) {
    const fields = rules.form.fields.filter((field) => field.section === section.id);
    if (!fields.some((field) => keys.includes(field.id))) continue;
    // The full answers of the section: the stored values with the changes on top (null removes).
    const answers = new Map<string, unknown>();
    for (const field of fields) {
      if (fromProfile.has(field.id)) continue;
      const value = keys.includes(field.id)
        ? ownValue(changes, field.id)
        : ownValue(current, field.id);
      if (value !== undefined && value !== null) answers.set(field.id, value);
    }
    const check = checkSection(
      rules,
      section.id,
      Object.fromEntries(answers),
      current,
      profile,
      day,
    );
    issues.push(...check.issues);
    current = check.stored;
  }
  return { issues, stored: current };
}

/**
 * True when the category pair of the change is permitted by `categoryChanges` (P5). Deny by default
 * (legacy MST_CategoryAllowedEdit): with no pair, no change of the category is permitted.
 */
function categoryPermitted(window: EditWindowFacts, from: unknown, to: unknown): boolean {
  if (from === to) return true;
  const pair = window.categoryChanges.find((change) => change.from === from);
  return pair !== undefined && typeof to === 'string' && pair.to.includes(to);
}

/**
 * The documents that the change makes necessary (owner review Q12): the document IDs that the
 * rules require after the change, not before it, and that have no uploaded slot, in the order of
 * `rules.documents`. The candidate uploads them in the edit window, before the save (R1-85).
 */
function documentsNeeded(
  rules: RuleConfig,
  before: CandidateResult,
  after: CandidateResult,
  uploadedSlots: readonly string[],
): string[] {
  const required = new Set(after.requiredDocuments);
  const earlier = new Set(before.requiredDocuments);
  const uploaded = new Set(uploadedSlots);
  return rules.documents
    .map((document) => document.id)
    .filter(
      (id) => required.has(id) && !earlier.has(id) && !uploaded.has(DOCUMENT_SLOT_PREFIX + id),
    );
}

/**
 * The plan of an edit (planner decisions P9 and P14), in this order: a key that is not a form
 * field (`bad_request`); keys that are not in `editWindow.fields` (`field_not_editable`, in the
 * order of the body); the field check of R1-14 and a changed field that is hidden after the change
 * (`draft_invalid`); the category pair (`category_change_not_allowed`); no changed value
 * (`no_change`); a document that the change makes necessary and that has no uploaded slot
 * (`document_needed`, owner review Q12); all rules of the version again on the full value set
 * (`not_eligible` with the failed and the unknown rule IDs). The values are normalized as the R1-14 save does (NFC);
 * `null` removes a value. Never throws. The inputs do not change.
 */
export function planEdit(input: {
  rules: RuleConfig;
  editWindow: EditWindowFacts;
  stored: DraftValues;
  /** editedProfileValues of the profile snapshot. */
  profile: ProfileFormValues;
  changes: Record<string, unknown>;
  /** The upload slots of the application with a checked file (`photo`, `document.<id>`). None:
   *  the application has no document. */
  uploadedSlots?: readonly string[];
  /** R1-153: `latestDayOf` at the time of the edit. */
  day?: string;
}): EditPlan {
  const { rules, editWindow, changes, day } = input;
  const keys = Object.keys(changes);
  const fieldIds = new Set(rules.form.fields.map((field) => field.id));
  if (keys.some((key) => !fieldIds.has(key))) return { ok: false, code: 'bad_request' };
  const notEditable = keys.filter((key) => !editWindow.fields.includes(key));
  if (notEditable.length > 0) {
    return { ok: false, code: 'field_not_editable', fields: notEditable };
  }
  const profile = mergeProfile(input.profile, editWindow.fields);
  const earlier = effectiveValues(rules, input.stored, profile, day);
  const before = earlier.effective;
  const checked = checkChanges(rules, input.stored, profile, changes, day);
  const after = effectiveValues(rules, checked.stored, profile, day);
  const visible = new Set(after.result.visibleFields);
  const hidden = keys
    .filter((key) => ownValue(changes, key) !== null && !visible.has(key))
    .filter((key) => !checked.issues.some((issue) => issue.fieldId === key))
    .map((key) => ({ path: `values.${key}`, fieldId: key, code: NOT_VISIBLE, params: {} }));
  // All field errors of the full value set, also those of the sections that the body does not
  // change (a showIf or a cross-field rule can reach another section): as the submit does.
  const known = new Set([...checked.issues, ...hidden].map((issue) => issue.path));
  const others = after.result.fieldErrors
    .filter((error) => !known.has(error.path))
    .map((error) => ({
      path: error.path,
      fieldId: fieldOfPath(error.path),
      code: error.code,
      params: paramsOf(error),
    }));
  if (checked.issues.length > 0 || hidden.length > 0 || others.length > 0) {
    return { ok: false, code: 'draft_invalid', issues: [...checked.issues, ...hidden, ...others] };
  }
  const category = PROFILE_FIELDS.category;
  if (
    keys.includes(category) &&
    !categoryPermitted(editWindow, ownValue(before, category), ownValue(after.effective, category))
  ) {
    return { ok: false, code: 'category_change_not_allowed' };
  }
  const { oldValues, newValues } = diffOf(rules, before, after.effective);
  if (Object.keys(oldValues).length === 0 && Object.keys(newValues).length === 0) {
    return { ok: false, code: 'no_change' };
  }
  const documents = documentsNeeded(rules, earlier.result, after.result, input.uploadedSlots ?? []);
  if (documents.length > 0) return { ok: false, code: 'document_needed', documents };
  if (after.result.overall !== 'eligible') {
    return {
      ok: false,
      code: 'not_eligible',
      rules: [...after.result.failedRules, ...after.result.unknownRules],
    };
  }
  return { ok: true, oldValues, newValues, effective: after.effective, result: after.result };
}
