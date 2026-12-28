// R1-93 (owner decision 2026-12-21, point 3): a candidate whose permanent address is outside West
// Bengal is always UR. checkPersonal refuses another category for such an address, and
// categoryAfterAddress gives the category (and the community) after the save of such an address.
import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  OTHER_STATE_CATEGORY,
  categoryAfterAddress,
  checkPersonal,
  checkStateCategory,
  isOtherState,
} from '../src/rules/index.js';

const PERS1 = {
  fatherName: 'SUBRATA MONDAL',
  motherName: 'MITA MONDAL',
  gender: 'female',
  category: 'OBC',
  maritalStatus: 'unmarried',
  husbandName: null,
  religion: null,
  religionOther: null,
  community: null,
  obcCommunity: 'kurmi',
};

describe('R1-93 the category of an address in another state', () => {
  it('TC-R1-93-10 isOtherState: a state code that is not IN-WB; null is not another state', () => {
    expect(isOtherState('IN-AS')).toBe(true);
    expect(isOtherState('IN-DL')).toBe(true);
    expect(isOtherState('IN-WB')).toBe(false);
    expect(isOtherState(null)).toBe(false);
    expect(OTHER_STATE_CATEGORY).toBe('UR');
  });

  it('TC-R1-93-11 checkPersonal refuses each category except UR for an address in another state', () => {
    for (const category of CATEGORIES) {
      const result = checkPersonal(
        { ...PERS1, category, obcCommunity: category === 'OBC' ? 'kurmi' : null },
        { permanentStateCode: 'IN-AS' },
      );
      if (category === 'UR') {
        expect(result.ok, category).toBe(true);
      } else {
        expect(result, category).toStrictEqual({
          ok: false,
          fields: [{ path: 'category', code: 'other_state_ur_only' }],
        });
      }
    }
  });

  it('TC-R1-93-12 checkPersonal accepts each category for West Bengal, no address or no option', () => {
    for (const category of CATEGORIES) {
      expect(
        checkPersonal(
          { ...PERS1, category, obcCommunity: category === 'OBC' ? 'kurmi' : null },
          { permanentStateCode: 'IN-WB' },
        ).ok,
      ).toBe(true);
      expect(
        checkPersonal(
          { ...PERS1, category, obcCommunity: category === 'OBC' ? 'kurmi' : null },
          { permanentStateCode: null },
        ).ok,
      ).toBe(true);
      expect(
        checkPersonal({ ...PERS1, category, obcCommunity: category === 'OBC' ? 'kurmi' : null }).ok,
      ).toBe(true);
    }
  });

  it('TC-R1-93-13 checkPersonal: a category that is not in the list keeps value_not_allowed', () => {
    expect(
      checkPersonal(
        { ...PERS1, category: 'G', obcCommunity: null },
        { permanentStateCode: 'IN-AS' },
      ),
    ).toEqual({
      ok: false,
      fields: [{ path: 'category', code: 'value_not_allowed' }],
    });
  });

  it('TC-R1-93-14 checkStateCategory gives 1 error only for another state and not UR', () => {
    expect(checkStateCategory('IN-AS', 'SC')).toStrictEqual([
      { path: 'category', code: 'other_state_ur_only' },
    ]);
    expect(checkStateCategory('IN-AS', 'UR')).toStrictEqual([]);
    expect(checkStateCategory('IN-WB', 'SC')).toStrictEqual([]);
    expect(checkStateCategory(null, 'SC')).toStrictEqual([]);
  });

  it('TC-R1-93-15 categoryAfterAddress sets UR for another state and clears Rajbansi only', () => {
    expect(categoryAfterAddress('IN-AS', 'SC', 'rajbansi')).toStrictEqual({
      category: 'UR',
      community: null,
    });
    expect(categoryAfterAddress('IN-AS', 'EWS', null)).toStrictEqual({
      category: 'UR',
      community: null,
    });
    expect(categoryAfterAddress('IN-AS', 'OBC', 'gorkha')).toStrictEqual({
      category: 'UR',
      community: 'gorkha',
    });
    expect(categoryAfterAddress('IN-AS', 'ST', 'garwali')).toStrictEqual({
      category: 'UR',
      community: 'garwali',
    });
  });

  it('TC-R1-93-16 categoryAfterAddress gives null when no change is necessary', () => {
    expect(categoryAfterAddress('IN-AS', 'UR', null)).toBeNull();
    expect(categoryAfterAddress('IN-AS', null, null)).toBeNull();
    expect(categoryAfterAddress('IN-WB', 'SC', 'rajbansi')).toBeNull();
    expect(categoryAfterAddress('IN-WB', 'EWS', null)).toBeNull();
  });
});
