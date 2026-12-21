import type { Condition, LocalText, RuleConfig } from '@prb/rules';
import { describe, expect, it, vi } from 'vitest';
import { buildDriveItem } from '../src/item.js';
import type { ProfileInput } from '../src/item.js';
import { TEMPLATES } from '../src/templates.js';
import { GENERIC_RULE_TEXT, RuleTextError, ruleText } from '../src/texts.js';
import type { AreaNames } from '../src/texts.js';
import { P_PLAIN, efr, setArea } from './support/areas.js';

type EligibilityRule = RuleConfig['eligibility']['rules'][number];

const SUBDIVISIONS: [string, LocalText][] = [
  ['55', { en: 'Darjeeling', bn: 'দার্জিলিং' }],
  ['56', { en: 'Kurseong Sub-Division', bn: 'Kurseong Sub-Division' }],
  ['58', { en: 'Kalimpong Sub-Division', bn: 'কালিম্পং' }],
  ['68', { en: 'Mirik', bn: 'Mirik' }],
];
const DISTRICTS: [string, LocalText][] = [
  ['8', { en: 'Darjeeling', bn: 'Darjeeling' }],
  ['22', { en: 'Kalimpong', bn: 'Kalimpong' }],
];

/** The master names of the test (a test master: `55` and `58` have a Bengali name). */
const NAMES: AreaNames = { districts: new Map(DISTRICTS), subdivisions: new Map(SUBDIVISIONS) };

/** NAMES without the subdivision `68`. */
const NAMES_NO_68: AreaNames = {
  districts: new Map(DISTRICTS),
  subdivisions: new Map(SUBDIVISIONS.filter(([code]) => code !== '68')),
};

const TEXT_46 =
  'If Permanent address is not in the subdivision Darjeeling or Kurseong Sub-Division or ' +
  'Kalimpong Sub-Division or Mirik, then Can read and write Bengali is Yes';
const HILL_CODES = /\b(55|56|58|68)\b/;
const PLACES_EN =
  'the subdivision Darjeeling or Kurseong Sub-Division or Kalimpong Sub-Division or Mirik';

/** A copy of the rules with other eligibility rules (no engine run: the texts only). */
function withRules(rules: RuleConfig, list: EligibilityRule[]): RuleConfig {
  return { ...rules, eligibility: { rules: list } };
}

function only(check: Condition): RuleConfig {
  return withRules(efr().rules, [{ id: 'r', kind: 'condition', check }]);
}

function plainInput(): ProfileInput {
  return {
    ...P_PLAIN,
    completeSections: ['personal', 'contact', 'address', 'education', 'languages'],
    pendingSections: [],
  };
}

/** The 24 templates of R1-13, as they were before R1-87. */
const OLD_EN: Record<string, string> = {
  ageBand: 'Age on {date}: {min} to {max} years',
  ageNoBand: 'Age on {date}',
  ageValue: 'You are {years} years {months} months {days} days',
  ruleWhen: 'If {when}, then {check}',
  generic: 'A rule of this advertisement',
  yes: 'Yes',
  no: 'No',
  and: 'and',
  or: 'or',
  eq: '{field} is {value}',
  ne: '{field} is not {value}',
  in: '{field} is {value}',
  not_in: '{field} is not {value}',
  is_true: '{field} is Yes',
  is_set: '{field} is given',
  not: 'not ({condition})',
  gt_date: '{field} is after {value}',
  gte_date: '{field} is on or after {value}',
  lt_date: '{field} is before {value}',
  lte_date: '{field} is on or before {value}',
  gt_number: '{field} is more than {value}',
  gte_number: '{field} is {value} or more',
  lt_number: '{field} is less than {value}',
  lte_number: '{field} is {value} or less',
};
const OLD_BN: Record<string, string> = {
  ageBand: '{date} তারিখে বয়স: {min} থেকে {max} বছর',
  ageNoBand: '{date} তারিখে বয়স',
  ageValue: 'আপনার বয়স {years} বছর {months} মাস {days} দিন',
  ruleWhen: 'যদি {when}, তবে {check}',
  generic: 'এই বিজ্ঞপ্তির একটি শর্ত',
  yes: 'হ্যাঁ',
  no: 'না',
  and: 'এবং',
  or: 'বা',
  eq: '{field} হল {value}',
  ne: '{field} {value} নয়',
  in: '{field} হল {value}',
  not_in: '{field} {value} নয়',
  is_true: '{field} হল হ্যাঁ',
  is_set: '{field} দেওয়া আছে',
  not: '({condition}) নয়',
  gt_date: '{field} {value}-এর পরে',
  gte_date: '{field} {value} বা তার পরে',
  lt_date: '{field} {value}-এর আগে',
  lte_date: '{field} {value} বা তার আগে',
  gt_number: '{field} {value}-এর বেশি',
  gte_number: '{field} {value} বা তার বেশি',
  lt_number: '{field} {value}-এর কম',
  lte_number: '{field} {value} বা তার কম',
};
const NEW_KEYS = ['area_in', 'area_not_in', 'area_districts', 'area_subdivisions'];

