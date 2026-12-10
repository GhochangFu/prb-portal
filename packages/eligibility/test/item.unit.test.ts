import { describe, expect, it } from 'vitest';
import { REQUIRED_SECTIONS, buildDriveItem, missingSectionsOf } from '../src/item.js';
import type { ProfileInput } from '../src/item.js';
import { GENERIC_RULE_TEXT, ageRuleText, ageValueText } from '../src/texts.js';
import { editedDrive, fieldOf, renamed, repoDrive, rulesOf } from './support/drives.js';
import type { JsonObject } from './support/drives.js';

const ALL_SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'];

/** The facts of P1: born 1995-06-15, male, UR, IN-WB. */
function p1(completeSections: readonly string[] = ALL_SECTIONS): ProfileInput {
  return {
    dateOfBirth: '1995-06-15',
    gender: 'male',
    category: 'UR',
    permanentStateCode: 'IN-WB',
    completeSections,
  };
}

describe('the item of a drive (support tests)', () => {
  const drive = repoDrive('wbp_cons_2024');

  it('has the keys of the answer in their order and the values of the facts', () => {
    const item = buildDriveItem(drive, p1(), 'open');
    expect(Object.keys(item)).toStrictEqual([
      'driveCode',
      'version',
      'names',
      'advertisementNo',
      'opensAt',
      'closesAt',
      'window',
      'eligibility',
      'fee',
      'canStart',
    ]);
    expect(item.driveCode).toBe(drive.facts.driveCode);
    expect(item.version).toBe(drive.facts.version);
    expect(item.names).toStrictEqual(drive.facts.names);
    expect(item.advertisementNo).toBe(drive.facts.advertisementNo);
    expect(item.opensAt).toBe(drive.facts.opensAt);
    expect(item.closesAt).toBe(drive.facts.closesAt);
    expect(item.window).toBe('open');
    expect(item.fee).toStrictEqual({ onlinePaise: 17000 });
    expect(item.canStart).toBe(true);
    expect(Object.keys(item.eligibility)).toStrictEqual(['overall', 'missingSections', 'rules']);
    expect(item.eligibility.overall).toBe('eligible');
    expect(item.eligibility.missingSections).toStrictEqual([]);
    expect(item.eligibility.rules).toStrictEqual([
      {
        ruleId: 'age',
        outcome: 'meets',
        reason: null,
        text: ageRuleText(drive.rules, 'g_mf'),
        value: ageValueText(drive.rules, '1995-06-15'),
      },
    ]);
    expect(Object.keys(item.eligibility.rules[0] ?? {})).toStrictEqual([
      'ruleId',
      'outcome',
      'reason',
      'text',
      'value',
    ]);
    expect(buildDriveItem(drive, p1(), 'upcoming').canStart).toBe(false);
  });

  it('gives profile_incomplete for a profile with no personal or address section', () => {
    const item = buildDriveItem(drive, p1(['contact']), 'open');
    expect(item.eligibility).toStrictEqual({
      overall: 'profile_incomplete',
      missingSections: ['personal', 'address', 'education', 'languages'],
      rules: [],
    });
    expect(item.fee).toBeNull();
    expect(item.canStart).toBe(false);
    const full = buildDriveItem(drive, p1(['personal', 'contact', 'address']), 'open');
    expect(full.eligibility.overall).toBe('eligible');
    expect(full.eligibility.missingSections).toStrictEqual(['education', 'languages']);
    expect(full.eligibility.rules.length).toBe(1);
    for (const key of ['gender', 'category', 'permanentStateCode'] as const) {
      const empty = buildDriveItem(drive, { ...p1(), [key]: null }, 'open');
      expect(empty.eligibility.overall, key).toBe('profile_incomplete');
      expect(empty.eligibility.rules, key).toStrictEqual([]);
    }
    expect(REQUIRED_SECTIONS).toStrictEqual(['personal', 'address']);
    expect(missingSectionsOf(['languages', 'personal'])).toStrictEqual(['address', 'education']);
  });

  it('gives the generic text to a rule with no text and calls onTextError 1 time', () => {
    const copy = editedDrive('kp_si_2023', (config: JsonObject) => {
      renamed(config, 't_text_rule');
      const field = fieldOf(config, 'class_x_year');
      field.type = 'text';
      field.maxLength = 4;
      delete field.min;
      delete field.max;
      delete field.decimals;
      (rulesOf(config).form as { crossFieldRules: unknown[] }).crossFieldRules = [];
      (rulesOf(config).eligibility as { rules: JsonObject[] }).rules.push({
        id: 't_class_x',
        kind: 'condition',
        check: { op: 'eq', field: 'class_x_year', value: '2010' },
      });
    });
    const errors: string[] = [];
    const item = buildDriveItem(copy, { ...p1(), dateOfBirth: '1998-06-15' }, 'open', (ruleId) => {
      errors.push(ruleId);
    });
    const rule = item.eligibility.rules.find((entry) => entry.ruleId === 't_class_x');
    expect(rule).toStrictEqual({
      ruleId: 't_class_x',
      outcome: 'unknown',
      reason: 'depends_on_form',
      text: GENERIC_RULE_TEXT,
      value: null,
    });
    expect(errors).toStrictEqual(['t_class_x']);
    expect(() => buildDriveItem(copy, p1(), 'open')).not.toThrow();
  });

  it('gives an over-age profile with a possible claim the text of its band', () => {
    const cons = repoDrive('kp_cons_2024');
    const item = buildDriveItem(cons, { ...p1(), dateOfBirth: '1990-06-15' }, 'open');
    const age = item.eligibility.rules.find((entry) => entry.ruleId === 'age');
    expect(age?.outcome).toBe('unknown');
    expect(age?.reason).toBe('depends_on_claim');
    expect(age?.text).toStrictEqual(ageRuleText(cons.rules, 'g_mf'));
  });
});
