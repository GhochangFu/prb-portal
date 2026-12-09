import { describe, expect, it } from 'vitest';
import { loadDriveConfig } from '../../src/index.js';
import type { DriveConfigResult } from '../../src/index.js';
import { driveBytes, drivePath } from '../support/files.js';

/** The loader result of a committed configuration; it throws when the file does not load. */
function loaded(code: string): DriveConfigResult & { ok: true } {
  const result = loadDriveConfig(driveBytes(code), drivePath(code));
  if (!result.ok) {
    throw new Error(`${code}: ${JSON.stringify(result.errors)}`);
  }
  return result;
}

interface FactRow {
  exam: number;
  driveCode: string;
  advertisementNo: string;
  opensAt: string;
  closesAt: string;
  editOpensAt: string;
  editClosesAt: string;
  maxEdits: number;
  ageReferenceDate: string;
  rulesVersion: string;
  nameEn: string;
  nameBn: string;
}

/** Table 58 of the test-case file, and the names of the item plan (doc 07 §1). Typed by hand. */
const TABLE_58: FactRow[] = [
  {
    exam: 31,
    driveCode: 'kp_si_2023',
    advertisementNo: 'SUBINSPSER2023',
    opensAt: '2023-09-01T00:00:01+05:30',
    closesAt: '2023-09-21T23:59:59+05:30',
    editOpensAt: '2023-09-24T00:00:00+05:30',
    editClosesAt: '2023-09-30T23:59:59+05:30',
    maxEdits: 1,
    ageReferenceDate: '2023-01-01',
    rulesVersion: 'kp_si_2023.v1',
    nameEn: 'KP SI / LSI / Sergeant 2023',
    nameBn: 'কলকাতা পুলিশ এসআই / এলএসআই / সার্জেন্ট ২০২৩',
  },
  {
    exam: 32,
    driveCode: 'kp_cons_2024',
    advertisementNo: 'KPCONSLADYCONS24',
    opensAt: '2024-03-01T00:00:01+05:30',
    closesAt: '2024-03-29T23:59:59+05:30',
    editOpensAt: '2024-04-01T00:00:00+05:30',
    editClosesAt: '2024-04-07T23:59:59+05:30',
    maxEdits: 1,
    ageReferenceDate: '2024-01-01',
    rulesVersion: 'kp_cons_2024.v1',
    nameEn: 'KP Constable / Lady Constable 2024',
    nameBn: 'কলকাতা পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪',
  },
  {
    exam: 33,
    driveCode: 'wbp_si_2024',
    advertisementNo: 'SUBINSP2024',
    opensAt: '2024-03-09T06:00:01+05:30',
    closesAt: '2024-04-07T23:59:59+05:30',
    editOpensAt: '2024-04-10T00:00:00+05:30',
    editClosesAt: '2024-04-16T23:59:59+05:30',
    maxEdits: 1,
    ageReferenceDate: '2024-01-01',
    rulesVersion: 'wbp_si_2024.v1',
    nameEn: 'WBP SI / LSI 2024',
    nameBn: 'পশ্চিমবঙ্গ পুলিশ এসআই / এলএসআই ২০২৪',
  },
  {
    exam: 34,
    driveCode: 'wbp_cons_2024',
    advertisementNo: 'CONLADYCON24',
    opensAt: '2024-03-07T00:00:01+05:30',
    closesAt: '2024-04-05T23:59:59+05:30',
    editOpensAt: '2024-04-08T00:00:00+05:30',
    editClosesAt: '2024-04-14T23:59:59+05:30',
    maxEdits: 1,
    ageReferenceDate: '2024-01-01',
    rulesVersion: 'wbp_cons_2024.v1',
    nameEn: 'WBP Constable / Lady Constable 2024',
    nameBn: 'পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪',
  },
];

/** A band of the plan: id, minYears, maxYears, and true for a band with "svc". */
type BandRow = [string, number, number, boolean];

interface RulesRow {
  driveCode: string;
  fields: string[];
  crossFieldRules: string[];
  bands: BandRow[];
  eligibility: string[];
  fullFee: number;
  fullFeeCategories: string[];
}

