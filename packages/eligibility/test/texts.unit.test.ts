import type { Condition, RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { MONTHS, TEMPLATES } from '../src/templates.js';
import {
  GENERIC_RULE_TEXT,
  RuleTextError,
  ageRuleText,
  ageValueText,
  dateText,
  ruleText,
  toBengaliDigits,
} from '../src/texts.js';
import type { RuleTextCause } from '../src/texts.js';
import { DRIVE_CODES, editedDrive, renamed, repoDrive, rulesOf } from './support/drives.js';
import type { JsonObject } from './support/drives.js';

const LATIN = /[A-Za-z]/;
const ASCII_DIGIT = /[0-9]/;
type EligibilityRule = RuleConfig['eligibility']['rules'][number];

const OPERATOR_WORDS = ['ne', 'eq', 'not_in', 'is_true', 'gte', 'lte'];

function isNfc(text: string): boolean {
  return text === text.normalize('NFC');
}

// The words of a text: the runs of ASCII letters, digits and `_` (no RegExp from a variable).
function wordsOf(text: string): string[] {
  return text.split(/[^A-Za-z0-9_]+/).filter((part) => part !== '');
}

function hasWholeWord(text: string, word: string): boolean {
  return wordsOf(text).includes(word);
}

function operatorsOf(condition: Condition | undefined, out: Set<string>): void {
  if (condition === undefined) return;
  out.add(condition.op);
  if (condition.op === 'all' || condition.op === 'any') {
    condition.of.forEach((part) => {
      operatorsOf(part, out);
    });
  } else if (condition.op === 'not') {
    operatorsOf(condition.of, out);
  }
}

/** The error cause of a call, or null when it does not throw a RuleTextError. */
function causeOf(call: () => unknown): RuleTextCause | null {
  try {
    call();
  } catch (error) {
    if (error instanceof RuleTextError) return error.cause;
    throw error;
  }
  return null;
}

/** A copy of the rules with other eligibility rules (no engine run: the texts only). */
function withRules(rules: RuleConfig, list: EligibilityRule[]): RuleConfig {
  return { ...rules, eligibility: { rules: list } };
}

function check(id: string, condition: Condition, when?: Condition): EligibilityRule {
  return when === undefined
    ? { id, kind: 'condition', check: condition }
    : { id, kind: 'condition', when, check: condition };
}

describe('TC-R1-13-19 the age texts', () => {
  it('TC-R1-13-19 the age texts of wbp_cons_2024 for the band g_mf', () => {
    const { rules } = repoDrive('wbp_cons_2024');
    const text = ageRuleText(rules, 'g_mf');
    const value = ageValueText(rules, '1995-06-15');
    expect(text.en).toBe('Age on 1 January 2024: 18 to 30 years');
    expect(value?.en).toBe('You are 28 years 6 months 17 days');
    expect(text.bn).toContain('১ জানুয়ারি ২০২৪');
    expect(text.bn).toContain('১৮');
    expect(text.bn).toContain('৩০');
    expect(value?.bn).toContain('২৮');
    expect(value?.bn).toContain('৬');
    expect(value?.bn).toContain('১৭');
    for (const bn of [text.bn, value?.bn ?? 'x']) {
      expect(LATIN.test(bn), bn).toBe(false);
      expect(ASCII_DIGIT.test(bn), bn).toBe(false);
    }
    for (const entry of [text.en, text.bn, value?.en ?? '', value?.bn ?? '']) {
      expect(entry.length).toBeGreaterThan(0);
      expect(isNfc(entry), entry).toBe(true);
    }
  });
});

describe('TC-R1-13-20 the rule texts use the labels', () => {
  it('TC-R1-13-20 each rule text uses the labels of the configuration, not the codes', () => {
    const operators = new Set<string>();
    for (const code of DRIVE_CODES) {
      const { rules } = repoDrive(code);
      const fieldIds = rules.form.fields.map((field) => field.id);
      for (const rule of rules.eligibility.rules) {
        operatorsOf(rule.when, operators);
        operatorsOf(rule.check, operators);
        const text = ruleText(rules, rule.id);
        for (const entry of [text.en, text.bn]) {
          const where = `${code} ${rule.id}: ${entry}`;
          expect(entry.length, where).toBeGreaterThan(0);
          for (const id of fieldIds) {
            expect(hasWholeWord(entry, id), `${where} has ${id}`).toBe(false);
          }
          for (const word of OPERATOR_WORDS) {
            expect(hasWholeWord(entry, word), `${where} has ${word}`).toBe(false);
          }
          for (const mark of ['"', '{', '}']) {
            expect(entry.includes(mark), `${where} has ${mark}`).toBe(false);
          }
        }
      }
      for (const band of rules.age?.bands ?? []) {
        operatorsOf(band.when, operators);
      }
    }
    expect([...operators].sort()).toStrictEqual(
      ['all', 'eq', 'gte', 'in', 'is_true', 'lte', 'ne'].sort(),
    );

    const cons = repoDrive('wbp_cons_2024').rules;
    const domicile = ruleText(cons, 'domicile_ur');
    for (const part of ['State of domicile', 'West Bengal', 'Category', 'General']) {
      expect(domicile.en).toContain(part);
    }
    for (const part of ['স্থায়ী বসবাসের রাজ্য', 'পশ্চিমবঙ্গ', 'শ্রেণি', 'সাধারণ']) {
      expect(domicile.bn).toContain(part);
    }
    const ews = ruleText(cons, 'ews_wb');
    expect(ews.en).toContain('Economically weaker section');
    expect(ews.en).toContain('West Bengal');
    const msp = ruleText(cons, 'msp_from_min');
    expect(msp.en).toContain('Military service from');
    expect(msp.en).toContain('1 January 2021');
    const post = ruleText(repoDrive('wbp_si_2024').rules, 'post_gender');
    expect(post.en).toContain('Post option');
    expect(post.en).toContain('SI (AB)');
  });
});

describe('TC-R1-13-21 each text exists in English and in Bengali', () => {
  it('TC-R1-13-21 each rule and each age band of the 4 drives has a text in en and in bn', () => {
    for (const code of DRIVE_CODES) {
      const { rules } = repoDrive(code);
      const texts = [
        ...rules.eligibility.rules.map((rule) => ruleText(rules, rule.id)),
        ...(rules.age?.bands ?? []).map((band) => ageRuleText(rules, band.id)),
      ];
      for (const text of texts) {
        expect(text.en.length, code).toBeGreaterThan(0);
        expect(text.bn.length, code).toBeGreaterThan(0);
        expect(text.bn, code).not.toBe(text.en);
        expect(ASCII_DIGIT.test(text.bn), text.bn).toBe(false);
        expect(isNfc(text.en) && isNfc(text.bn), text.bn).toBe(true);
      }
    }
    const placeholders = (text: string) =>
      [...text.matchAll(/\{[a-z]+\}/g)].map((m) => m[0]).sort();
    const keys = Object.keys(TEMPLATES.en);
    expect(Object.keys(TEMPLATES.bn).sort()).toStrictEqual([...keys].sort());
    for (const key of keys) {
      const en = TEMPLATES.en[key as keyof typeof TEMPLATES.en];
      const bn = TEMPLATES.bn[key as keyof typeof TEMPLATES.bn];
      expect(placeholders(bn), key).toStrictEqual(placeholders(en));
      expect(isNfc(en) && isNfc(bn), key).toBe(true);
    }
    for (const name of [...MONTHS.en, ...MONTHS.bn]) {
      expect(isNfc(name), name).toBe(true);
    }
  });

  it('TC-R1-13-21 a rule with no template fails, with no empty text', () => {
    // The engine refuses `is_set` as a check, so the rule has it in its `when`.
    const isSet = editedDrive('kp_si_2023', (config) => {
      renamed(config, 't_is_set');
      (rulesOf(config).eligibility as { rules: JsonObject[] }).rules.push({
        id: 't_post_given',
        kind: 'condition',
        when: { op: 'is_set', field: 'post_option' },
        check: { op: 'eq', field: 'gender', value: 'M' },
      });
    });
    const given = ruleText(isSet.rules, 't_post_given');
    expect(given.en).toBe('If Post option is given, then Gender is Male');
    expect(given.bn.length).toBeGreaterThan(0);

    // The engine refuses `eq` on a text field, so the copy is not loaded: the text only.
    const base = repoDrive('kp_si_2023').rules;
    const textField: RuleConfig = {
      ...base,
      form: {
        ...base.form,
        fields: base.form.fields.map((field) =>
          field.id === 'class_x_year'
            ? {
                id: field.id,
                section: field.section,
                label: field.label,
                required: false,
                type: 'text',
                maxLength: 4,
              }
            : field,
        ),
      },
    };
    const textRules = withRules(textField, [
      check('t_class_x', { op: 'eq', field: 'class_x_year', value: '2010' }),
    ]);
    expect(causeOf(() => ruleText(textRules, 't_class_x'))).toBe('unsupported_value');
    expect(causeOf(() => ruleText(textRules, 'no_such_rule'))).toBe('unknown_rule');
  });
});

describe('the texts (support tests)', () => {
  const { rules } = repoDrive('kp_cons_2024');

  it('makes the text of each operator and group', () => {
    const cases: [Condition, string][] = [
      [{ op: 'ne', field: 'gender', value: 'M' }, 'Gender is not Male'],
      [{ op: 'not_in', field: 'gender', values: ['M', 'F'] }, 'Gender is not Male or Female'],
      [{ op: 'eq', field: 'nco', value: false }, 'Non-commissioned officer is No'],
      [
        { op: 'eq', field: 'msp_from', value: '2021-01-01' },
        'Military service from is 1 January 2021',
      ],
      [
        { op: 'gt', field: 'msp_to', value: '2024-01-01' },
        'Military service to is after 1 January 2024',
      ],
      [
        { op: 'lt', field: 'msp_to', value: '2024-01-01' },
        'Military service to is before 1 January 2024',
      ],
      [{ op: 'eq', field: 'service_years', value: 3 }, 'Service: years is 3'],
      [{ op: 'gt', field: 'service_years', value: 3 }, 'Service: years is more than 3'],
      [{ op: 'gte', field: 'service_years', value: 3 }, 'Service: years is 3 or more'],
      [{ op: 'lt', field: 'service_years', value: 3 }, 'Service: years is less than 3'],
      [{ op: 'lte', field: 'service_years', value: 3 }, 'Service: years is 3 or less'],
      [{ op: 'is_set', field: 'msp_from' }, 'Military service from is given'],
      [{ op: 'not', of: { op: 'is_true', field: 'nco' } }, 'not (Non-commissioned officer is Yes)'],
      [
        {
          op: 'any',
          of: [
            { op: 'is_true', field: 'nco' },
            {
              op: 'all',
              of: [
                { op: 'is_true', field: 'msp' },
                { op: 'eq', field: 'gender', value: 'F' },
              ],
            },
          ],
        },
        'Non-commissioned officer is Yes or (Military service is Yes and Gender is Female)',
      ],
    ];
    for (const [condition, en] of cases) {
      const text = ruleText(withRules(rules, [check('x', condition)]), 'x');
      expect(text.en).toBe(en);
      expect(ASCII_DIGIT.test(text.bn), text.bn).toBe(false);
    }
    const numbers = ruleText(
      withRules(rules, [check('x', { op: 'gte', field: 'service_years', value: 3 })]),
      'x',
    );
    expect(numbers.bn).toContain('৩');
  });

  it('throws for a field, an option or an operator that has no text', () => {
    const cases: [Condition, RuleTextCause][] = [
      [{ op: 'eq', field: 'no_field', value: 'X' }, 'unknown_field'],
      [{ op: 'eq', field: 'gender', value: 'X' }, 'unknown_option'],
      [{ op: 'in', field: 'gender', values: ['M', 'X'] }, 'unknown_option'],
      [{ op: 'in', field: 'service_years', values: ['3'] }, 'unsupported_value'],
      [{ op: 'gt', field: 'gender', value: 'M' }, 'unsupported_operator'],
      [{ op: 'eq', field: 'msp', value: 'Y' }, 'unsupported_value'],
      [{ op: 'eq', field: 'msp_from', value: 3 }, 'unsupported_value'],
      [{ op: 'eq', field: 'msp_from', value: '2021-02-30' }, 'unsupported_value'],
      [{ op: 'eq', field: 'service_years', value: 'x' }, 'unsupported_value'],
      [{ op: 'eq', field: 'gender', value: 1 }, 'unsupported_value'],
      [{ op: 'xor', field: 'gender' } as unknown as Condition, 'unsupported_operator'],
    ];
    for (const [condition, cause] of cases) {
      expect(causeOf(() => ruleText(withRules(rules, [check('x', condition)]), 'x'))).toBe(cause);
    }
    const error = new RuleTextError('x', 'unknown_field');
    expect(error.ruleId).toBe('x');
    expect(error.name).toBe('RuleTextError');
  });

  it('makes a rule with when, the generic text, the dates and the digits', () => {
    const text = ruleText(
      withRules(rules, [
        check('x', { op: 'is_true', field: 'nco' }, { op: 'eq', field: 'gender', value: 'M' }),
      ]),
      'x',
    );
    expect(text.en).toBe('If Gender is Male, then Non-commissioned officer is Yes');
    expect(text.bn).toMatch(/^যদি .+, তবে .+ হল হ্যাঁ$/);
    expect(GENERIC_RULE_TEXT).toStrictEqual({
      en: 'A rule of this advertisement',
      bn: 'এই বিজ্ঞপ্তির একটি শর্ত',
    });
    expect(dateText('2024-12-07')).toStrictEqual({ en: '7 December 2024', bn: '৭ ডিসেম্বর ২০২৪' });
    expect(() => dateText('2024-02-30')).toThrow(RangeError);
    expect(toBengaliDigits('a 0123456789')).toBe('a ০১২৩৪৫৬৭৮৯');
  });

  it('gives the age texts with no band and with no age', () => {
    const noBand = ageRuleText(rules, null);
    expect(noBand.en).toBe('Age on 1 January 2024');
    expect(ageRuleText(rules, 'no_such_band')).toStrictEqual(noBand);
    expect(ageValueText(rules, '2024-01-02')).toBeNull();
    const noAge: RuleConfig = { ...rules };
    delete noAge.age;
    expect(ageValueText(noAge, '1995-06-15')).toBeNull();
    expect(ageRuleText(noAge, null)).toStrictEqual(GENERIC_RULE_TEXT);
  });
});
