import { readFileSync } from 'node:fs';
import { loadDriveConfig, loadDriveConfigText } from '@prb/drives';
import type { DriveFacts } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import type { ProfileFormValues } from '../../src/types.js';
import type { DraftProfile } from '../../src/view-types.js';

/** The folder `drives/` of the repository. */
const DRIVES_ROOT = new URL('../../../../drives/', import.meta.url);

/** The 4 drives of the repository. */
export const DRIVE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;

/** A loaded drive configuration. */
export interface LoadedDrive {
  facts: DriveFacts;
  rules: RuleConfig;
}

/** A JSON object of a test copy. */
export interface JsonObject {
  [key: string]: unknown;
}

function fileText(code: string, version: number): string {
  return readFileSync(new URL(`${code}/v${String(version)}.json`, DRIVES_ROOT), 'utf8');
}

function ok(result: ReturnType<typeof loadDriveConfigText>): LoadedDrive {
  if (!result.ok) {
    throw new Error(`the drive does not load: ${JSON.stringify(result.errors)}`);
  }
  return { facts: result.facts, rules: result.rules };
}

/** The drive `drives/<code>/v<version>.json` of the repository, loaded. */
export function repoDrive(code: string, version = 1): LoadedDrive {
  const file = `${code}/v${String(version)}.json`;
  const bytes = new Uint8Array(readFileSync(new URL(file, DRIVES_ROOT)));
  return ok(loadDriveConfig(bytes, `drives/${file}`));
}

/** A changed copy of a drive of the repository (`v<version>.json`), loaded. */
export function editedDrive(
  code: string,
  edit: (config: JsonObject) => void,
  version = 1,
): LoadedDrive {
  const config = JSON.parse(fileText(code, version)) as JsonObject;
  edit(config);
  return ok(loadDriveConfigText(JSON.stringify(config)));
}

/** The `rules` object of a JSON copy. */
export function rulesOf(config: JsonObject): JsonObject {
  return config.rules as JsonObject;
}

interface FormJson {
  sections: JsonObject[];
  fields: JsonObject[];
}

function formOf(config: JsonObject): FormJson {
  return rulesOf(config).form as FormJson;
}

/** Gives a copy a new drive code (and the rule version that goes with it). */
export function renamed(config: JsonObject, code: string): void {
  config.driveCode = code;
  rulesOf(config).version = `${code}.v1`;
}

