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
