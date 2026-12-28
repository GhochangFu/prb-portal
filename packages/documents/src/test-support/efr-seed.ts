// The fixed values of the tests of the lines of the drive file (R1-88, "Test world" of the plan):
// the test drive DRV_EFR (drives/wbp_cons_2024/v2.json in memory with the legacy template, the
// form title FT_EFR, the 10 EFR fields and the block PDF_EFR) and the candidates E1 to E4. The
// values are synthetic. No file under drives/ changes. Each Bengali text is a draft and goes
// through NFC (the drive check refuses a text that is not NFC). The fields and the block are
// copies of packages/drives/test/support/pdf-block.ts (@prb/documents cannot import a test file of
// @prb/drives).
import type { DraftValues, DraftView } from '@prb/application';
import type { DriveFacts } from '@prb/drives';
import {
  F1,
  F4,
  F4B,
  T2,
  legacyDrive,
  legacySeedOptions,
  legacyView,
  longText,
  type LegacyCandidate,
} from './legacy-seed.js';
import type { SeedOptions } from './seed.js';

type DriveEdit = (config: Record<string, unknown>) => void;
type DriveRules = ReturnType<typeof legacyDrive>['rules'];

/** FT_EFR: the form title of DRV_EFR. */
export const FT_EFR = 'APPLICATION FORM FOR THE POST OF RIFLEMAN IN EFR 2027';

// H4 was made 1 time outside the product code, with
// `printf '%s' 'EF27000001|BIKASH RABHA|15042003|9876500011|T|M' | openssl dgst -sha256 -hmac '<K1>'`,
// then in upper case. A test never calls checksumOf to get an expected value.

/** H4: the checksum of the message `EF27000001|BIKASH RABHA|15042003|9876500011|T|M` (E1) with K1. */
export const H4 = '8678C469C41EDF0130193837BB1AAE11391FA17C1A90772F14F35C58FDFDEB89';

/** A label in English and in Bengali (the Bengali text in NFC). */
function label(en: string, bn: string): { en: string; bn: string } {
  return { en, bn: bn.normalize('NFC') };
}

function option(code: string, en: string, bn: string) {
  return { code, label: label(en, bn) };
}

const IS_DRIVING_LICENCE = { op: 'is_true', field: 'driving_licence' };

/** The 10 fields of the EFR form (section `service`), added at the end of the form fields. */
export const EFR_FIELDS: readonly Record<string, unknown>[] = [
  {
    id: 'efr_community',
    section: 'service',
    type: 'pick_list',
    label: label('Community (EFR)', 'সম্প্রদায় (ইএফআর)'),
    required: true,
    options: [
      option('gorkha', 'Gorkha', 'গোর্খা'),
      option('rabha', 'Rabha', 'রাভা'),
      option('meche', 'Meche', 'মেচ'),
      option('kachari', 'Kachari (Jharua)', 'কাছাড়ি (ঝাড়ুয়া)'),
      option('koch_rajbansi', 'Koch/Rajbanshi', 'কোচ/রাজবংশী'),
      option('garo', 'Garo', 'গারো'),
      option('jalda', 'Jalda', 'জলদা'),
    ],
  },
  {
    id: 'ex_agniveer',
    section: 'service',
    type: 'yes_no',
    label: label('Ex-Agniveer', 'প্রাক্তন অগ্নিবীর'),
    required: true,
  },
  {
    id: 'agniveer_years',
    section: 'service',
    type: 'number',
    label: label('Agniveer Service (Years)', 'অগ্নিবীর চাকরি (বছর)'),
    required: true,
    showIf: { op: 'is_true', field: 'ex_agniveer' },
    min: 0,
    max: 4,
    decimals: 0,
  },
  {
    id: 'ncc_certificate',
    section: 'service',
    type: 'pick_list',
    label: label('NCC Certificate', 'এনসিসি সার্টিফিকেট'),
    required: false,
    options: [
      option('a', 'A Certificate', 'এ সার্টিফিকেট'),
      option('b', 'B Certificate', 'বি সার্টিফিকেট'),
      option('c', 'C Certificate', 'সি সার্টিফিকেট'),
    ],
  },
  {
    id: 'computer_knowledge',
    section: 'service',
    type: 'yes_no',
    label: label('Computer Knowledge', 'কম্পিউটার জ্ঞান'),
    required: true,
  },
  {
    id: 'driving_licence',
    section: 'service',
    type: 'yes_no',
    label: label('Driving Licence', 'ড্রাইভিং লাইসেন্স'),
    required: true,
  },
  {
    id: 'driving_licence_no',
    section: 'service',
    type: 'text',
    label: label('Driving Licence No.', 'ড্রাইভিং লাইসেন্স নং'),
    required: true,
    showIf: IS_DRIVING_LICENCE,
    maxLength: 20,
  },
  {
    id: 'driving_licence_valid_to',
    section: 'service',
    type: 'date',
    label: label('Driving Licence Valid To', 'ড্রাইভিং লাইসেন্সের মেয়াদ'),
    required: true,
    showIf: IS_DRIVING_LICENCE,
  },
  {
    id: 'height_cm',
    section: 'service',
    type: 'number',
    label: label('Height (cm)', 'উচ্চতা (সেমি)'),
    required: true,
    min: 100,
    max: 250,
    decimals: 1,
  },
  {
    id: 'village_bn',
    section: 'service',
    type: 'text',
    label: label('Village (Bengali)', 'গ্রাম (বাংলা)'),
    required: false,
    maxLength: 100,
  },
];

