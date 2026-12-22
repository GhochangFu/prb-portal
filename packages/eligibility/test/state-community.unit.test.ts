// R1-93 (owner decisions 2026-12-21): a candidate from another state is UR. A community that is
// for 1 category only (for example ST only) is not open to UR, from West Bengal or from another
// state. The efr_test fixture has the EFR meaning: the field efr_community limits its options by
// the drive category (`limitBy`, `allowedFor`): Rabha, Meche, Kachari and Garo are ST only,
// Koch/Rajbansi is SC only, Gorkha and Jalda are open. The rules community_st and community_sc
// apply to each state. This test adds domicile_ur (another state is UR) of the EFR draft.
import { evaluateApplication } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { driveValuesOf, type ProfileFacts } from '../src/mapping.js';
import { efr } from './support/areas.js';
import type { JsonObject } from './support/drives.js';

/** The rule domicile_ur of the EFR Rifleman 2027 draft, on the fixture. */
function withDomicileUr(config: JsonObject): void {
  const rules = ((config.rules as JsonObject).eligibility as { rules: unknown[] }).rules;
  rules.push({
    id: 'domicile_ur',
    kind: 'condition',
    when: { op: 'ne', field: 'domicile_state', value: '36' },
    check: { op: 'in', field: 'category', values: ['G'] },
  });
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

interface Outcome {
  rules: Map<string, string>;
  errors: string[];
}

function outcomes(facts: ProfileFacts, community: string): Outcome {
  const { rules } = efr(withDomicileUr);
  const [values] = driveValuesOf(facts, rules);
  return evaluate({ ...values, efr_community: community });
}

function evaluate(values: Record<string, unknown>): Outcome {
  const { rules } = efr(withDomicileUr);
  const result = evaluateApplication(rules, { ...values, bengali: true });
  return {
    rules: new Map(result.eligibility.rules.map((rule) => [rule.ruleId, rule.outcome])),
    errors: result.fieldErrors.map((error) => `${error.path} ${error.code}`),
  };
}

const NOT_ALLOWED = 'values.efr_community option_not_allowed';

describe('R1-93 the drive community by drive category', () => {
  it('TC-R1-93-17 another state, UR, drive community Rabha: the engine refuses Rabha', () => {
    const result = outcomes(profile('IN-AS', 'UR'), 'rabha');
    expect(result.errors).toContain(NOT_ALLOWED);
    expect(result.rules.get('domicile_ur')).toBe('meets');
  });

  it('TC-R1-93-18 another state, UR, drive community Gorkha (open): no error, no rule fails', () => {
    for (const community of ['gorkha', 'jalda']) {
      const result = outcomes(profile('IN-AS', 'UR'), community);
      expect(result.errors, community).toStrictEqual([]);
      expect([...result.rules.values()], community).not.toContain('does_not_meet');
    }
  });

  it('TC-R1-93-19 West Bengal, UR: the engine refuses each ST-only and SC-only community', () => {
    for (const community of ['rabha', 'meche', 'kachari', 'garo', 'koch_rajbansi']) {
      expect(outcomes(profile('IN-WB', 'UR'), community).errors, community).toContain(NOT_ALLOWED);
    }
  });

  it('TC-R1-93-65 West Bengal, ST, drive community Rabha: no error, community_st meets', () => {
    const result = outcomes(profile('IN-WB', 'ST'), 'rabha');
    expect(result.errors).toStrictEqual([]);
    expect(result.rules.get('community_st')).toBe('meets');
  });

  it('TC-R1-93-66 community_st and community_sc apply to each state, not only West Bengal', () => {
    const base = { birth_date: '2000-06-15', gender: 'M', domicile_state: '10', hill_area: false };
    const st = evaluate({ ...base, category: 'T', efr_community: 'garo' });
    expect(st.rules.get('community_st')).toBe('meets');
    const sc = evaluate({ ...base, category: 'C', efr_community: 'koch_rajbansi' });
    expect(sc.rules.get('community_sc')).toBe('meets');
  });
});
