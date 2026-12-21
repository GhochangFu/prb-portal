// The check of the application form in the browser and on the server (R1-14, TC-R1-14-53): both
// come from 1 export of @prb/application; the portal has no copy of the rules.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { profileFormValues } from '@prb/application';
import { checkSection, formRulesOf, type FormModel } from '@prb/application/form';
import { loadDriveConfigText } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { driveFile } from './apply-fixtures.js';

type Values = Record<string, unknown>;

interface Candidate {
  dob: string;
  gender: string;
  category: string;
  state: string;
}

const P1: Candidate = { dob: '1995-06-15', gender: 'male', category: 'UR', state: 'IN-WB' };
const P4: Candidate = { dob: '1998-06-15', gender: 'male', category: 'UR', state: 'IN-WB' };
const P6: Candidate = { dob: '1991-01-01', gender: 'transgender', category: 'UR', state: 'IN-WB' };

const SVC_N = { service_group: 'N', nco: false, msp: false };
function SVC_H(y: unknown, m: unknown, d: unknown): Values {
  return {
    service_group: 'H',
    service_years: y,
    service_months: m,
    service_days: d,
    nco: false,
    msp: false,
  };
}
const EDU_W = { class_x_year: 2011, hs_passed: true, hs_year: 2013, graduation_year: 2016 };
const MSP = { service_group: 'N', nco: false, msp: true };

function without(values: Values, key: string): Values {
  return Object.fromEntries(Object.entries(values).filter(([name]) => name !== key));
}

// A body of TC-R1-14-18 to TC-R1-14-27 and the fieldId and code of each item of its answer.
interface Body {
  name: string;
  code?: string;
  candidate?: Candidate;
  section: string;
  values: Values;
  expected: [string, string][];
}

const req = (...ids: string[]): [string, string][] => ids.map((id) => [id, 'required']);