function line(field: string, en: string, bn: string, hidden?: 'omit'): Record<string, unknown> {
  return hidden === undefined
    ? { field, label: label(en, bn) }
    : { field, label: label(en, bn), hidden };
}

/** PDF_EFR: the block `pdf` of DRV_EFR: 1 examination row and 11 lines. */
export const PDF_EFR: { examinations: string[]; lines: Record<string, unknown>[] } = {
  examinations: ['madhyamik'],
  lines: [
    line('efr_community', 'EFR Community', 'ইএফআর সম্প্রদায়'),
    line('ex_agniveer', 'Ex-Agniveer', 'প্রাক্তন অগ্নিবীর'),
    line('agniveer_years', 'Agniveer Service (Years)', 'অগ্নিবীর চাকরি (বছর)'),
    line('ncc_certificate', 'NCC Certificate', 'এনসিসি সার্টিফিকেট'),
    line('computer_knowledge', 'Computer Knowledge', 'কম্পিউটার জ্ঞান'),
    line('driving_licence', 'Driving Licence', 'ড্রাইভিং লাইসেন্স'),
    line('driving_licence_no', 'Driving Licence No.', 'ড্রাইভিং লাইসেন্স নং', 'omit'),
    line('driving_licence_valid_to', 'Driving Licence Valid To', 'ড্রাইভিং লাইসেন্সের মেয়াদ'),
    line('height_cm', 'Height (cm)', 'উচ্চতা (সেমি)'),
    line('criminal_case', 'Criminal Case', 'ফৌজদারি মামলা'),
    line('village_bn', 'Village (Bengali)', 'গ্রাম (বাংলা)'),
  ],
};

/** A deep copy of a JSON value. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** The form fields of a drive file (`rules.form.fields`). */
function fieldsOf(config: Record<string, unknown>): Record<string, unknown>[] {
  const rules = config.rules as { form: { fields: Record<string, unknown>[] } };
  return rules.form.fields;
}

/**
 * The changes of DRV_EFR: the form title FT_EFR, the 10 EFR fields and the block PDF_EFR.
 * legacyDriveEdit is not a part: legacyDrive and the seed run it first.
 */
export function efrDriveEdit(config: Record<string, unknown>): void {
  config.formTitle = { en: FT_EFR };
  fieldsOf(config).push(...copy(EFR_FIELDS));
  config.pdf = copy(PDF_EFR);
}

const BENGALI_DIGITS = '০১২৩৪৫৬৭৮৯';

/** A number of 2 digits in Bengali digits. */
function bengaliNumber(value: number): string {
  return Array.from(String(value).padStart(2, '0'), (digit) => BENGALI_DIGITS[Number(digit)]).join(
    '',
  );
}

/** The 20 test fields `t01` to `t20` of DRV_MAX. */
export const MAX_FIELDS: readonly Record<string, unknown>[] = Array.from(
  { length: 20 },
  (_, index) => {
    const number = String(index + 1).padStart(2, '0');
    return {
      id: `t${number}`,
      section: 'service',
      type: 'yes_no',
      label: label(`Test field ${number}`, `পরীক্ষা ক্ষেত্র ${bengaliNumber(index + 1)}`),
      required: true,
    };
  },
);

/** The label of each line of DRV_MAX: 50 code points in each language (pdfLabelLength). */
export const MAX_LABEL = {
  en: longText('LINE LABEL', 50),
  bn: longText('বাংলা', 50).normalize('NFC'),
};

