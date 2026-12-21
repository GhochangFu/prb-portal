import { evaluateCandidate } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { checkSection } from '../src/check.js';
import { effectiveValues, mergeSection } from '../src/merge.js';
import { profileFormValues } from '../src/profile-values.js';
import type { ProfileFormValues } from '../src/types.js';
import { SVC_N, profileOf, repoDrive } from './support/drives.js';
import { P_NOADDR, P_PLAIN, efr } from './support/efr.js';

const EMPTY: ProfileFormValues = { values: {}, fromProfile: [], allowedOptions: {} };
const FROM_PROFILE = {
  path: 'values.hill_area',
  fieldId: 'hill_area',
  code: 'from_profile',
  params: {},
};

describe('R1-87 an area field never comes from a body', () => {
  const { rules } = efr();

  it('TC-R1-87-50 a body value of the area field is refused, also with no profile value', () => {
    const empty = checkSection(rules, 'personal', { hill_area: true }, {}, EMPTY);
    expect(empty.issues.filter((issue) => issue.fieldId === 'hill_area')).toStrictEqual([
      FROM_PROFILE,
    ]);
    expect(Object.hasOwn(empty.stored, 'hill_area')).toBe(false);
    expect(Object.hasOwn(empty.effective, 'hill_area')).toBe(false);
    // The profile values with no area key (as for TC-R1-87-07): the only issue.
    const noArea = profileFormValues(P_NOADDR, rules);
    expect(Object.hasOwn(noArea.values, 'hill_area')).toBe(false);
    const check = checkSection(rules, 'personal', { bengali: true, hill_area: true }, {}, noArea);
    expect(check.issues).toStrictEqual([FROM_PROFILE]);
    expect(Object.hasOwn(check.stored, 'hill_area')).toBe(false);
    expect(Object.hasOwn(check.effective, 'hill_area')).toBe(false);
  });

  it('R1-87 P6 the merge does not take an area value from the answers', () => {
    const merged = mergeSection(rules, 'personal', { hill_area: true, bengali: false }, {}, EMPTY);
    expect(merged.stored).toStrictEqual({ bengali: false });
  });

  it('R1-87 P6 a stored area value with no profile value is removed', () => {
    const { effective, result } = effectiveValues(
      rules,
      { hill_area: true, bengali: false },
      EMPTY,
    );
    expect(Object.hasOwn(effective, 'hill_area')).toBe(false);
    expect(result.unknownRules).toContain('bengali_required');
  });

  it('R1-87 P6 the profile value wins over a stored value', () => {
    const { effective } = effectiveValues(
      rules,
      { hill_area: true },
      profileFormValues(P_PLAIN, rules),
    );
    expect(effective.hill_area).toBe(false);
  });

  it('R1-87 P6 a drive with no profileAreas has the results of today', () => {
    const cons = repoDrive('wbp_cons_2024').rules;
    const check = checkSection(cons, 'service', SVC_N, {}, profileOf());
    expect(check.issues).toEqual([]);
    expect(check.result.fieldErrors.length).toBeGreaterThan(0);
    expect(check.stored).toStrictEqual(SVC_N);
    expect(check.result).toEqual(evaluateCandidate(cons, 'draft', check.effective));
  });
});
