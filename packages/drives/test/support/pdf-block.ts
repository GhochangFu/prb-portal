// R1-88: the test drive DRV_EFR of the plan ("Test world"): drives/wbp_cons_2024/v2.json in memory
// with the legacy template, the form title FT_EFR, the 10 EFR fields and the block PDF_EFR. The
// file on disk does not change. Each Bengali text is a draft and goes through NFC (the loader
// refuses a text that is not NFC).
import { loadDriveConfigText } from '../../src/loader.js';
import type { DriveConfigResult } from '../../src/types.js';
import { committed, getAt } from './edit.js';
import type { JsonObject } from './edit.js';

/** The form title of DRV_EFR. */
export const FT_EFR = 'APPLICATION FORM FOR THE POST OF RIFLEMAN IN EFR 2027';

/** A label in English and in Bengali (the Bengali text in NFC). */
function label(en: string, bn: string): { en: string; bn: string } {
  return { en, bn: bn.normalize('NFC') };
}

function option(code: string, en: string, bn: string) {
  return { code, label: label(en, bn) };
}

const IS_DRIVING_LICENCE = { op: 'is_true', field: 'driving_licence' };

/** The 10 fields of the EFR form (section `service`), added at the end of the form fields. */
export const EFR_FIELDS: readonly JsonObject[] = [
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

function line(field: string, en: string, bn: string, hidden?: 'omit'): JsonObject {
  return hidden === undefined
    ? { field, label: label(en, bn) }
    : { field, label: label(en, bn), hidden };
}

/** The block `pdf` of DRV_EFR: 1 examination row and 11 lines. */
export const PDF_EFR: { examinations: string[]; lines: JsonObject[] } = {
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

/** DRV_EFR as an object (a new copy for each call), then `change`. */
export function efrConfig(change?: (config: JsonObject) => void): JsonObject {
  const config = committed('wbp_cons_2024', 'v2.json');
  config.templates = { applicationPdf: 'application_pdf_legacy' };
  config.formTitle = { en: FT_EFR };
  (getAt(config, 'rules.form.fields') as JsonObject[]).push(...copy(EFR_FIELDS));
  config.pdf = copy(PDF_EFR);
  change?.(config);
  return config;
}

/** Loads DRV_EFR (with `change`) as a recorded version. */
export function loadEfr(change?: (config: JsonObject) => void): DriveConfigResult {
  return loadDriveConfigText(JSON.stringify(efrConfig(change)));
}

/** A text of exactly `length` code points: the word repeated; the last code point is not a space. */
export function longText(word: string, length: number): string {
  const text = Array.from(`${word} `.repeat(length)).slice(0, length);
  if (text.at(-1) === ' ') text[length - 1] = 'X';
  return text.join('');
}

const BENGALI_DIGITS = '০১২৩৪৫৬৭৮৯';

/** A number of 2 digits in Bengali digits. */
function bengaliNumber(value: number): string {
  return Array.from(String(value).padStart(2, '0'), (digit) => BENGALI_DIGITS[Number(digit)]).join(
    '',
  );
}

/** The 20 test fields `t01` to `t20` of DRV_MAX. */
export const MAX_FIELDS: readonly JsonObject[] = Array.from({ length: 20 }, (_, index) => {
  const number = String(index + 1).padStart(2, '0');
  return {
    id: `t${number}`,
    section: 'service',
    type: 'yes_no',
    label: label(`Test field ${number}`, `পরীক্ষা ক্ষেত্র ${bengaliNumber(index + 1)}`),
    required: true,
  };
});

/** The label of each line of DRV_MAX: 50 code points in each language (pdfLabelLength). */
export const MAX_LABEL = {
  en: longText('LINE LABEL', 50),
  bn: longText('বাংলা', 50).normalize('NFC'),
};

/**
 * DRV_MAX(lines, examinations): DRV_EFR with the 20 test fields, the given examinations and the
 * first `lines` entries of (t01 to t20, then the 11 fields of PDF_EFR), each with MAX_LABEL.
 */
export function maxConfig(lines: number, examinations: readonly string[]): JsonObject {
  return efrConfig((config) => {
    (getAt(config, 'rules.form.fields') as JsonObject[]).push(...copy(MAX_FIELDS));
    // R1-90: the 20 short test fields first, so that each longest list fits the worst page 2.
    const fields = [
      ...MAX_FIELDS.map((field) => field.id as string),
      ...PDF_EFR.lines.map((entry) => entry.field as string),
    ];
    config.pdf = {
      examinations: [...examinations],
      lines: fields.slice(0, lines).map((field) => ({ field, label: { ...MAX_LABEL } })),
    };
  });
}

/** The path, the code and the params of each error of a result (`[]` for a loaded file). */
export function errorsOf(
  result: DriveConfigResult,
): { path: string; code: string; params: Record<string, unknown> }[] {
  return result.ok
    ? []
    : result.errors.map((error) => ({ path: error.path, code: error.code, params: error.params }));
}
