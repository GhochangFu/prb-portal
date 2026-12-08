import { expect } from 'vitest';
import { parseRuleConfig } from '../../src/index.js';
import type { Json, JsonObject, RuleConfig } from '../../src/types.js';

/** A local text with an English and a Bengali part. */
function text(en: string, bn: string): JsonObject {
  return { en, bn };
}

function option(code: string, en: string, bn: string): JsonObject {
  return { code, label: text(en, bn) };
}

function field(
  id: string,
  section: string,
  type: string,
  label: JsonObject,
  required: boolean,
  extra: JsonObject = {},
): JsonObject {
  return { id, section, type, label, required, ...extra };
}

function eq(fieldId: string, value: Json): JsonObject {
  return { op: 'eq', field: fieldId, value };
}

function inList(fieldId: string, values: string[]): JsonObject {
  return { op: 'in', field: fieldId, values };
}

function band(id: string, minYears: number, maxYears: number, extra: JsonObject = {}): JsonObject {
  return { id, minYears, maxYears, ...extra };
}

const SERVICE = {
  minService: { years: 3, months: 0, days: 0 },
  minAgeAfterService: 18,
  serviceFields: { years: 'service_years', months: 'service_months', days: 'service_days' },
};

const SERVICE_SHOWN = inList('sub_category', ['Y', 'E', 'H', 'C', 'V']);

function serviceField(id: string, en: string, bn: string, max: number): JsonObject {
  return field(id, 'reservation', 'number', text(en, bn), true, {
    min: 0,
    max,
    decimals: 0,
    showIf: SERVICE_SHOWN,
  });
}

