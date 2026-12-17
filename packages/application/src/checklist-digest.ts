// The digest of the checklist values that the preview showed (R1-16, owner decision OQ6 of
// 2026-12-15). The portal sends it with the submit; the server makes it again from the profile and
// the draft at the submit, and a difference gives 409 profile_changed with no write. The same
// function on both sides. In the entry `./form`. The digest is not logged.
import { checklistProfileOf, profileKeyOf } from './checklist-profile.js';
import { sha256Hex } from './sha256.js';
import type { DraftValue } from './types.js';
import type { ChecklistItem, DraftProfile } from './view-types.js';

/** 64 lower-case hex digits. */
export const CHECKLIST_DIGEST_PATTERN = /^[0-9a-f]{64}$/;

/** The parts of a view that the boxes of the checklist show. A DraftView is one. */
export interface ChecklistValues {
  checklist: readonly ChecklistItem[];
  values: Readonly<Record<string, DraftValue>>;
  applicant: { readonly name: string };
  /** The profile snapshot of the view: the values of the profile boxes (R1-61 P11). */
  profile: DraftProfile;
}

/**
 * The value that a box shows: the name of the applicant, the profile value of a profile box, the
 * value of its field, or null.
 */
function valueOf(item: ChecklistItem, input: ChecklistValues): DraftValue | null {
  if (item.kind === 'name') return input.applicant.name;
  if (item.kind === 'profile') {
    const key = profileKeyOf(item.id);
    return key === null ? null : checklistProfileOf(input.profile)[key];
  }
  const { fieldId } = item;
  if (fieldId === null || !Object.hasOwn(input.values, fieldId)) return null;
  return input.values[fieldId] ?? null;
}

/**
 * The canonical form: the JSON of the list of [box ID, value] in the order of the checklist. The
 * value is the stored value (not the text of a language): the name of the applicant for `name`,
 * the value of the field for a field, `post`, the exempted category and the MSP claim (null when
 * it has none),
 * the value of checklistProfileOf for a profile box (R1-61 P11), null for the photo and the
 * signature (a new file changes the version of the draft).
 */
export function checklistCanonicalOf(input: ChecklistValues): string {
  return JSON.stringify(input.checklist.map((item) => [item.id, valueOf(item, input)]));
}

/** The SHA-256 hex of the canonical form. */
export function checklistDigestOf(input: ChecklistValues): string {
  return sha256Hex(checklistCanonicalOf(input));
}
