// R1-22 (design §8.6): the edit window after the submit. Pure functions: the caller gives the time.
import type { DriveFacts, EditWindowState } from './types.js';

/** The last second of a window is open up to its end (closesAt has whole seconds). */
const LAST_SECOND_MS = 1000;

/**
 * The form field IDs that the profile fills for the gender and the category. They are the values of
 * `PROFILE_FIELDS` of `@prb/eligibility` (that package depends on this one; a test of
 * `@prb/application` compares the 2).
 */
export const EDIT_PROFILE_FIELDS = { gender: 'gender', category: 'category' } as const;

/**
 * R1-93: the form field IDs of the category and of the EWS answer that the profile fills (values of
 * `PROFILE_FIELDS` of `@prb/eligibility`; a test of `@prb/application` compares them). A profile
 * category EWS shows as 1 line "Category: EWS" in the application form.
 */
export const PROFILE_DISPLAY_FIELDS = { category: 'category', ewsAnswer: 'ews' } as const;

/** The prefix of the upload slot of a document (`document.<id>`), as in `@prb/application`. */
export const DOCUMENT_SLOT_PREFIX = 'document.';

/**
 * `none` when the version has no edit window or no editable field. Else the rule of `windowOf`:
 * `not_open` before `opensAtInstant`; `open` while now < `closesAtInstant` + 1 s; then `closed`.
 */
export function editWindowStateOf(
  facts: Pick<DriveFacts, 'editWindow'>,
  now: Date,
): EditWindowState {
  const window = facts.editWindow;
  if (window === null || window.fields.length === 0) {
    return 'none';
  }
  const time = now.getTime();
  if (time < Date.parse(window.opensAtInstant)) {
    return 'not_open';
  }
  return time < Date.parse(window.closesAtInstant) + LAST_SECOND_MS ? 'open' : 'closed';
}

/** The edits that are left: never below 0. */
export function editsLeftOf(maxEdits: number, used: number): number {
  return Math.max(0, maxEdits - used);
}