/**
 * DRV_MAX(lines, examinations), as an edit after efrDriveEdit: the 20 test fields, the given
 * examinations and the first `lines` entries of (t01 to t20, then the 11 fields of PDF_EFR), each
 * with MAX_LABEL.
 */
export function maxDriveEdit(lines: number, examinations: readonly string[]): DriveEdit {
  return (config) => {
    fieldsOf(config).push(...copy(MAX_FIELDS));
    // R1-90: the 20 short test fields first, so that each longest list fits the worst page 2.
    const fields = [
      ...MAX_FIELDS.map((field) => String(field.id)),
      ...PDF_EFR.lines.map((entry) => String(entry.field)),
    ];
    config.pdf = {
      examinations: [...examinations],
      lines: fields.slice(0, lines).map((field) => ({ field, label: { ...MAX_LABEL } })),
    };
  };
}

/** The count of long text lines of DRV_LONG: 11 + 14 = 25 lines, the largest count for 1 row. */
const REMARKS_COUNT = 14;

/**
 * The 14 long text fields of DRV_LONG: `maxLength` 200, the largest for a PDF line
 * (`DRIVE_LIMITS.pdfTextLineLength`, lead decision of 2026-12-21).
 */
const REMARKS_FIELDS: readonly Record<string, unknown>[] = Array.from(
  { length: REMARKS_COUNT },
  (_, index) => ({
    id: `remarks_${String(index + 1)}`,
    section: 'service',
    type: 'text',
    label: label(
      `Remarks ${String(index + 1)}`,
      `মন্তব্য ${bengaliNumber(index + 1).replace(/^০/, '')}`,
    ),
    required: false,
    maxLength: 200,
  }),
);

/**
 * DRV_LONG, as an edit after efrDriveEdit: the 14 text fields of 200 code points, and 1 line
 * (remarks_1). R1-90: the drive check refuses a block whose worst page 2 cannot fit, so the file
 * has only the lines that fit; the tests of the page fit give their own `pdf` facts.
 */
export function longDriveEdit(config: Record<string, unknown>): void {
  fieldsOf(config).push(...copy(REMARKS_FIELDS));
  const pdf = config.pdf as { lines: Record<string, unknown>[] };
  const [first] = REMARKS_FIELDS;
  if (first !== undefined) pdf.lines.push({ field: first.id, label: copy(first.label) });
}

/** The edit of efrDrive, efrView and efrSeedOptions: efrDriveEdit, then `edit`. */
function efrEdit(edit?: DriveEdit): DriveEdit {
  return (config) => {
    efrDriveEdit(config);
    edit?.(config);
  };
}

/** The facts and rules of DRV_EFR; `edit` runs after efrDriveEdit. */
export function efrDrive(edit?: DriveEdit): { facts: DriveFacts; rules: DriveRules } {
  return legacyDrive(efrEdit(edit));
}

/** The submitted view of the candidate on DRV_EFR (with `edit`). */
export function efrView(candidate: LegacyCandidate, edit?: DriveEdit): DraftView {
  return legacyView(candidate, efrEdit(edit));
}

/**
 * As legacySeedOptions, for DRV_EFR. Default configVersion 11. `edit` runs after legacyDriveEdit
 * and efrDriveEdit.
 */
export function efrSeedOptions(
  candidate: LegacyCandidate,
  extra: { configVersion?: number; edit?: DriveEdit } = {},
): SeedOptions {
  const options = legacySeedOptions(candidate);
  const legacyEdit = options.edit;
  return {
    ...options,
    edit: (config) => {
      legacyEdit?.(config);
      efrEdit(extra.edit)(config);
    },
    configVersion: extra.configVersion ?? 11,
  };
}

/** A copy of the candidate with other form values (`undefined` removes a value). */
export function withValues(
  candidate: LegacyCandidate,
  values: Record<string, unknown>,
): LegacyCandidate {
  const next = Object.entries({ ...candidate.values, ...values }).filter(
    ([, value]) => value !== undefined,
  );
  return { ...candidate, values: Object.fromEntries(next) as DraftValues };
}