const FIELDS_31 = [
  'birth_date',
  'gender',
  'category',
  'domicile_state',
  'ews',
  'departmental',
  'previous_attempts',
  'post_option',
  'post_pref_2',
  'paper_language',
  'class_x_year',
  'hs_year',
  'graduation_year',
];
const FIELDS_33 = [
  'birth_date',
  'gender',
  'tg_declaration',
  'category',
  'domicile_state',
  'ews',
  'departmental',
  'previous_attempts',
  'post_option',
  'paper_language',
  'class_x_year',
  'hs_year',
  'graduation_year',
];
const FIELDS_32 = [
  'birth_date',
  'gender',
  'category',
  'domicile_state',
  'ews',
  'service_group',
  'service_years',
  'service_months',
  'service_days',
  'nco',
  'msp',
  'msp_from',
  'msp_to',
  'class_x_year',
  'hs_passed',
  'hs_year',
  'graduation_year',
];
const FIELDS_34 = ['birth_date', 'gender', 'tg_declaration', ...FIELDS_32.slice(2)];
const RULES_SI = ['domicile_ur', 'ews_wb', 'ews_ur', 'post_gender'];
const RULES_CONS = [
  'domicile_ur',
  'ews_wb',
  'ews_ur',
  'service_group_wb',
  'nco_wb',
  'msp_from_min',
  'msp_to_max',
];

/** "The 4 acceptance configurations" of the item plan and the band table of the test cases. */
const RULES_TABLE: RulesRow[] = [
  {
    driveCode: 'kp_si_2023',
    fields: FIELDS_31,
    crossFieldRules: ['hs_after_x', 'grad_after_hs'],
    bands: [
      ['g', 20, 27, false],
      ['abo', 20, 30, false],
      ['ct', 20, 32, false],
    ],
    eligibility: RULES_SI,
    fullFee: 25000,
    fullFeeCategories: ['G', 'A', 'B', 'O'],
  },
  {
    driveCode: 'kp_cons_2024',
    fields: FIELDS_32,
    crossFieldRules: ['msp_order'],
    bands: [
      ['ex', 18, 40, false],
      ['hg_g_mf', 18, 30, true],
      ['hg_g_t', 18, 33, true],
      ['hg_abo', 18, 33, true],
      ['hg_ct', 18, 35, true],
      ['cv', 18, 35, true],
      ['g_mf', 18, 30, false],
      ['g_t', 18, 33, false],
      ['abo', 18, 33, false],
      ['ct', 18, 35, false],
    ],
    eligibility: RULES_CONS,
    fullFee: 15000,
    fullFeeCategories: ['G', 'A', 'B', 'O'],
  },
  {
    driveCode: 'wbp_si_2024',
    fields: FIELDS_33,
    crossFieldRules: ['hs_after_x', 'grad_after_hs'],
    bands: [
      ['dept_g_mf', 20, 35, false],
      ['dept_g_t', 20, 38, false],
      ['dept_abo', 20, 38, false],
      ['dept_ct', 20, 40, false],
      ['g_mf', 20, 30, false],
      ['g_t', 20, 33, false],
      ['abo_mf', 20, 33, false],
      ['abo_t', 20, 36, false],
      ['ct_mf', 20, 35, false],
      ['ct_t', 20, 38, false],
    ],
    eligibility: RULES_SI,
    fullFee: 25000,
    fullFeeCategories: ['G', 'E', 'A', 'B', 'O'],
  },
  {
    driveCode: 'wbp_cons_2024',
    fields: FIELDS_34,
    crossFieldRules: ['msp_order'],
    bands: [
      ['ex', 18, 40, false],
      ['ex_hv', 18, 40, true],
      ['cv_g', 18, 35, true],
      ['cv_abo', 18, 38, true],
      ['cv_ct', 18, 40, true],
      ['g_mf', 18, 30, false],
      ['g_t', 18, 33, false],
      ['abo_mf', 18, 33, false],
      ['abo_t', 18, 36, false],
      ['ct_mf', 18, 35, false],
      ['ct_t', 18, 38, false],
    ],
    eligibility: RULES_CONS,
    fullFee: 15000,
    fullFeeCategories: ['G', 'A', 'B', 'O'],
  },
];

const SVC = {
  minService: { years: 3, months: 0, days: 0 },
  minAgeAfterService: 18,
  serviceFields: { years: 'service_years', months: 'service_months', days: 'service_days' },
};

