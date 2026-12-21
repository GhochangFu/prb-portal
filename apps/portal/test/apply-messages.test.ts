// The texts of the errors of the application form (R1-14 lead decision L10): the API gives the
// codes, the params and the labels; the portal makes the texts in English and Bengali.
import type { DraftRuleItem, FieldIssue, FormModel } from '@prb/application/form';
import { describe, expect, it } from 'vitest';
import { fieldErrorText, ruleRowText } from '../components/apply/messages.js';
import { driveFile } from './apply-fixtures.js';

const DRIVE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;
const LANGS = ['en', 'bn'] as const;

type Field = FormModel['fields'][number];

// The codes that each field type can give (TC-R1-14-49).
const CODES: Readonly<Record<Field['type'], readonly string[]>> = {
  text: ['required', 'wrong_type', 'too_long', 'format', 'unknown_field'],
  number: ['required', 'wrong_type', 'below_min', 'above_max', 'too_many_decimals'],
  pick_list: ['required', 'wrong_type', 'not_in_list', 'option_not_allowed', 'from_profile'],
  date: ['required', 'wrong_type', 'invalid_date'],
  yes_no: ['required', 'wrong_type'],
};

// t_text_2024 of the test-case file: wbp_cons_2024 with a 4th section and 2 text fields.
function textForm(): FormModel {
  const form = structuredClone(driveFile('wbp_cons_2024').rules.form);
  form.sections.push({ id: 'other', title: { en: 'Other details', bn: 'অন্যান্য তথ্য' } });
  form.fields.push(
    {
      id: 'identification_mark',
      section: 'other',
      type: 'text',
      maxLength: 100,
      required: true,
      label: { en: 'Identification mark', bn: 'সনাক্তকরণ চিহ্ন' },
    },
    {
      id: 'name_in_bengali',
      section: 'other',
      type: 'text',
      maxLength: 50,
      format: 'name_bn',
      required: false,
      label: { en: 'Name in Bengali', bn: 'বাংলায় নাম' },
    },
  );
  return form;
}

const FORMS: readonly { code: string; form: FormModel }[] = [
  ...DRIVE_CODES.map((code) => ({ code, form: driveFile(code).rules.form })),
  { code: 't_text_2024', form: textForm() },
];

function issue(fieldId: string, code: string, params: FieldIssue['params'] = {}): FieldIssue {
  return { path: `values.${fieldId}`, fieldId, code, params };
}

// The params of an engine error of the code for the field.
function paramsOf(field: Field, code: string): FieldIssue['params'] {
  if (field.type === 'number' && code === 'below_min') return { min: field.min };
  if (field.type === 'number' && code === 'above_max') return { max: field.max };
  if (field.type === 'number' && code === 'too_many_decimals') return { decimals: field.decimals };
  if (field.type === 'text' && code === 'too_long') return { max: field.maxLength };
  return {};
}

const OPERATORS = /\b(eq|ne|gt|gte|lt|lte)\b/;

// The checks of TC-R1-14-49 on 1 text.
function expectGoodText(text: string, other: string, form: FormModel, field: Field | undefined) {
  expect(text.length).toBeGreaterThan(0);
  expect(text).toBe(text.normalize('NFC'));
  expect(text).not.toBe(other);
  expect(text).not.toMatch(/[{}]/);
  expect(text).not.toMatch(/invalid input|invalid|sorry/i);
  // The labels are in double quotes; a label can have a word that is also a field ID.
  const unquoted = text.replace(/"[^"]*"/g, '""');
  // The words of the text (a field ID is 1 word of letters, digits and '_').
  const words = new Set<string>(unquoted.match(/\w+/g) ?? []);
  for (const item of form.fields) {
    expect(words.has(item.id), item.id).toBe(false);
  }
  if (field?.type === 'pick_list') {
    for (const option of field.options) expect(text).not.toContain(`"${option.code}"`);
  }
  expect(text).not.toMatch(OPERATORS);
}