const E1_VALUES: DraftValues = {
  service_group: 'N',
  nco: false,
  msp: false,
  govt_employed: false,
  criminal_case: false,
  class_x_year: 2019,
  efr_community: 'rabha',
  ex_agniveer: true,
  agniveer_years: 4,
  ncc_certificate: 'b',
  computer_knowledge: true,
  driving_licence: true,
  driving_licence_no: 'WB-TEST-0099',
  driving_licence_valid_to: '2031-04-14',
  height_cm: 168.5,
  village_bn: 'কালচিনি',
};

/** E1: BIKASH RABHA, ST, Ex-Agniveer, a driving licence; 1 education row (Madhyamik). */
export const E1: LegacyCandidate = {
  applicationNo: 'EF27000001',
  profile: {
    personal: {
      name: 'BIKASH RABHA',
      dateOfBirth: '2003-04-15',
      fatherName: 'MANIK RABHA',
      motherName: 'SITA RABHA',
      gender: 'male',
      category: 'ST',
      maritalStatus: 'unmarried',
      husbandName: null,
      religion: 'hinduism',
      religionOther: null,
      community: null,
      obcCommunity: null,
    },
    contact: { mobile: '9876500011', email: 'bikash.rabha@example.test' },
    address: F1.profile.address,
    education: [
      {
        level: 'madhyamik',
        board: 'WBBSE',
        year: 2019,
        rollNumber: null,
        marks: 61.25,
        grade: 'B',
      },
    ],
    languages: [{ language: 'bengali', ability: 'read_write_speak' }],
  },
  values: E1_VALUES,
  place: 'Testpur',
  submittedAt: T2,
  language: 'en',
  paymentState: 'not_required',
};

/** E2: as E1, no Agniveer service, no NCC, no driving licence, height 170, no village. */
export const E2: LegacyCandidate = withValues(
  { ...E1, applicationNo: 'EF27000002' },
  {
    ex_agniveer: false,
    agniveer_years: undefined,
    ncc_certificate: undefined,
    computer_knowledge: false,
    driving_licence: false,
    driving_licence_no: undefined,
    driving_licence_valid_to: undefined,
    height_cm: 170,
    village_bn: undefined,
  },
);

/** E3: as E2, with stored values of the 3 hidden fields (the view does not show them). */
export const E3: LegacyCandidate = withValues(
  { ...E2, applicationNo: 'EF27000003' },
  {
    agniveer_years: 2,
    driving_licence_no: 'WB-OLD-0001',
    driving_licence_valid_to: '2030-01-01',
  },
);

/** E4: as E1, SC, EFR community Koch/Rajbanshi, profile community rajbansi. */
export const E4: LegacyCandidate = withValues(
  {
    ...E1,
    applicationNo: 'EF27000004',
    profile: {
      ...E1.profile,
      personal: { ...E1.profile.personal, category: 'SC', community: 'rajbansi' },
    },
  },
  { efr_community: 'koch_rajbansi' },
);

/** The form values of E1 with t01 to t20 true (the candidates of DRV_MAX). */
const MAX_VALUES: DraftValues = {
  ...E1_VALUES,
  ...Object.fromEntries(MAX_FIELDS.map((field) => [String(field.id), true])),
};

/** EMAX: the profile of F4, the form values of E1 and t01 to t20 true. */
export const EMAX: LegacyCandidate = {
  ...E1,
  applicationNo: 'EF27000009',
  profile: F4.profile,
  values: MAX_VALUES,
};

/** EMAXB: EMAX with the profile of F4B (a Bengali name of 100 code points). */
export const EMAXB: LegacyCandidate = { ...EMAX, profile: F4B.profile };

/** The value of each remarks field of ELONG: 200 code points, the widest letter. */
const LONG_REMARK = 'WB-SECRET-VALUE-' + 'W'.repeat(184);

/**
 * ELONG: E1 with the 14 remarks fields of 200 code points each (on DRV_LONG) and a Madhyamik board
 * of 3016 code points. R1-90: a drive file that loads fits each candidate whose values keep their
 * limits; only a value over its limit (a board of more than 200 code points) can still fill page 2.
 * The model refuses it (`legacy_layout_overflow`, the last guard).
 */
export const ELONG: LegacyCandidate = withValues(
  {
    ...E1,
    applicationNo: 'EF27000005',
    profile: {
      ...E1.profile,
      education: E1.profile.education.map((row) =>
        row.level === 'madhyamik' ? { ...row, board: 'WB-SECRET-VALUE-' + 'W'.repeat(3000) } : row,
      ),
    },
  },
  Object.fromEntries(REMARKS_FIELDS.map((field) => [String(field.id), LONG_REMARK])),
);
