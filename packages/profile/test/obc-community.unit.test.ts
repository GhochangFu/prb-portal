// R1-142 (owner decision of 2026-12-28): a candidate of the category OBC selects 1 of the 66 OBC
// communities in the profile. The test data is invented.
import { describe, expect, it } from 'vitest';
import { pendingSectionsOf } from '../src/profile/pending.js';
import {
  OBC_COMMUNITIES,
  checkPersonal,
  obcCommunityName,
  parsePersonalForm,
  type PersonalInput,
} from '../src/rules/index.js';

const INPUT: PersonalInput = {
  fatherName: 'SUBRATA MONDAL',
  motherName: 'MITA MONDAL',
  gender: 'female',
  category: 'OBC',
  maritalStatus: 'unmarried',
  husbandName: null,
  religion: null,
  religionOther: null,
  community: null,
};

function errorsOf(changes: Partial<PersonalInput>): unknown {
  const result = checkPersonal({ ...INPUT, ...changes });
  return result.ok ? [] : result.fields;
}

describe('R1-142 the OBC community of the profile', () => {
  it('TC-R1-142-01 the list has 66 communities with different codes and names', () => {
    expect(OBC_COMMUNITIES).toHaveLength(66);
    expect(new Set(OBC_COMMUNITIES.map((item) => item.code)).size).toBe(66);
    expect(new Set(OBC_COMMUNITIES.map((item) => item.name)).size).toBe(66);
    for (const { code, name } of OBC_COMMUNITIES) {
      expect(code).toMatch(/^[a-z_]{2,40}$/);
      expect(name.trim()).toBe(name);
    }
    expect(obcCommunityName('kurmi')).toBe('Kurmi');
    expect(obcCommunityName('unknown')).toBeNull();
    expect(obcCommunityName(null)).toBeNull();
  });

  it('TC-R1-142-02 the category OBC needs a community of the list', () => {
    expect(errorsOf({})).toEqual([{ path: 'obcCommunity', code: 'required' }]);
    expect(errorsOf({ obcCommunity: null })).toEqual([{ path: 'obcCommunity', code: 'required' }]);
    expect(errorsOf({ obcCommunity: 'gorkha' })).toEqual([
      { path: 'obcCommunity', code: 'value_not_allowed' },
    ]);
    const saved = checkPersonal({ ...INPUT, obcCommunity: 'kurmi' });
    expect(saved.ok && saved.value.obcCommunity).toBe('kurmi');
  });

  it('TC-R1-142-03 another category has no OBC community', () => {
    for (const category of ['UR', 'SC', 'ST', 'EWS']) {
      expect(errorsOf({ category, obcCommunity: 'kurmi' }), category).toEqual([
        { path: 'obcCommunity', code: 'not_allowed' },
      ]);
      const saved = checkPersonal({ ...INPUT, category });
      expect(saved.ok && saved.value.obcCommunity, category).toBeNull();
    }
  });

  it('TC-R1-142-04 the body of the form can have the key; a body from before R1-142 parses', () => {
    expect(parsePersonalForm({ version: 1, ...INPUT }).ok).toBe(true);
    expect(parsePersonalForm({ version: 1, ...INPUT, obcCommunity: 'kurmi' }).ok).toBe(true);
    expect(parsePersonalForm({ version: 1, ...INPUT, obcCommunity: 7 }).ok).toBe(false);
  });

  it('TC-R1-142-05 an OBC profile with no community is pending for the final submit', () => {
    const base = { completeSections: ['personal'], maritalStatus: 'unmarried', education: [] };
    expect(pendingSectionsOf({ ...base, category: 'OBC', obcCommunity: null })).toEqual([
      'personal',
    ]);
    expect(pendingSectionsOf({ ...base, category: 'OBC', obcCommunity: 'kurmi' })).toEqual([]);
    expect(pendingSectionsOf({ ...base, category: 'SC', obcCommunity: null })).toEqual([]);
  });
});