const BODIES: Body[] = [
  { name: '18 (a)', section: 'personal', values: {}, expected: [] },
  {
    name: '18 (b)',
    candidate: P6,
    section: 'personal',
    values: {},
    expected: req('tg_declaration'),
  },
  {
    name: '18 (c)',
    candidate: P6,
    section: 'personal',
    values: { tg_declaration: true },
    expected: [],
  },
  { name: '18 (d)', section: 'personal', values: { tg_declaration: true }, expected: [] },
  ...(
    [
      ['category', 'C'],
      ['birth_date', '2000-01-01'],
      ['gender', 'F'],
      ['domicile_state', '10'],
      ['ews', true],
      ['category', 'G'],
    ] as const
  ).map(([key, value]) => ({
    name: `19 ${key} ${String(value)}`,
    section: 'personal',
    values: { [key]: value },
    expected: [[key, 'from_profile']] as [string, string][],
  })),
  {
    name: '20 (a)',
    section: 'service',
    values: { service_group: 'H' },
    expected: req('service_years', 'service_months', 'service_days', 'nco', 'msp'),
  },
  { name: '20 (b)', section: 'service', values: {}, expected: req('service_group', 'nco', 'msp') },
  {
    name: '20 (c)',
    section: 'service',
    values: { service_group: 'N', nco: null, msp: false },
    expected: req('nco'),
  },
  { name: '21 (a)', section: 'service', values: SVC_H(0, 0, 0), expected: [] },
  { name: '21 (b)', section: 'service', values: SVC_H(40, 11, 29), expected: [] },
  {
    name: '21 (c)',
    section: 'service',
    values: SVC_H(-1, 0, 0),
    expected: [['service_years', 'below_min']],
  },
  {
    name: '21 (d)',
    section: 'service',
    values: SVC_H(41, 0, 0),
    expected: [['service_years', 'above_max']],
  },
  {
    name: '21 (e)',
    section: 'service',
    values: SVC_H(3.5, 0, 0),
    expected: [['service_years', 'too_many_decimals']],
  },
  {
    name: '21 (f)',
    section: 'service',
    values: SVC_H('3', 0, 0),
    expected: [['service_years', 'wrong_type']],
  },
  {
    name: '21 (g)',
    section: 'service',
    values: SVC_H(3, 12, 0),
    expected: [['service_months', 'above_max']],
  },
  {
    name: '21 (h)',
    section: 'service',
    values: SVC_H(3, 0, 30),
    expected: [['service_days', 'above_max']],
  },
  {
    name: '21 (i)',
    section: 'service',
    values: SVC_H(null, 0, 0),
    expected: [['service_years', 'required']],
  },
  {
    name: '21 (j)',
    section: 'service',
    values: SVC_H(3, -1, 0),
    expected: [['service_months', 'below_min']],
  },
  { name: '22 (a)', section: 'education', values: EDU_W, expected: [] },
  { name: '22 (b)', section: 'education', values: { ...EDU_W, class_x_year: 1970 }, expected: [] },
  {
    name: '22 (c)',
    section: 'education',
    values: { ...EDU_W, class_x_year: 1969 },
    expected: [['class_x_year', 'below_min']],
  },
  { name: '22 (d)', section: 'education', values: { ...EDU_W, class_x_year: 2023 }, expected: [] },
  {
    name: '22 (e)',
    section: 'education',
    values: { ...EDU_W, class_x_year: 2024 },
    expected: [['class_x_year', 'above_max']],
  },
  { name: '22 (f)', section: 'education', values: { ...EDU_W, hs_year: 2024 }, expected: [] },
  {
    name: '22 (g)',
    section: 'education',
    values: { ...EDU_W, hs_year: 2025 },
    expected: [['hs_year', 'above_max']],
  },
  {
    name: '22 (h)',
    section: 'education',
    values: without(EDU_W, 'graduation_year'),
    expected: [],
  },
  {
    name: '22 (i)',
    section: 'education',
    values: without(EDU_W, 'hs_year'),
    expected: req('hs_year'),
  },
  {
    name: '22 (j)',
    section: 'education',
    values: { ...EDU_W, class_x_year: 2023, hs_year: 2013 },
    expected: [],
  },
  ...['X', 'n', '', 'None'].map((code) => ({
    name: `23 (a) ${code}`,
    section: 'service',
    values: { service_group: code, nco: false, msp: false },
    expected: [['service_group', 'not_in_list']] as [string, string][],
  })),
  {
    name: '23 (a) 1',
    section: 'service',
    values: { service_group: 1, nco: false, msp: false },
    expected: [['service_group', 'wrong_type']],
  },
  {
    name: '23 (b)',
    section: 'service',
    values: { service_group: 'V', nco: false, msp: false },
    expected: req('service_years', 'service_months', 'service_days'),
  },
  {
    name: '23 (c)',
    code: 'kp_cons_2024',
    section: 'service',
    values: { service_group: 'V', nco: false, msp: false },
    expected: [['service_group', 'not_in_list']],
  },
  ...['SGT', 'ALL3'].map((option) => ({
    name: `23 (d) ${option}`,
    code: 'wbp_si_2024',
    section: 'post',
    values: { paper_language: 'BN', post_option: option },
    expected: [['post_option', 'not_in_list']] as [string, string][],
  })),
  {
    name: '23 (d) BOTH',
    code: 'wbp_si_2024',
    section: 'post',
    values: { paper_language: 'BN', post_option: 'BOTH' },
    expected: [],
  },
  {
    name: '23 (e)',
    code: 'wbp_si_2024',
    section: 'post',
    values: { paper_language: 'bn', post_option: 'UB' },
    expected: [['paper_language', 'not_in_list']],
  },
  ...['"true"', '1', '"yes"'].map((text) => ({
    name: `24 ${text}`,
    section: 'service',
    values: { service_group: 'N', msp: false, nco: JSON.parse(text) as unknown },
    expected: [['nco', 'wrong_type']] as [string, string][],
  })),
  { name: '24 true', section: 'service', values: { ...SVC_N, nco: true }, expected: [] },
  {
    name: '25 (a)',
    section: 'service',
    values: { ...MSP, msp_from: '2021-06-01', msp_to: '2023-06-01' },
    expected: [],
  },
  {
    name: '25 (b)',
    section: 'service',
    values: { ...MSP, msp_from: '2021-02-30', msp_to: '2023-06-01' },
    expected: [['msp_from', 'invalid_date']],
  },
  {
    name: '25 (c)',
    section: 'service',
    values: { ...MSP, msp_from: '2021-1-5', msp_to: '2023-06-01' },
    expected: [['msp_from', 'wrong_type']],
  },
  {
    name: '25 (d)',
    section: 'service',
    values: { ...MSP, msp_from: '01-06-2021', msp_to: '2023-06-01' },
    expected: [['msp_from', 'wrong_type']],
  },
  {
    name: '25 (e)',
    section: 'service',
    values: { ...MSP, msp_from: '2021-06-01', msp_to: '2021-06-01' },
    expected: [['msp_to', 'cross_field']],
  },
  {
    name: '25 (f)',
    section: 'service',
    values: { ...MSP, msp_from: '2021-06-01', msp_to: '2021-06-02' },
    expected: [],
  },
  {
    name: '25 (g)',
    section: 'service',
    values: { ...MSP, msp_to: '2023-06-01' },
    expected: req('msp_from'),
  },
  ...(
    [
      ['(a)', 2010, 2012, 2014, []],
      ['(b)', 2010, 2011, 2014, [['hs_year', 'cross_field']]],
      ['(c)', 2010, 2012, 2013, [['graduation_year', 'cross_field']]],
      [
        '(d)',
        2010,
        2011,
        2012,
        [
          ['hs_year', 'cross_field'],
          ['graduation_year', 'cross_field'],
        ],
      ],
    ] as [string, number, number, number, [string, string][]][]
  ).map(([name, x, h, g, expected]) => ({
    name: `26 ${name}`,
    code: 'wbp_si_2024',
    candidate: P4,
    section: 'education',
    values: { class_x_year: x, hs_year: h, graduation_year: g },
    expected,
  })),
  {
    name: '26 (e)',
    code: 'wbp_si_2024',
    candidate: P4,
    section: 'education',
    values: { class_x_year: 2010, hs_year: 2012 },
    expected: req('graduation_year'),
  },
];