/** Takes the code out of the values of each condition on the field (a leaf `in` or `not_in`). */
function dropValue(node: unknown, field: string, code: string): void {
  if (Array.isArray(node)) {
    node.forEach((part) => {
      dropValue(part, field, code);
    });
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const entry = node as { field?: unknown; values?: unknown };
  if (entry.field === field && Array.isArray(entry.values)) {
    entry.values = (entry.values as unknown[]).filter((value) => value !== code);
  }
  Object.values(node).forEach((value) => {
    dropValue(value, field, code);
  });
}

/** A past drive shape: the option code leaves the pick-list and each condition on the field. */
export function withoutOption(config: JsonObject, field: string, code: string): void {
  const pickList = formOf(config).fields.find((entry) => entry.id === field) as {
    options: { code: string }[];
  };
  pickList.options = pickList.options.filter((option) => option.code !== code);
  const rules = rulesOf(config);
  dropValue([rules.eligibility, rules.age, rules.fee, rules.documents], field, code);
}

/**
 * `t_text_2024` of the test-case file: `wbp_cons_2024` with a 4th section `other` that has 2 text
 * fields.
 */
export function textDrive(): LoadedDrive {
  return editedDrive('wbp_cons_2024', (config) => {
    renamed(config, 't_text_2024');
    const form = formOf(config);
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
  });
}

/** The 4 documents of `t_docs_2024` (as `apps/api/test/files-world.ts`). */
export const DOCS = [
  { id: 'madhyamik_admit', label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' } },
  {
    id: 'caste_cert',
    label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
    requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
  },
  {
    id: 'msp_cert',
    label: { en: 'MSP certificate', bn: 'এমএসপি শংসাপত্র' },
    requiredIf: { op: 'is_true', field: 'msp' },
  },
  {
    id: 'exsm_cert',
    label: { en: 'Ex-serviceman discharge certificate', bn: 'প্রাক্তন সেনাকর্মীর ডিসচার্জ শংসাপত্র' },
    requiredIf: { op: 'eq', field: 'service_group', value: 'E' },
    contentTypes: ['application/pdf', 'image/jpeg'],
    minKb: 50,
    maxKb: 500,
  },
];

/** `t_docs_2024` of the test-case file: `wbp_cons_2024` with the 4 documents and no `uploads` key. */
export function docsDrive(): LoadedDrive {
  return editedDrive('wbp_cons_2024', (config) => {
    renamed(config, 't_docs_2024');
    rulesOf(config).documents = JSON.parse(JSON.stringify(DOCS)) as unknown;
  });
}

interface FeeRowJson {
  id: string;
  applicationFee: number;
  processingCharge: number;
  channels: Record<string, number>;
}

/** The fee rows of a JSON copy. */
function feeRowsOf(config: JsonObject): FeeRowJson[] {
  return (rulesOf(config).fee as { rows: FeeRowJson[] }).rows;
}

/** A fee row with an online total of 0 (channels.esahaj stays). */
function zeroFee(row: FeeRowJson): void {
  row.applicationFee = 0;
  row.processingCharge = 0;
  row.channels.online = 0;
}

/** `t_nofee_2024` (R1-69): wbp_cons_2024 with applicationFee 0, processingCharge 0, channels.online 0 in each fee row. */
export function noFeeDrive(): LoadedDrive {
  return editedDrive('wbp_cons_2024', (config) => {
    renamed(config, 't_nofee_2024');
    feeRowsOf(config).forEach(zeroFee);
  });
}

/** `t_mixfee_2024` (R1-69): as noFeeDrive, but the row fee_full is not changed. */
export function mixFeeDrive(): LoadedDrive {
  return editedDrive('wbp_cons_2024', (config) => {
    renamed(config, 't_mixfee_2024');
    feeRowsOf(config)
      .filter((row) => row.id !== 'fee_full')
      .forEach(zeroFee);
  });
}

/** The edit window of `D_E` (R1-22 test-case file), with `CC`. */
export const EDIT_WINDOW = {
  opensAt: '2024-04-08T00:00:00+05:30',
  closesAt: '2024-04-14T23:59:59+05:30',
  maxEdits: 1,
  fields: ['category', 'service_years', 'class_x_year', 'govt_organisation'],
  categoryChanges: [
    { from: 'G', to: ['O', 'C', 'T'] },
    { from: 'O', to: ['G', 'C', 'T'] },
  ],
};

/**
 * `t_edit_2024` (R1-22): a copy of `wbp_cons_2024` v2 with each fee row at an online total of 0 and
 * the edit window of `D_E` with `CC`.
 */
export function editDrive(): LoadedDrive {
  return editedDrive(
    'wbp_cons_2024',
    (config) => {
      renamed(config, 't_edit_2024');
      config.version = 1;
      feeRowsOf(config).forEach(zeroFee);
      config.editWindow = JSON.parse(JSON.stringify(EDIT_WINDOW)) as unknown;
    },
    2,
  );
}

/**
 * `t_edit_doc_2024` (R1-22 owner review Q12): as editDrive, with 2 documents: `madhyamik_admit`
 * (always) and `caste_cert` (required for the categories C, T and O, as `t_docs_2024`).
 */
export function documentEditDrive(): LoadedDrive {
  return editedDrive(
    'wbp_cons_2024',
    (config) => {
      renamed(config, 't_edit_doc_2024');
      config.version = 1;
      feeRowsOf(config).forEach(zeroFee);
      config.editWindow = JSON.parse(JSON.stringify(EDIT_WINDOW)) as unknown;
      rulesOf(config).documents = [
        { id: 'madhyamik_admit', label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' } },
        {
          id: 'caste_cert',
          label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
          requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
        },
      ];
    },
    2,
  );
}

/**
 * `t_edit_cross_2024` (R1-22 gate finding): as editDrive, but `govt_organisation` (required,
 * showIf `govt_employed`) is in the section `service`, and `govt_employed` (section `personal`) is
 * editable too. An edit of `govt_employed` makes a required field of another section visible.
 */
export function crossSectionEditDrive(): LoadedDrive {
  return editedDrive(
    'wbp_cons_2024',
    (config) => {
      renamed(config, 't_edit_cross_2024');
      config.version = 1;
      feeRowsOf(config).forEach(zeroFee);
      const field = formOf(config).fields.find((entry) => entry.id === 'govt_organisation') as {
        section: string;
      };
      field.section = 'service';
      config.editWindow = { ...EDIT_WINDOW, fields: [...EDIT_WINDOW.fields, 'govt_employed'] };
    },
    2,
  );
}

interface BandJson {
  id: string;
  when?: unknown;
  minYears: number;
  maxYears: number;
}

/**
 * `t_obc_split_2024` of the test-case file: `wbp_cons_2024` with no option `O`, the band `abo_mf`
 * for `A` only (18 to 33) and a new band `b_mf` for `B` (18 to 31) after it.
 */
export function obcSplitDrive(): LoadedDrive {
  return editedDrive('wbp_cons_2024', (config) => {
    renamed(config, 't_obc_split_2024');
    withoutOption(config, 'category', 'O');
    const bands = (rulesOf(config).age as { bands: BandJson[] }).bands;
    const index = bands.findIndex((band) => band.id === 'abo_mf');
    const mf = { op: 'in', field: 'gender', values: ['M', 'F'] };
    bands[index] = {
      id: 'abo_mf',
      when: { op: 'all', of: [{ op: 'in', field: 'category', values: ['A'] }, mf] },
      minYears: 18,
      maxYears: 33,
    };
    bands.splice(index + 1, 0, {
      id: 'b_mf',
      when: { op: 'all', of: [{ op: 'in', field: 'category', values: ['B'] }, mf] },
      minYears: 18,
      maxYears: 31,
    });
  });
}

/** The 5 profile fields of the drive files, in the key order of driveValuesOf. */
export const PROFILE_KEYS = ['birth_date', 'gender', 'category', 'domicile_state', 'ews'];

/** The profile values of a candidate (male, UR, West Bengal, as P1 of the test-case file). */
export function profileOf(
  values: Partial<Record<string, string | boolean>> = {},
): ProfileFormValues {
  const all: Record<string, string | boolean> = {
    birth_date: '1995-06-15',
    gender: 'M',
    category: 'G',
    domicile_state: '36',
    ews: false,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) all[key] = value;
  }
  return { values: all, fromProfile: [...PROFILE_KEYS], allowedOptions: {} };
}

/** No profile value. */
export const NO_PROFILE: ProfileFormValues = { values: {}, fromProfile: [], allowedOptions: {} };

/** The bodies of the test-case file for `wbp_cons_2024`. */
export const SVC_N = { service_group: 'N', nco: false, msp: false };
export function svcH(years: number, months: number, days: number) {
  return {
    service_group: 'H',
    service_years: years,
    service_months: months,
    service_days: days,
    nco: false,
    msp: false,
  };
}
export const EDU_W = { class_x_year: 2011, hs_passed: true, hs_year: 2013, graduation_year: 2016 };

/** A deep frozen copy of a value. */
export function deepFrozen<T>(value: T): T {
  const copy = JSON.parse(JSON.stringify(value)) as T;
  const stack: unknown[] = [copy];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (typeof node === 'object' && node !== null) {
      Object.freeze(node);
      stack.push(...(Object.values(node) as unknown[]));
    }
  }
  return copy;
}

/** A master row of an address (synthetic). */
function master(code: string, nameEn: string, nameBn: string) {
  return { code, nameEn, nameBn, active: true };
}

/** `ADDR1` of the R1-12 file as a profile view address: West Bengal, with the 3 master rows. */
export const ADDR1_VIEW: DraftProfile['address'] = {
  permanent: {
    state: master('IN-WB', 'West Bengal', 'পশ্চিমবঙ্গ'),
    line: '12 Lake Road',
    district: master('WB-KOL', 'Kolkata', 'কলকাতা'),
    districtName: null,
    subdivision: master('WB-KOL-S1', 'Kolkata North', 'কলকাতা উত্তর'),
    policeStation: master('WB-KOL-PS7', 'Shyampukur', 'শ্যামপুকুর'),
    policeStationName: null,
    postOffice: 'Shyambazar',
    pinCode: '700004',
    railwayStation: 'Sealdah',
  },
  communicationSameAsPermanent: true,
  communication: null,
};

/** `ADDR3` of the R1-12 file as a profile view address: another state, with the 2 free-text names. */
export const ADDR3_VIEW: DraftProfile['address'] = {
  permanent: {
    state: master('IN-JH', 'Jharkhand', 'ঝাড়খণ্ড'),
    line: '4 Station Road',
    district: null,
    districtName: 'Dhanbad',
    subdivision: null,
    policeStation: null,
    policeStationName: 'Bank More',
    postOffice: 'Bank More',
    pinCode: '826001',
    railwayStation: 'Dhanbad',
  },
  communicationSameAsPermanent: true,
  communication: null,
};

/** The profile `FULL` of the R1-61 test-case file (without profileVersion), with changes. */
export function draftProfileOf(
  personal: Partial<DraftProfile['personal']> = {},
  address: DraftProfile['address'] = ADDR1_VIEW,
): DraftProfile {
  return {
    personal: {
      name: 'ANANYA MONDAL',
      dateOfBirth: '1995-06-15',
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      gender: 'female',
      category: 'OBC',
      maritalStatus: 'married',
      husbandName: 'RAHUL DAS',
      religion: 'hinduism',
      religionOther: null,
      community: null,
      obcCommunity: 'kurmi',
      ...personal,
    },
    contact: { mobile: '9800000001', email: 'ananya@example.test' },
    address,
    education: [
      {
        level: 'madhyamik',
        board: 'WBBSE',
        year: 2019,
        rollNumber: null,
        marks: 78.25,
        grade: null,
      },
      {
        level: 'higher_secondary',
        board: 'WBCHSE',
        year: 2021,
        rollNumber: null,
        marks: null,
        grade: 'A+',
      },
    ],
    languages: [{ language: 'bengali', ability: 'read_write_speak' }],
  };
}