/** The sample configuration S1 of the test cases. */
const S1_VALUE: JsonObject = {
  schemaVersion: 1,
  version: 'S1-v1',
  form: {
    sections: [
      { id: 'personal', title: text('Personal details', 'ব্যক্তিগত তথ্য') },
      { id: 'reservation', title: text('Reservation', 'সংরক্ষণ') },
      { id: 'other', title: text('Other details', 'অন্যান্য তথ্য') },
      { id: 'education', title: text('Education', 'শিক্ষাগত যোগ্যতা') },
      { id: 'contact', title: text('Contact', 'যোগাযোগ') },
    ],
    fields: [
      field('full_name', 'personal', 'text', text('Full name', 'পূর্ণ নাম'), true, {
        maxLength: 45,
        format: 'name_en',
      }),
      field('name_bn', 'personal', 'text', text('Name in Bengali', 'বাংলায় নাম'), false, {
        maxLength: 45,
        format: 'name_bn',
      }),
      field('birth_date', 'personal', 'date', text('Date of birth', 'জন্ম তারিখ'), true),
      field('gender', 'personal', 'pick_list', text('Gender', 'লিঙ্গ'), true, {
        options: [
          option('M', 'Male', 'পুরুষ'),
          option('F', 'Female', 'মহিলা'),
          option('T', 'Third gender', 'তৃতীয় লিঙ্গ'),
        ],
      }),
      field(
        'marital_status',
        'personal',
        'pick_list',
        text('Marital status', 'বৈবাহিক অবস্থা'),
        true,
        {
          options: [option('U', 'Unmarried', 'অবিবাহিত'), option('M', 'Married', 'বিবাহিত')],
        },
      ),
      field('husband_name', 'personal', 'text', text("Husband's name", 'স্বামীর নাম'), true, {
        maxLength: 45,
        format: 'name_en',
        showIf: { op: 'all', of: [eq('gender', 'F'), eq('marital_status', 'M')] },
      }),
      field(
        'domicile_state',
        'reservation',
        'pick_list',
        text('Domicile state', 'আবাসিক রাজ্য'),
        true,
        {
          options: [
            option('WB', 'West Bengal', 'পশ্চিমবঙ্গ'),
            option('OT', 'Other state', 'অন্য রাজ্য'),
          ],
        },
      ),
      field('category', 'reservation', 'pick_list', text('Category', 'শ্রেণি'), true, {
        options: [
          option('UR', 'General', 'সাধারণ'),
          option('SC', 'Scheduled caste', 'তফসিলি জাতি'),
          option('ST', 'Scheduled tribe', 'তফসিলি উপজাতি'),
          option('OBC-A', 'Other backward class A', 'অনগ্রসর শ্রেণি এ'),
          option('OBC-B', 'Other backward class B', 'অনগ্রসর শ্রেণি বি'),
        ],
      }),
      field(
        'ews',
        'reservation',
        'yes_no',
        text('Economically weaker section', 'অর্থনৈতিকভাবে দুর্বল শ্রেণি'),
        true,
        { showIf: { op: 'all', of: [eq('category', 'UR'), eq('domicile_state', 'WB')] } },
      ),
      field('sub_category', 'reservation', 'pick_list', text('Sub-category', 'উপ-শ্রেণি'), true, {
        options: [
          option('N', 'Not applicable', 'প্রযোজ্য নয়'),
          option('Y', 'Ex-serviceman, first group', 'প্রাক্তন সৈনিক, প্রথম দল'),
          option('E', 'Ex-serviceman, second group', 'প্রাক্তন সৈনিক, দ্বিতীয় দল'),
          option('H', 'Home guard', 'হোম গার্ড'),
          option('C', 'Civil volunteer', 'সিভিক ভলান্টিয়ার'),
          option('V', 'Village police', 'গ্রাম পুলিশ'),
        ],
      }),
      field(
        'departmental',
        'reservation',
        'yes_no',
        text('Departmental candidate', 'বিভাগীয় প্রার্থী'),
        true,
      ),
      serviceField('service_years', 'Service, years', 'চাকরির বছর', 40),
      serviceField('service_months', 'Service, months', 'চাকরির মাস', 11),
      serviceField('service_days', 'Service, days', 'চাকরির দিন', 29),
      field('religion', 'other', 'pick_list', text('Religion', 'ধর্ম'), true, {
        options: [
          option('R01', 'Hinduism', 'হিন্দু'),
          option('R02', 'Islam', 'ইসলাম'),
          option('R03', 'Christianity', 'খ্রিস্টান'),
          option('R04', 'Buddhism', 'বৌদ্ধ'),
          option('R05', 'Jainism', 'জৈন'),
          option('R06', 'Sikhism', 'শিখ'),
          option('R07', 'Other', 'অন্যান্য'),
          option('R08', 'Prefer not to say', 'বলতে চাই না'),
        ],
      }),
      field(
        'criminal_case',
        'other',
        'yes_no',
        text('Criminal case pending', 'ফৌজদারি মামলা চলছে'),
        true,
      ),
      field('criminal_case_details', 'other', 'text', text('Case details', 'মামলার বিবরণ'), true, {
        maxLength: 500,
        showIf: { op: 'is_true', field: 'criminal_case' },
      }),
      field(
        'class_x_year',
        'education',
        'number',
        text('Class X pass year', 'মাধ্যমিক পাসের বছর'),
        true,
        {
          min: 1950,
          max: 2030,
          decimals: 0,
        },
      ),
      field(
        'hs_year',
        'education',
        'number',
        text('Higher secondary pass year', 'উচ্চ মাধ্যমিক পাসের বছর'),
        false,
        { min: 1950, max: 2030, decimals: 0 },
      ),
      field(
        'class_x_percent',
        'education',
        'number',
        text('Class X marks (percent)', 'মাধ্যমিকের নম্বর (শতাংশ)'),
        true,
        { min: 0, max: 100, decimals: 2 },
      ),
      field(
        'msp',
        'education',
        'yes_no',
        text('Served in the military', 'সামরিক বাহিনীতে কাজ করেছেন'),
        true,
      ),
      field('msp_from', 'education', 'date', text('Service from', 'চাকরি শুরুর তারিখ'), true, {
        showIf: { op: 'is_true', field: 'msp' },
      }),
      field('msp_to', 'education', 'date', text('Service to', 'চাকরি শেষের তারিখ'), true, {
        showIf: { op: 'is_true', field: 'msp' },
      }),
      field('mobile', 'contact', 'text', text('Mobile number', 'মোবাইল নম্বর'), true, {
        maxLength: 20,
        format: 'mobile_in',
        help: text('Ten digits, no country code.', 'দশ সংখ্যার নম্বর, দেশের কোড ছাড়া।'),
      }),
    ],
    crossFieldRules: [
      { id: 'hs_after_x', left: 'hs_year', op: 'gte', right: 'class_x_year', offset: 2 },
      { id: 'msp_order', left: 'msp_to', op: 'gt', right: 'msp_from' },
    ],
  },
  eligibility: {
    rules: [
      {
        id: 'domicile_category',
        kind: 'condition',
        when: eq('domicile_state', 'OT'),
        check: inList('category', ['UR']),
      },
      {
        id: 'min_percent',
        kind: 'condition',
        check: { op: 'gte', field: 'class_x_percent', value: 35 },
      },
    ],
  },
  age: {
    birthDateField: 'birth_date',
    referenceDate: '2024-01-01',
    bands: [
      band('ex_ye', 18, 40, { when: inList('sub_category', ['Y', 'E']) }),
      band('ex_hv', 18, 40, { when: inList('sub_category', ['H', 'V']), ...SERVICE }),
      band('cv', 18, 35, { when: eq('sub_category', 'C'), ...SERVICE }),
      band('dept', 18, 35, { when: { op: 'is_true', field: 'departmental' } }),
      band('ur_t', 18, 33, { when: { op: 'all', of: [eq('category', 'UR'), eq('gender', 'T')] } }),
      band('ur', 18, 30, { when: eq('category', 'UR') }),
      band('obc', 18, 33, { when: inList('category', ['OBC-A', 'OBC-B']) }),
      band('scst_t', 18, 38, {
        when: { op: 'all', of: [inList('category', ['SC', 'ST']), eq('gender', 'T')] },
      }),
      band('scst', 18, 35, { when: inList('category', ['SC', 'ST']) }),
    ],
  },
  fee: {
    rows: [
      {
        id: 'F1',
        when: inList('category', ['SC', 'ST']),
        applicationFee: 0,
        processingCharge: 3000,
        channels: { online: 0, esahaj: 3000 },
      },
      {
        id: 'F2',
        when: inList('category', ['UR', 'OBC-A', 'OBC-B']),
        applicationFee: 12000,
        processingCharge: 3000,
        channels: { online: 0, esahaj: 3000 },
      },
    ],
  },
  documents: [
    {
      id: 'caste_cert',
      label: text('Caste certificate', 'জাতি শংসাপত্র'),
      requiredIf: inList('category', ['SC', 'ST', 'OBC-A', 'OBC-B']),
    },
    {
      id: 'ews_cert',
      label: text('EWS certificate', 'অর্থনৈতিকভাবে দুর্বল শ্রেণির শংসাপত্র'),
      requiredIf: { op: 'is_true', field: 'ews' },
    },
    {
      id: 'discharge_cert',
      label: text('Discharge certificate', 'ডিসচার্জ শংসাপত্র'),
      requiredIf: inList('sub_category', ['Y', 'E']),
    },
    {
      id: 'service_cert',
      label: text('Service certificate', 'চাকরির শংসাপত্র'),
      requiredIf: inList('sub_category', ['H', 'C', 'V']),
    },
  ],
};

