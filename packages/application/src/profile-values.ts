import { NO_CLAIM_VALUES, driveValuesOf } from '@prb/eligibility';
import type { ProfileFacts } from '@prb/eligibility';
import type { RuleConfig } from '@prb/rules';
import type { DraftValue, DraftValues, ProfileFormValues } from './types.js';

/**
 * driveValuesOf without the keys of NO_CLAIM_VALUES (claims and choices are never prefilled, L4).
 * A key with the same value in each set goes to `values` and `fromProfile` (in the key order of
 * driveValuesOf). A key whose values differ goes to `allowedOptions` with its text values, in the
 * order of the sets. Never throws.
 */
export function profileFormValues(profile: ProfileFacts, rules: RuleConfig): ProfileFormValues {
  const sets = driveValuesOf(profile, rules);
  const keys: string[] = [];
  for (const set of sets) {
    for (const key of Object.keys(set)) {
      if (!Object.hasOwn(NO_CLAIM_VALUES, key) && !keys.includes(key)) {
        keys.push(key);
      }
    }
  }
  const values: DraftValues = {};
  const fromProfile: string[] = [];
  const allowedOptions: Record<string, string[]> = {};
  for (const key of keys) {
    // Each key is a field ID of a parsed configuration: never __proto__.
    const list: (DraftValue | undefined)[] = sets.map((set) =>
      Object.hasOwn(set, key) ? set[key] : undefined,
    );
    const first = list[0];
    if (first !== undefined && list.every((value) => value === first)) {
      values[key] = first;
      fromProfile.push(key);
      continue;
    }
    const texts: string[] = [];
    for (const value of list) {
      if (typeof value === 'string' && !texts.includes(value)) {
        texts.push(value);
      }
    }
    if (texts.length > 0) {
      allowedOptions[key] = texts;
    }
  }
  return { values, fromProfile, allowedOptions };
}
