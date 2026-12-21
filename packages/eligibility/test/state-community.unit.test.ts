// R1-93 (owner addition 2026-12-21 to point 3): a candidate from another state is UR, but can still
// pick each community of the drive that the drive allows for UR. The drive file sets this with its
// rules: the community rules of the EFR Rifleman drive (community_st, community_sc) apply only to
// West Bengal (domicile 36), and domicile_ur makes another state UR. The profile community (with
// its Rajbansi -> SC rule) is not the drive community: the drive asks its own pick-list.
import { evaluateApplication } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { driveValuesOf, type ProfileFacts } from '../src/mapping.js';
import { efr, fieldsOf } from './support/areas.js';
import type { JsonObject } from './support/drives.js';

const COMMUNITIES = ['gorkha', 'rabha', 'meche', 'kachari', 'koch_rajbansi', 'jalda', 'garo'];

/** The EFR community field and the 3 rules of the EFR Rifleman 2027 draft, on the fixture. */
function withCommunities(config: JsonObject): void {
  fieldsOf(config).push({
    id: 'efr_community',
    section: 'personal',
    type: 'pick_list',
    required: false,
    label: { en: 'Community', bn: 'সম্প্রদায়' },
    options: COMMUNITIES.map((code) => ({ code, label: { en: code, bn: code } })),
  });
  const wb = { op: 'eq', field: 'domicile_state', value: '36' };
  const rules = ((config.rules as JsonObject).eligibility as { rules: unknown[] }).rules;
  rules.push(
    {
      id: 'domicile_ur',
      kind: 'condition',
      when: { op: 'ne', field: 'domicile_state', value: '36' },
      check: { op: 'in', field: 'category', values: ['G'] },
    },
    {
      id: 'community_st',
      kind: 'condition',
      when: {
        op: 'all',
        of: [
          wb,
          { op: 'in', field: 'efr_community', values: ['rabha', 'meche', 'kachari', 'garo'] },
        ],
      },
      check: { op: 'in', field: 'category', values: ['T'] },
    },
    {
      id: 'community_sc',
      kind: 'condition',
      when: { op: 'all', of: [wb, { op: 'eq', field: 'efr_community', value: 'koch_rajbansi' }] },
      check: { op: 'in', field: 'category', values: ['C'] },
    },
  );
}

function profile(permanentStateCode: string, category: string): ProfileFacts {
  return {
    dateOfBirth: '2000-06-15',
    gender: 'male',
    category,
    permanentStateCode,
    permanentDistrictCode: permanentStateCode === 'IN-WB' ? 'TD1' : null,
    permanentSubdivisionCode: permanentStateCode === 'IN-WB' ? 'TS11' : null,
  };
}

function outcomes(facts: ProfileFacts, community: string): Map<string, string> {
  const { rules } = efr(withCommunities);
  const [values] = driveValuesOf(facts, rules);
  const result = evaluateApplication(rules, {
    ...values,
    efr_community: community,
    bengali: true,
  });
  return new Map(result.eligibility.rules.map((rule) => [rule.ruleId, rule.outcome]));
}

describe('R1-93 the drive community of a candidate from another state', () => {
  it('TC-R1-93-17 another state, UR, drive community Rabha: no category or community rule fails', () => {
    const result = outcomes(profile('IN-AS', 'UR'), 'rabha');
    expect(result.get('domicile_ur')).toBe('meets');
    for (const id of ['community_st', 'community_sc']) {
      expect(result.get(id), id).not.toBe('does_not_meet');
    }
  });

  it('TC-R1-93-18 another state, UR: each of the 7 drive communities passes the community rules', () => {
    for (const community of COMMUNITIES) {
      const result = outcomes(profile('IN-AS', 'UR'), community);
      expect([...result.values()], community).not.toContain('does_not_meet');
    }
  });

  it('TC-R1-93-19 West Bengal, UR, drive community Rabha: community_st fails (ST only)', () => {
    const result = outcomes(profile('IN-WB', 'UR'), 'rabha');
    expect(result.get('community_st')).toBe('does_not_meet');
  });
});