/** The text of S1. Each test makes a new deep copy with `JSON.parse`. */
export const S1_TEXT: string = JSON.stringify(S1_VALUE);

/** The 24 field ids of S1, in order. */
export const S1_FIELD_IDS: string[] = (S1_VALUE.form as { fields: { id: string }[] }).fields.map(
  (f) => f.id,
);

/** A new deep copy of S1. The function `change` can edit the copy. */
export function s1(change?: (config: JsonObject) => void): JsonObject {
  const config = JSON.parse(S1_TEXT) as JsonObject;
  change?.(config);
  return config;
}

/** The sample candidate C1 of the test cases (16 keys). */
export const C1: Record<string, string | number | boolean> = {
  full_name: 'Rahim Sheikh',
  birth_date: '2000-06-15',
  gender: 'M',
  marital_status: 'U',
  domicile_state: 'WB',
  category: 'UR',
  ews: false,
  sub_category: 'N',
  departmental: false,
  religion: 'R01',
  criminal_case: false,
  class_x_year: 2016,
  hs_year: 2018,
  class_x_percent: 62.5,
  msp: false,
  mobile: '9876543210',
};

/** A copy of C1 with `changes`, and without the keys in `without`. */
export function c1(changes: Record<string, unknown> = {}, without: string[] = []): JsonObject {
  const values = { ...C1, ...changes } as JsonObject;
  return Object.fromEntries(Object.entries(values).filter(([key]) => !without.includes(key)));
}

