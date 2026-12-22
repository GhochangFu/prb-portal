// R1-93 (owner decision 2026-12-21, community by category): the server refuses a saved value of a
// pick-list that the drive category does not allow (`option_not_allowed`). In efr_test, Rabha is
// ST only and Gorkha is open to each category. A candidate from another state is UR, so the
// server refuses Rabha for UR from West Bengal and from another state.
import { describe, expect, it } from 'vitest';
import { checkSection } from '../src/check.js';
import { effectiveValues } from '../src/merge.js';
import { profileFormValues } from '../src/profile-values.js';
import { sectionStates } from '../src/view.js';
import { efr, P_PLAIN } from './support/efr.js';

const NOT_ALLOWED = {
  path: 'values.efr_community',
  fieldId: 'efr_community',
  code: 'option_not_allowed',
  params: {},
};

function save(permanentStateCode: string, category: string, community: string) {
  const { rules } = efr();
  const facts =
    permanentStateCode === 'IN-WB'
      ? { ...P_PLAIN, category }
      : {
          ...P_PLAIN,
          category,
          permanentStateCode,
          permanentDistrictCode: null,
          permanentSubdivisionCode: null,
        };
  const profile = profileFormValues(facts, rules);
  return checkSection(rules, 'personal', { bengali: true, efr_community: community }, {}, profile);
}

describe('R1-93 the server refuses a community that the category does not allow', () => {
  it('TC-R1-93-67 a UR candidate cannot save Rabha (West Bengal and another state)', () => {
    for (const state of ['IN-WB', 'IN-AS']) {
      const check = save(state, 'UR', 'rabha');
      expect(check.issues, state).toContainEqual(NOT_ALLOWED);
    }
  });

  it('TC-R1-93-68 a UR candidate can save Gorkha; an ST candidate can save Rabha', () => {
    const gorkha = save('IN-AS', 'UR', 'gorkha');
    expect(gorkha.issues).toStrictEqual([]);
    expect(gorkha.stored.efr_community).toBe('gorkha');
    const rabha = save('IN-WB', 'ST', 'rabha');
    expect(rabha.issues).toStrictEqual([]);
    expect(rabha.stored.efr_community).toBe('rabha');
  });

  it('TC-R1-93-69 a stored value that the new category does not allow: the section is incomplete', () => {
    // The candidate saved Rabha as ST, then the profile category changed to UR (for example a new
    // permanent address in another state). The stored value stays; the engine refuses it.
    const { rules } = efr();
    const stored = { bengali: true, efr_community: 'rabha' };
    const asSt = profileFormValues({ ...P_PLAIN, category: 'ST' }, rules);
    const asUr = profileFormValues({ ...P_PLAIN, category: 'UR' }, rules);
    const before = effectiveValues(rules, { ...stored, ...asSt.values }, asSt);
    expect(
      sectionStates(rules, ['personal'], { ...stored, ...asSt.values }, asSt, before.result),
    ).toStrictEqual([{ id: 'personal', state: 'complete' }]);
    const after = effectiveValues(rules, { ...stored, ...asUr.values }, asUr);
    expect(after.result.fieldErrors.map((error) => error.code)).toContain('option_not_allowed');
    expect(after.effective.efr_community).toBe('rabha');
    expect(
      sectionStates(rules, ['personal'], { ...stored, ...asUr.values }, asUr, after.result),
    ).toStrictEqual([{ id: 'personal', state: 'incomplete' }]);
  });
});
