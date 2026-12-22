// R1-93 (owner decision 2026-12-21, point 3): a candidate whose permanent address is outside West
// Bengal is always UR. The personal form and the API refuse another category for such an address,
// and the save of such an address sets the category UR.
import type { Category, Community, FieldError } from './codes.js';
import { WEST_BENGAL_STATE_CODE } from './codes.js';

/** The only category of a candidate whose permanent address is outside West Bengal. */
export const OTHER_STATE_CATEGORY: Category = 'UR';

/** True for the code of a state that is not West Bengal. null (no address) is not another state. */
export function isOtherState(stateCode: string | null): boolean {
  return stateCode !== null && stateCode !== WEST_BENGAL_STATE_CODE;
}

/**
 * The error of a category for the state of the permanent address: 1 error other_state_ur_only for
 * another state and a category that is not UR, else no error.
 */
export function checkStateCategory(stateCode: string | null, category: string): FieldError[] {
  if (isOtherState(stateCode) && category !== OTHER_STATE_CATEGORY) {
    return [{ path: 'category', code: 'other_state_ur_only' }];
  }
  return [];
}

/**
 * The category and the community after the save of a permanent address in the state: UR for another
 * state and a stored category that is not UR. The community Rajbansi becomes null (only SC permits
 * it); another community stays. null: no change (West Bengal, UR, or no stored category).
 */
export function categoryAfterAddress(
  stateCode: string,
  category: Category | null,
  community: Community | null,
): { category: Category; community: Community | null } | null {
  if (!isOtherState(stateCode) || category === null || category === OTHER_STATE_CATEGORY) {
    return null;
  }
  // The community Rajbansi needs the category RAJBANSI_CATEGORY (SC), never UR.
  return { category: OTHER_STATE_CATEGORY, community: community === 'rajbansi' ? null : community };
}

/** The stored values that give the locked state (a ProfileRow has them). */
export interface StoredState {
  residenceStateCode: string | null;
  permanent: { stateCode: string } | null;
}

/**
 * R1-93 (owner answer Q7 b): the locked state of permanent residence. The stored state of
 * residence, else the state of the stored permanent address (a row from before the rule), else
 * null (no state yet: the next save sets it).
 */
export function lockedStateOf(row: StoredState | undefined): string | null {
  return row?.residenceStateCode ?? row?.permanent?.stateCode ?? null;
}

/**
 * R1-93 (owner answer Q7 b): the errors of the state of residence of the personal details, in
 * this order. A new state (no locked state) needs the same state in the confirmation (required,
 * confirm_mismatch). A locked state cannot change (state_locked). Then the UR rule of another
 * state, with the locked state, else the new state (other_state_ur_only); category null: no UR
 * rule.
 */
export function checkResidenceState(
  input: {
    permanentStateCode?: string | null | undefined;
    confirmPermanentStateCode?: string | null | undefined;
  },
  lockedStateCode: string | null,
  category: string | null,
): FieldError[] {
  const fields: FieldError[] = [];
  const stateCode = input.permanentStateCode ?? null;
  const confirmation = input.confirmPermanentStateCode ?? null;
  if (stateCode !== null && lockedStateCode !== null && stateCode !== lockedStateCode) {
    fields.push({ path: 'permanentStateCode', code: 'state_locked' });
  } else if (stateCode !== null && lockedStateCode === null) {
    const path = 'confirmPermanentStateCode';
    if (confirmation === null) fields.push({ path, code: 'required' });
    else if (confirmation !== stateCode) fields.push({ path, code: 'confirm_mismatch' });
  }
  if (category !== null) {
    fields.push(...checkStateCategory(lockedStateCode ?? stateCode, category));
  }
  return fields;
}