/** The expected full result of (S1, C1), written by hand. */
export const R1 = {
  configVersion: 'S1-v1',
  valuesUsed: C1,
  visibleFields: [
    'full_name',
    'name_bn',
    'birth_date',
    'gender',
    'marital_status',
    'domicile_state',
    'category',
    'ews',
    'sub_category',
    'departmental',
    'religion',
    'criminal_case',
    'class_x_year',
    'hs_year',
    'class_x_percent',
    'msp',
    'mobile',
  ],
  requiredFields: [
    'full_name',
    'birth_date',
    'gender',
    'marital_status',
    'domicile_state',
    'category',
    'ews',
    'sub_category',
    'departmental',
    'religion',
    'criminal_case',
    'class_x_year',
    'class_x_percent',
    'msp',
    'mobile',
  ],
  fieldErrors: [],
  eligibility: {
    overall: 'eligible',
    rules: [
      {
        ruleId: 'age',
        bandId: 'ur',
        outcome: 'meets',
        value: '2000-06-15',
        limits: { bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2006-01-01' },
      },
      { ruleId: 'min_percent', outcome: 'meets', value: 62.5, limits: { min: 35 } },
    ],
  },
  fee: {
    ok: true,
    rowId: 'F2',
    applicationFee: 12000,
    processingCharge: 3000,
    channels: [
      { channel: 'online', charge: 0, total: 15000 },
      { channel: 'esahaj', charge: 3000, total: 18000 },
    ],
  },
  requiredDocuments: [],
};

/** A small configuration: 1 section `main`, the given fields, 1 fee row. */
export function smallConfig(fields: JsonObject[], extra: JsonObject = {}): JsonObject {
  return {
    schemaVersion: 1,
    version: 'small-v1',
    form: {
      sections: [{ id: 'main', title: text('Main', 'মূল') }],
      fields,
      crossFieldRules: [],
    },
    eligibility: { rules: [] },
    fee: {
      rows: [{ id: 'F0', applicationFee: 0, processingCharge: 0, channels: { online: 0 } }],
    },
    documents: [],
    ...extra,
  };
}

/** `count` optional text fields `f0`, `f1`, ... in the section `main`. */
export function textFields(count: number): JsonObject[] {
  const fields: JsonObject[] = [];
  for (let index = 0; index < count; index += 1) {
    fields.push(
      field(`f${String(index)}`, 'main', 'text', text('Text', 'লেখা'), false, { maxLength: 10 }),
    );
  }
  return fields;
}

/** Calls `parseRuleConfig` and fails the test when the result is not ok. */
export function parsed(input: unknown): RuleConfig {
  const result = parseRuleConfig(input);
  if (!result.ok) {
    expect.fail(`parseRuleConfig failed: ${JSON.stringify(result.errors)}`);
  }
  return result.config;
}

/** `depth` nodes `not` around `leaf`. A loop, not a recursion. */
export function chainOfNot(depth: number, leaf: JsonObject): JsonObject {
  let node = leaf;
  for (let level = 0; level < depth; level += 1) {
    node = { op: 'not', of: node };
  }
  return node;
}

/** The array at `key` of `parent`. */
export function listOf(parent: JsonObject, key: string): JsonObject[] {
  const value = parent[key];
  if (!Array.isArray(value)) {
    throw new Error(`no list at ${key}`);
  }
  return value as JsonObject[];
}

/** The object at `key` of `parent`. */
export function objectOf(parent: JsonObject, key: string): JsonObject {
  const value = parent[key];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`no object at ${key}`);
  }
  return value;
}

/** The field with this id. */
export function fieldOf(config: JsonObject, id: string): JsonObject {
  const found = listOf(objectOf(config, 'form'), 'fields').find((f) => f.id === id);
  if (found === undefined) {
    throw new Error(`no field ${id}`);
  }
  return found;
}

/** The age band with this id. */
export function bandOf(config: JsonObject, id: string): JsonObject {
  const found = listOf(objectOf(config, 'age'), 'bands').find((b) => b.id === id);
  if (found === undefined) {
    throw new Error(`no band ${id}`);
  }
  return found;
}

/** The fee row with this id. */
export function rowOf(config: JsonObject, id: string): JsonObject {
  const found = listOf(objectOf(config, 'fee'), 'rows').find((r) => r.id === id);
  if (found === undefined) {
    throw new Error(`no fee row ${id}`);
  }
  return found;
}

export { text as localText, option as optionOf, field as fieldConfig };