// The bodies of TC-R1-14-27, saved one after the other.
const SEQUENCE: [string, Values][] = [
  ['service', { ...SVC_N, service_years: 5, service_months: 0, service_days: 0 }],
  ['service', SVC_H(3, 0, 0)],
  ['service', SVC_N],
  ['education', { class_x_year: 2011, hs_passed: false, hs_year: 2013, graduation_year: 2016 }],
  ['service', { ...SVC_N, msp_from: '2021-06-01' }],
];

function serverRules(code: string) {
  const loaded = loadDriveConfigText(JSON.stringify(driveFile(code)));
  if (!loaded.ok) throw new Error(`the drive ${code} does not load`);
  return loaded.rules;
}

// The rules of the browser: the form of the answer of the API (a JSON copy) with formRulesOf.
function browserRules(code: string) {
  return formRulesOf(JSON.parse(JSON.stringify(driveFile(code).rules.form)) as FormModel);
}

function profileOf(code: string, candidate: Candidate) {
  return profileFormValues(
    {
      dateOfBirth: candidate.dob,
      gender: candidate.gender,
      category: candidate.category,
      permanentStateCode: candidate.state,
      permanentDistrictCode: null,
      permanentSubdivisionCode: null,
    },
    serverRules(code),
  );
}

function pairs(issues: readonly { fieldId: string; code: string }[]): [string, string][] {
  return issues.map((item) => [item.fieldId, item.code]);
}

describe('the check in the browser and on the server', () => {
  it.each(BODIES)(
    'TC-R1-14-53 TC-R1-14-$name: the browser check and the server check give the issues of the API',
    ({ code = 'wbp_cons_2024', candidate = P1, section, values, expected }) => {
      const profile = profileOf(code, candidate);
      const stored = { ...profile.values };
      const server = checkSection(serverRules(code), section, values, stored, profile);
      const browser = checkSection(browserRules(code), section, values, stored, profile);
      expect(pairs(server.issues)).toStrictEqual(expected);
      expect(pairs(browser.issues)).toStrictEqual(expected);
      expect(browser.issues).toStrictEqual(server.issues);
    },
  );

  it('TC-R1-14-53 TC-R1-14-27: the bodies one after the other give the same result', () => {
    const profile = profileOf('wbp_cons_2024', P1);
    let serverStored: Record<string, unknown> = { ...profile.values };
    let browserStored: Record<string, unknown> = { ...profile.values };
    for (const [section, values] of SEQUENCE) {
      const server = checkSection(
        serverRules('wbp_cons_2024'),
        section,
        values,
        serverStored,
        profile,
      );
      const browser = checkSection(
        browserRules('wbp_cons_2024'),
        section,
        values,
        browserStored,
        profile,
      );
      expect(server.issues).toStrictEqual([]);
      expect(browser.issues).toStrictEqual([]);
      expect(browser.stored).toStrictEqual(server.stored);
      expect(browser.result.visibleFields).toStrictEqual(server.result.visibleFields);
      serverStored = server.stored;
      browserStored = browser.stored;
    }
    expect(serverStored).not.toHaveProperty('service_years');
    expect(serverStored).not.toHaveProperty('msp_from');
    expect(serverStored).not.toHaveProperty('hs_year');
  });

  it('TC-R1-14-53 (sources) the form imports checkSection from @prb/application/form; no other file of the portal has the range codes', () => {
    const root = process.cwd();
    const save = readFileSync(join(root, 'components/apply/useDraftSave.ts'), 'utf8');
    expect(save).toMatch(/import \{[^}]*\bcheckSection\b[^}]*\} from '@prb\/application\/form'/);
    const files = ['app', 'components', 'lib'].flatMap((dir) =>
      readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
        .map((entry) => join(entry.parentPath, entry.name)),
    );
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      if (file.endsWith(join('components', 'apply', 'messages.ts'))) continue;
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toContain('below_min');
      expect(text, file).not.toContain('above_max');
    }
  });
});
