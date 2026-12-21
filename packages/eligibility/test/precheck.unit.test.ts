import type { RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { driveValuesOf } from '../src/mapping.js';
import type { ProfileFacts } from '../src/mapping.js';
import { MAX_RUNS, precheckDrive } from '../src/precheck.js';
import type { PrecheckRule } from '../src/precheck.js';
import {
  editedDrive,
  fieldOf,
  renamed,
  repoDrive,
  rulesOf,
  withoutOption,
} from './support/drives.js';
import type { JsonObject } from './support/drives.js';

const OBC_M: ProfileFacts = {
  dateOfBirth: '1994-06-01',
  gender: 'male',
  category: 'OBC',
  permanentStateCode: 'IN-WB',
  permanentDistrictCode: null,
  permanentSubdivisionCode: null,
};

interface BandJson {
  id: string;
  when?: unknown;
  minYears: number;
  maxYears: number;
}

function bandsOf(config: JsonObject): BandJson[] {
  return (rulesOf(config).age as { bands: BandJson[] }).bands;
}

// A past drive (only A and B, no single OBC option O) with a different band for A and for B.
const T_OBC_SPLIT = editedDrive('kp_si_2023', (config) => {
  renamed(config, 't_obc_split');
  withoutOption(config, 'category', 'O');
  const bands = bandsOf(config);
  const index = bands.findIndex((band) => band.id === 'abo');
  bands[index] = {
    ...bands[index],
    id: 'abo',
    when: { op: 'eq', field: 'category', value: 'A' },
    minYears: 20,
    maxYears: 30,
  };
  bands.splice(index + 1, 0, {
    id: 'b',
    when: { op: 'eq', field: 'category', value: 'B' },
    minYears: 20,
    maxYears: 28,
  });
});

const NO_OBC_CODES = new Set(['A', 'B', 'O']);

function withoutObc(condition: unknown): void {
  if (typeof condition !== 'object' || condition === null) return;
  const node = condition as { values?: string[]; of?: unknown };
  if (Array.isArray(node.values)) {
    node.values = node.values.filter((code) => !NO_OBC_CODES.has(code));
  }
  if (Array.isArray(node.of)) node.of.forEach(withoutObc);
  else withoutObc(node.of);
}

const T_NO_OBC = editedDrive('kp_si_2023', (config) => {
  renamed(config, 't_no_obc');
  const category = fieldOf(config, 'category') as { options: { code: string }[] };
  category.options = category.options.filter((option) => ['G', 'C', 'T'].includes(option.code));
  const age = rulesOf(config).age as { bands: BandJson[] };
  age.bands = age.bands.filter((band) => band.id !== 'abo');
  age.bands.forEach((band) => {
    withoutObc(band.when);
  });
  const fee = rulesOf(config).fee as { rows: { when?: unknown }[] };
  fee.rows.forEach((row) => {
    withoutObc(row.when);
  });
});

function ruleOf(rules: PrecheckRule[], ruleId: string): PrecheckRule {
  const rule = rules.find((entry) => entry.ruleId === ruleId);
  if (rule === undefined) throw new Error(`no rule ${ruleId}`);
  return rule;
}

function person(dateOfBirth: string, gender = 'male', category = 'UR'): ProfileFacts {
  return {
    dateOfBirth,
    gender,
    category,
    permanentStateCode: 'IN-WB',
    permanentDistrictCode: null,
    permanentSubdivisionCode: null,
  };
}

function ageOf(rules: RuleConfig, profile: ProfileFacts): PrecheckRule {
  return ruleOf(precheckDrive(rules, profile).rules, 'age');
}

describe('TC-R1-13-10 OBC is checked as O; on a past drive with only A and B, as A and as B', () => {
  it('TC-R1-13-10 OBC with the same band for A and B meets', () => {
    const result = precheckDrive(repoDrive('kp_si_2023').rules, OBC_M);
    expect(ruleOf(result.rules, 'age')).toStrictEqual({
      ruleId: 'age',
      outcome: 'meets',
      reason: null,
      bandId: 'abo',
    });
    expect(result.overall).toBe('eligible');
  });

  it('TC-R1-13-10 a drive with O: OBC is O only, even when A and B have different bands', () => {
    const drive = editedDrive('kp_si_2023', (config) => {
      renamed(config, 't_obc_o');
      const bands = bandsOf(config);
      const index = bands.findIndex((band) => band.id === 'abo');
      bands.splice(index, 0, {
        id: 'b_only',
        when: { op: 'eq', field: 'category', value: 'B' },
        minYears: 20,
        maxYears: 22,
      });
    });
    expect(driveValuesOf(OBC_M, drive.rules).map((set) => set.category)).toStrictEqual(['O']);
    const result = precheckDrive(drive.rules, OBC_M);
    expect(ruleOf(result.rules, 'age')).toStrictEqual({
      ruleId: 'age',
      outcome: 'meets',
      reason: null,
      bandId: 'abo',
    });
    expect(result.overall).toBe('eligible');
  });

  it('TC-R1-13-10 a past drive: OBC with different bands for A and B is unknown', () => {
    const result = precheckDrive(T_OBC_SPLIT.rules, OBC_M);
    expect(ruleOf(result.rules, 'age')).toMatchObject({
      outcome: 'unknown',
      reason: 'depends_on_form',
      bandId: null,
    });
    expect(result.overall).toBe('unknown');
  });

  it('TC-R1-13-10 a drive with no OBC option gets no category value', () => {
    const sets = driveValuesOf(OBC_M, T_NO_OBC.rules);
    expect(sets.length).toBe(1);
    expect(sets[0] !== undefined && 'category' in sets[0]).toBe(false);
    const result = precheckDrive(T_NO_OBC.rules, OBC_M);
    expect(ruleOf(result.rules, 'age')).toMatchObject({
      outcome: 'unknown',
      reason: 'depends_on_form',
    });
    expect(result.overall).toBe('unknown');
    expect(result.onlinePaise).toBeNull();
    const other = precheckDrive(T_NO_OBC.rules, { ...OBC_M, permanentStateCode: 'IN-AS' });
    expect(ruleOf(other.rules, 'domicile_ur').outcome).toBe('unknown');
  });

  it('TC-R1-13-10 no value set has a category code that the drive does not have', () => {
    for (const drive of [repoDrive('kp_si_2023'), T_OBC_SPLIT, T_NO_OBC]) {
      const field = drive.rules.form.fields.find((entry) => entry.id === 'category');
      const codes = field?.type === 'pick_list' ? field.options.map((option) => option.code) : [];
      for (const category of ['UR', 'SC', 'ST', 'OBC', 'EWS']) {
        for (const set of driveValuesOf({ ...OBC_M, category }, drive.rules)) {
          if (set.category !== undefined) {
            expect(codes).toContain(set.category);
          }
        }
      }
    }
  });
});

describe('the pre-check (support tests)', () => {
  it('the claim check: wbp_cons_2024, UR male', () => {
    const { rules } = repoDrive('wbp_cons_2024');
    expect(ageOf(rules, person('1994-01-01'))).toStrictEqual({
      ruleId: 'age',
      outcome: 'meets',
      reason: null,
      bandId: 'g_mf',
    });
    for (const born of ['1993-12-31', '1984-01-01']) {
      expect(ageOf(rules, person(born)), born).toMatchObject({
        outcome: 'unknown',
        reason: 'depends_on_claim',
      });
    }
    expect(ageOf(rules, person('1983-12-31'))).toMatchObject({
      outcome: 'does_not_meet',
      reason: 'over_age',
    });
    expect(ageOf(rules, person('2006-01-02'))).toMatchObject({
      outcome: 'does_not_meet',
      reason: 'under_age',
    });
    expect(precheckDrive(rules, person('1983-12-31')).overall).toBe('not_eligible');
    expect(precheckDrive(rules, person('1993-12-31')).overall).toBe('unknown');
  });

  it('no claim band: kp_si_2023, UR male', () => {
    const { rules } = repoDrive('kp_si_2023');
    expect(ageOf(rules, person('1995-12-31'))).toMatchObject({
      outcome: 'does_not_meet',
      reason: 'over_age',
      bandId: 'g',
    });
  });

  it('a choice field: wbp_si_2024', () => {
    const { rules } = repoDrive('wbp_si_2024');
    const female = precheckDrive(rules, person('1998-06-15', 'female'));
    expect(ruleOf(female.rules, 'post_gender')).toStrictEqual({
      ruleId: 'post_gender',
      outcome: 'unknown',
      reason: 'depends_on_form',
      bandId: null,
    });
    expect(female.overall).toBe('unknown');
    const male = precheckDrive(rules, person('1998-06-15', 'male'));
    expect(ruleOf(male.rules, 'post_gender')).toMatchObject({ outcome: 'meets', reason: null });
    expect(male.overall).toBe('eligible');
    expect(male.rules.map((rule) => rule.ruleId)).toStrictEqual(['age', 'post_gender']);
  });

  it('TC-R1-13-33 (gate) every value set fails: not_eligible, though no merged rule fails', () => {
    // A band for the post UB only (20 to 27), before the other bands. A woman of 29: with UB the
    // age fails; with AB or BOTH the rule post_gender fails. No choice of the form makes her eligible.
    const drive = editedDrive('wbp_si_2024', (config) => {
      renamed(config, 't_post_band');
      const age = rulesOf(config).age as { bands: BandJson[] };
      age.bands.unshift({
        id: 'ub_young',
        when: { op: 'eq', field: 'post_option', value: 'UB' },
        minYears: 20,
        maxYears: 27,
      });
    });
    const older = precheckDrive(drive.rules, person('1994-06-15', 'female'));
    expect(older.rules.map((rule) => rule.outcome)).not.toContain('does_not_meet');
    expect(older.overall).toBe('not_eligible');
    const younger = precheckDrive(drive.rules, person('1999-06-15', 'female'));
    expect(younger.overall).toBe('unknown');
  });

  it('the rule order: the age rules first, then the eligibility rules in their order', () => {
    const { rules } = repoDrive('kp_cons_2024');
    const result = precheckDrive(rules, { ...person('1994-01-01'), category: 'EWS' });
    expect(result.rules.map((rule) => rule.ruleId)).toStrictEqual(['age', 'ews_wb', 'ews_ur']);
    expect(result.overall).toBe('eligible');
    const other = precheckDrive(rules, {
      ...person('1994-01-01'),
      permanentStateCode: 'IN-AS',
      category: 'SC',
    });
    expect(ruleOf(other.rules, 'domicile_ur')).toMatchObject({
      outcome: 'does_not_meet',
      reason: null,
    });
    expect(other.overall).toBe('not_eligible');
  });

  it('the fee: wbp_si_2024', () => {
    const { rules } = repoDrive('wbp_si_2024');
    expect(precheckDrive(rules, person('1998-06-15', 'male', 'UR')).onlinePaise).toBe(27000);
    expect(precheckDrive(rules, person('1998-06-15', 'male', 'SC')).onlinePaise).toBe(2000);
  });

  it('a gender that is not in the list gives no value; a band that does not read it applies', () => {
    const { rules } = repoDrive('kp_si_2023');
    expect(ageOf(rules, { ...person('1998-06-15'), gender: 'x' }).outcome).toBe('meets');
  });

  it('a band with no limits for the profile: no_band', () => {
    const drive = editedDrive('kp_si_2023', (config) => {
      renamed(config, 't_no_band');
      const age = rulesOf(config).age as { bands: BandJson[] };
      age.bands = age.bands.filter((band) => band.id !== 'ct');
    });
    expect(ageOf(drive.rules, person('1995-06-15', 'male', 'SC'))).toMatchObject({
      outcome: 'does_not_meet',
      reason: 'no_band',
      bandId: null,
    });
  });

  it(`more than MAX_RUNS (${String(MAX_RUNS)}) value sets`, () => {
    const drive = editedDrive('kp_si_2023', (config) => {
      renamed(config, 't_many');
      const form = rulesOf(config).form as { fields: JsonObject[] };
      const eligibility = rulesOf(config).eligibility as { rules: JsonObject[] };
      for (let index = 1; index <= 9; index += 1) {
        const id = `choice_${String(index)}`;
        form.fields.push({
          id,
          section: 'post',
          type: 'pick_list',
          label: { en: `Choice ${String(index)}`, bn: `পছন্দ ${String(index)}` },
          required: false,
          options: [
            { code: 'P', label: { en: 'P', bn: 'পি' } },
            { code: 'Q', label: { en: 'Q', bn: 'কিউ' } },
          ],
        });
        eligibility.rules.push({
          id: `${id}_rule`,
          kind: 'condition',
          when: { op: 'eq', field: id, value: 'P' },
          check: { op: 'eq', field: 'gender', value: 'M' },
        });
      }
    });
    const result = precheckDrive(drive.rules, person('1998-06-15'));
    expect(ruleOf(result.rules, 'choice_1_rule')).toMatchObject({
      outcome: 'unknown',
      reason: 'depends_on_form',
    });
    expect(result.overall).toBe('unknown');
  });

  it('more than MAX_RUNS claim combinations: the claim is possible', () => {
    const drive = editedDrive('wbp_cons_2024', (config) => {
      renamed(config, 't_many_groups');
      const field = fieldOf(config, 'service_group') as { options: JsonObject[] };
      for (let index = 0; index < MAX_RUNS; index += 1) {
        field.options.push({
          code: `X${String(index)}`,
          label: { en: `Group ${String(index)}`, bn: `দল ${String(index)}` },
        });
      }
    });
    expect(ageOf(drive.rules, person('1980-01-01'))).toMatchObject({
      outcome: 'unknown',
      reason: 'depends_on_claim',
    });
  });
});