describe('TC-R1-10-58 the facts of the 4 acceptance drives', () => {
  it.each(TABLE_58)(
    'TC-R1-10-58 each of the 4 files loads with the facts of Table 58 (exam $exam)',
    (row) => {
      const result = loaded(row.driveCode);
      const { facts } = result;
      expect(facts.formatVersion).toBe(1);
      expect(facts.driveCode).toBe(row.driveCode);
      expect(facts.version).toBe(1);
      expect(facts.advertisementNo).toBe(row.advertisementNo);
      expect(facts.opensAt).toBe(row.opensAt);
      expect(facts.closesAt).toBe(row.closesAt);
      expect(facts.editWindow).not.toBeNull();
      expect(facts.editWindow?.opensAt).toBe(row.editOpensAt);
      expect(facts.editWindow?.closesAt).toBe(row.editClosesAt);
      expect(facts.editWindow?.maxEdits).toBe(row.maxEdits);
      // O18: 00:00:00 of the first day to 23:59:59 of the last day, IST.
      expect(facts.editWindow?.opensAt.endsWith('T00:00:00+05:30')).toBe(true);
      expect(facts.editWindow?.closesAt.endsWith('T23:59:59+05:30')).toBe(true);
      expect(facts.ageReferenceDate).toBe(row.ageReferenceDate);
      expect(result.rules.age?.referenceDate).toBe(facts.ageReferenceDate);
      expect(result.rules.version).toBe(row.rulesVersion);
      expect(facts.esahaj).toStrictEqual({ enabled: true, chargePaise: 2300 });
      expect(facts.names.en).toBe(row.nameEn);
      expect(facts.names.bn).toBe(row.nameBn);
      expect(facts.names.bn.normalize('NFC')).toBe(facts.names.bn);
      expect(result.rules.documents).toStrictEqual([]);
    },
  );

  it('TC-R1-10-58 (instant) the opening of exam 33 is 2024-03-09T00:30:01.000Z', () => {
    expect(loaded('wbp_si_2024').facts.opensAtInstant).toBe('2024-03-09T00:30:01.000Z');
  });

  it.each(RULES_TABLE)(
    'TC-R1-10-58 (rules) each file has the bands, the rules and the fee rows of the plan ($driveCode)',
    (row) => {
      const { rules } = loaded(row.driveCode);
      expect(rules.form.fields.map((field) => field.id)).toStrictEqual(row.fields);
      expect(rules.form.crossFieldRules.map((rule) => rule.id)).toStrictEqual(row.crossFieldRules);
      expect(rules.age?.birthDateField).toBe('birth_date');
      const bands = rules.age?.bands ?? [];
      expect(
        bands.map((band) => [band.id, band.minYears, band.maxYears, band.minService !== undefined]),
      ).toStrictEqual(row.bands);
      for (const band of bands.filter((entry) => entry.minService !== undefined)) {
        expect({
          minService: band.minService,
          minAgeAfterService: band.minAgeAfterService,
          serviceFields: band.serviceFields,
        }).toEqual(SVC);
      }
      for (const band of bands.filter((entry) => entry.minService === undefined)) {
        expect(band.minAgeAfterService).toBeUndefined();
        expect(band.serviceFields).toBeUndefined();
      }
      expect(rules.eligibility.rules.map((rule) => rule.id)).toStrictEqual(row.eligibility);
      // `toEqual`: the objects of a parsed configuration have no prototype.
      expect(rules.fee.rows).toEqual([
        {
          id: 'fee_sc_st',
          when: { op: 'in', field: 'category', values: ['C', 'T'] },
          applicationFee: 0,
          processingCharge: 2000,
          channels: { online: 0, esahaj: 2300 },
        },
        {
          id: 'fee_full',
          when: { op: 'in', field: 'category', values: row.fullFeeCategories },
          applicationFee: row.fullFee,
          processingCharge: 2000,
          channels: { online: 0, esahaj: 2300 },
        },
      ]);
    },
  );

  it('TC-R1-10-60 (bands) no band of exam 31 names departmental in its when', () => {
    const { rules } = loaded('kp_si_2023');
    const bands = rules.age?.bands ?? [];
    expect(bands).toHaveLength(3);
    for (const band of bands) {
      expect(JSON.stringify(band.when ?? null)).not.toContain('departmental');
      expect(JSON.stringify(band.when ?? null)).not.toContain('service_group');
      expect(JSON.stringify(band.when ?? null)).not.toContain('gender');
    }
  });
});