describe('the texts of the errors of the application form', () => {
  it.each(FORMS)(
    'TC-R1-14-49 $code: each code of each field has a text in English and in Bengali',
    ({ form }) => {
      for (const field of form.fields) {
        for (const code of CODES[field.type]) {
          const item = issue(field.id, code, paramsOf(field, code));
          const texts = {
            en: fieldErrorText('en', item, form),
            bn: fieldErrorText('bn', item, form),
          };
          for (const lang of LANGS) {
            const text = texts[lang];
            const other = texts[lang === 'en' ? 'bn' : 'en'];
            expectGoodText(text, other, form, field);
            expect(text, `${field.id} ${code} ${lang}`).toContain(`"${field.label[lang]}"`);
          }
          expect(texts.bn, `${field.id} ${code}`).not.toMatch(/[0-9]/);
        }
      }
    },
  );

  it.each(FORMS)('TC-R1-14-49 $code: each cross-field rule has a text', ({ form }) => {
    for (const rule of form.crossFieldRules) {
      const left = form.fields.find((field) => field.id === rule.left);
      const right = form.fields.find((field) => field.id === rule.right);
      const item = issue(rule.left, 'cross_field', { ruleId: rule.id });
      const texts = { en: fieldErrorText('en', item, form), bn: fieldErrorText('bn', item, form) };
      for (const lang of LANGS) {
        const text = texts[lang];
        expectGoodText(text, texts[lang === 'en' ? 'bn' : 'en'], form, left);
        expect(text).toContain(`"${left?.label[lang] ?? '-'}"`);
        expect(text).toContain(`"${right?.label[lang] ?? '-'}"`);
        expect(text).not.toContain(rule.id);
      }
      expect(texts.bn).not.toMatch(/[0-9]/);
    }
  });

  it('TC-R1-14-49 the exact English texts of the row', () => {
    const wbp = driveFile('wbp_cons_2024').rules.form;
    const text = textForm();
    const cases: [FieldIssue, FormModel, string][] = [
      [
        issue('service_years', 'above_max', { max: 40 }),
        wbp,
        'Enter a number from 0 to 40 for "Service: years".',
      ],
      [
        issue('service_years', 'below_min', { min: 0 }),
        wbp,
        'Enter a number from 0 to 40 for "Service: years".',
      ],
      [
        issue('service_years', 'too_many_decimals', { decimals: 0 }),
        wbp,
        'Enter a whole number for "Service: years".',
      ],
      [issue('service_years', 'required'), wbp, 'Enter "Service: years".'],
      [issue('nco', 'required'), wbp, 'Select an answer for "Non-commissioned officer".'],
      [
        issue('service_group', 'not_in_list'),
        wbp,
        'Select one of the answers for "Service group".',
      ],
      [
        issue('identification_mark', 'too_long', { max: 100 }),
        text,
        'Enter 100 characters or fewer for "Identification mark".',
      ],
      [
        issue('msp_to', 'cross_field', { ruleId: 'msp_order' }),
        wbp,
        '"Military service to" must be after "Military service from".',
      ],
      [
        issue('category', 'from_profile'),
        wbp,
        '"Category" comes from your profile. To change it, edit your profile.',
      ],
      [issue('tg_declaration', 'required'), wbp, 'Select an answer for "Transgender declaration".'],
      [issue('service_years', 'wrong_type'), wbp, 'Enter a number for "Service: years".'],
    ];
    for (const [item, form, expected] of cases) {
      expect(fieldErrorText('en', item, form)).toBe(expected);
    }
    const range = fieldErrorText('bn', issue('service_years', 'above_max', { max: 40 }), wbp);
    expect(range).toContain('০');
    expect(range).toContain('৪০');
    expect(range).toContain('পরিষেবা: বছর');
  });

  it('TC-R1-14-49 the texts of the whole body and of a field of no form', () => {
    const wbp = driveFile('wbp_cons_2024').rules.form;
    const large = { path: 'values', fieldId: '', code: 'too_large', params: {} };
    expect(fieldErrorText('en', large, wbp)).toBe(
      'This step has too many answers. Load the page again.',
    );
    expect(fieldErrorText('en', issue('no_field', 'unknown_field'), wbp)).toBe(
      '"no_field" is not a field of this step. Load the page again.',
    );
    const wholeUnknown = { path: 'values', fieldId: '', code: 'unknown_field', params: {} };
    expect(fieldErrorText('en', wholeUnknown, wbp)).not.toContain('{');
    expect(fieldErrorText('en', issue('name_in_bengali', 'format'), textForm())).toBe(
      'Use only Bengali letters for "Name in Bengali".',
    );
  });

  it('TC-R1-14-49 a code with no text throws', () => {
    const wbp = driveFile('wbp_cons_2024').rules.form;
    expect(() => fieldErrorText('en', issue('nco', 'no_such_code'), wbp)).toThrow(RangeError);
    expect(() => fieldErrorText('bn', issue('nco', 'no_such_code'), wbp)).toThrow(RangeError);
    expect(() => fieldErrorText('en', issue('no_field', 'required'), wbp)).toThrow(RangeError);
  });

  it('TC-R1-14-49 the text of a rule row: the service rules from the texts of the portal', () => {
    const rule = (ruleId: string, params: Record<string, number> | null): DraftRuleItem => ({
      ruleId,
      outcome: 'unknown',
      reason: null,
      text: { en: 'The engine text', bn: 'ইঞ্জিনের লেখা' },
      value: null,
      params,
    });
    expect(ruleRowText('en', rule('min_service', { years: 3 }))).toBe('Service: 3 years or more');
    expect(ruleRowText('bn', rule('min_service', { years: 3 }))).toBe('চাকরি: ৩ বছর বা তার বেশি');
    expect(ruleRowText('en', rule('min_age_after_service', { years: 18 }))).toBe(
      'Age minus the years of service: 18 years or more',
    );
    expect(ruleRowText('en', rule('domicile_ur', null))).toBe('The engine text');
    expect(ruleRowText('bn', rule('domicile_ur', null))).toBe('ইঞ্জিনের লেখা');
  });
});
