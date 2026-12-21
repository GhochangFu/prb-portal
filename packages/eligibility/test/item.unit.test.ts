import { describe, expect, it, vi } from 'vitest';
import { REQUIRED_SECTIONS, buildDriveItem, missingSectionsOf } from '../src/item.js';
import type { ProfileInput } from '../src/item.js';
import { GENERIC_RULE_TEXT, ageRuleText, ageValueText } from '../src/texts.js';
import type * as Texts from '../src/texts.js';
import { repoDrive } from './support/drives.js';

/** The rule whose text the mock of ruleText cannot make. */
const NO_TEXT_RULE = 'ews_ur';

vi.mock('../src/texts.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Texts>();
  return {
    ...actual,
    ruleText: (...args: Parameters<typeof actual.ruleText>) => {
      if (args[1] === 'ews_ur') {
        throw new actual.RuleTextError(args[1], 'unsupported_operator');
      }
      return actual.ruleText(...args);
    },
  };
});

const ALL_SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'];

/** The facts of P1: born 1995-06-15, male, UR, IN-WB. */
function p1(completeSections: readonly string[] = ALL_SECTIONS): ProfileInput {
  return {
    dateOfBirth: '1995-06-15',
    gender: 'male',
    category: 'UR',
    permanentStateCode: 'IN-WB',
    permanentDistrictCode: null,
    permanentSubdivisionCode: null,
    completeSections,
    pendingSections: [],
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
      'categoryLabel',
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
    // The loader refuses each rule that has no text, so a mock of ruleText throws for 1 rule.
    const errors: string[] = [];
    const ews = { ...p1(), category: 'EWS' };
    const item = buildDriveItem(drive, ews, 'open', (ruleId) => {
      errors.push(ruleId);
    });
    expect(item.eligibility.rules.map((entry) => entry.ruleId)).toStrictEqual([
      'age',
      'ews_wb',
      'ews_ur',
    ]);
    const rule = item.eligibility.rules.find((entry) => entry.ruleId === NO_TEXT_RULE);
    expect(rule).toStrictEqual({
      ruleId: NO_TEXT_RULE,
      outcome: 'meets',
      reason: null,
      text: GENERIC_RULE_TEXT,
      value: null,
    });
    expect(errors).toStrictEqual([NO_TEXT_RULE]);
    expect(() => buildDriveItem(drive, ews, 'open')).not.toThrow();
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