describe('R1-87 the text of a rule on an area field', () => {
  it('TC-R1-87-46 the English text names the subdivisions, not the codes', () => {
    const text = ruleText(efr().rules, 'bengali_required', NAMES);
    expect(text.en).toBe(TEXT_46);
    expect(text.en).not.toMatch(HILL_CODES);
    expect(text.en).not.toContain('hill_area');
    expect(text.en).not.toContain('Permanent address in a hill area');
  });

  it('TC-R1-87-47 the Bengali text has the nameBn values in NFC and no code', () => {
    const text = ruleText(efr().rules, 'bengali_required', NAMES);
    expect(text.bn).toContain('দার্জিলিং বা Kurseong Sub-Division বা কালিম্পং বা Mirik');
    expect(text.bn.normalize('NFC')).toBe(text.bn);
    expect(text.bn).not.toMatch(/[0-9০-৯]/);
    expect(text.bn).not.toContain('hill_area');
  });

  it('TC-R1-87-48 a district list gives the district names', () => {
    const { rules } = efr((config) => {
      setArea(config, ['8', '22'], []);
    });
    const text = ruleText(rules, 'bengali_required', NAMES);
    expect(text.en).toContain('the district Darjeeling or Kalimpong');
    expect(text.en).not.toContain('subdivision');
    expect(text.en).not.toMatch(/\b(8|22)\b/);
    expect(text.bn).not.toMatch(/[0-9০-৯]/);
  });

  it('R1-87 P8 the district part comes before the subdivision part', () => {
    const { rules } = efr((config) => {
      setArea(config, ['22'], ['55']);
    });
    const text = ruleText(rules, 'bengali_required', NAMES);
    expect(text.en).toContain('the district Kalimpong or the subdivision Darjeeling');
    expect(text.bn).toContain('Kalimpong জেলা বা দার্জিলিং মহকুমা');
  });

  it('R1-87 P8 is_true on an area field gives area_in', () => {
    const isTrue = ruleText(only({ op: 'is_true', field: 'hill_area' }), 'r', NAMES);
    expect(isTrue.en).toBe(`Permanent address is in ${PLACES_EN}`);
    const eqTrue = ruleText(only({ op: 'eq', field: 'hill_area', value: true }), 'r', NAMES);
    expect(eqTrue).toStrictEqual(isTrue);
    const neFalse = ruleText(only({ op: 'ne', field: 'hill_area', value: false }), 'r', NAMES);
    expect(neFalse).toStrictEqual(isTrue);
    const eqFalse = ruleText(only({ op: 'eq', field: 'hill_area', value: false }), 'r', NAMES);
    expect(eqFalse.en).toBe(`Permanent address is not in ${PLACES_EN}`);
    const neTrue = ruleText(only({ op: 'ne', field: 'hill_area', value: true }), 'r', NAMES);
    expect(neTrue).toStrictEqual(eqFalse);
    const notIsTrue = ruleText(
      only({ op: 'not', of: { op: 'is_true', field: 'hill_area' } }),
      'r',
      NAMES,
    );
    expect(notIsTrue).toStrictEqual(eqFalse);
  });

  it('R1-87 P8 another operator on an area field keeps its text of today', () => {
    const text = ruleText(only({ op: 'is_set', field: 'hill_area' }), 'r', NAMES);
    expect(text.en).toBe('Permanent address in a hill area is given');
  });

  it('R1-87 P9 a missing name throws unknown_area', () => {
    const { rules } = efr();
    for (const call of [
      () => ruleText(rules, 'bengali_required', NAMES_NO_68),
      () => ruleText(rules, 'bengali_required'),
    ]) {
      let caught: unknown = null;
      try {
        call();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(RuleTextError);
      const error = caught as RuleTextError;
      expect(error.cause).toBe('unknown_area');
      expect(error.ruleId).toBe('bengali_required');
      expect(error.message).not.toMatch(HILL_CODES);
    }
  });

  it('TC-R1-87-49 a missing name gives the generic text and 1 call of onTextError', () => {
    const onTextError = vi.fn();
    const item = buildDriveItem(efr(), plainInput(), 'open', onTextError, NAMES_NO_68);
    const row = item.eligibility.rules.find((rule) => rule.ruleId === 'bengali_required');
    expect(row?.text).toStrictEqual({
      en: 'A rule of this advertisement',
      bn: 'এই বিজ্ঞপ্তির একটি শর্ত',
    });
    expect(row?.text).toStrictEqual(GENERIC_RULE_TEXT);
    expect(onTextError).toHaveBeenCalledTimes(1);
    expect(onTextError.mock.calls[0]).toStrictEqual(['bengali_required']);
  });

  it('R1-87 P9 buildDriveItem gives the text with the names', () => {
    const onTextError = vi.fn();
    const item = buildDriveItem(efr(), plainInput(), 'open', onTextError, NAMES);
    const row = item.eligibility.rules.find((rule) => rule.ruleId === 'bengali_required');
    expect(row?.text.en).toBe(TEXT_46);
    expect(onTextError).not.toHaveBeenCalled();
  });

  it('R1-87 P8 the new templates are in both languages and in NFC', () => {
    for (const lang of ['en', 'bn'] as const) {
      const templates = TEMPLATES[lang] as Readonly<Record<string, string>>;
      for (const key of NEW_KEYS) {
        const text = templates[key];
        expect(typeof text, `${lang}.${key}`).toBe('string');
        expect(text?.normalize('NFC')).toBe(text);
        expect(text?.trim()).not.toBe('');
      }
    }
    expect(TEMPLATES.bn).toMatchObject({
      area_in: 'স্থায়ী ঠিকানা {places}-এর মধ্যে',
      area_not_in: 'স্থায়ী ঠিকানা {places}-এর মধ্যে নয়',
      area_districts: '{names} জেলা',
      area_subdivisions: '{names} মহকুমা',
    });
  });

  it('R1-87 P8 no existing template changed', () => {
    expect(Object.keys(OLD_EN)).toHaveLength(24);
    for (const [key, text] of Object.entries(OLD_EN)) {
      expect((TEMPLATES.en as Readonly<Record<string, string>>)[key], key).toBe(text);
    }
    for (const [key, text] of Object.entries(OLD_BN)) {
      expect((TEMPLATES.bn as Readonly<Record<string, string>>)[key], key).toBe(text);
    }
  });
});
