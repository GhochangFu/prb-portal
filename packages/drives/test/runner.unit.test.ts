import { parseRuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { evaluateCandidate, loadDriveConfig, reportText, runDrive } from '../src/index.js';
import type { CandidateResult, RunnerReport } from '../src/index.js';
import { edited, getAt, removeAt, setAt } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import {
  base32,
  candidateBytes,
  files32,
  sample32,
  sampleExpected32,
} from './support/candidates.js';
import type { TestCandidate } from './support/candidates.js';
import { driveBytes, drivePath } from './support/files.js';

const CODE = 'kp_cons_2024';
const FULL_FEE = { rowId: 'fee_full', online: 17000, esahaj: 19300 };
const SC_ST_FEE = { rowId: 'fee_sc_st', online: 2000, esahaj: 4300 };
const SERVICE_FIELDS = ['service_years', 'service_months', 'service_days'];

function run(candidates: readonly unknown[], config?: FileCopy): RunnerReport {
  return runDrive(files32(candidateBytes(CODE, candidates), null, config));
}

function resultOf(report: RunnerReport, id: string): CandidateResult {
  const result = report.results.find((entry) => entry.id === id);
  if (result === undefined) {
    throw new Error(`no result for ${id}: ${JSON.stringify(report.errors)}`);
  }
  return result;
}

function sample(): TestCandidate {
  return { id: 'c32-sample', values: sample32(), expected: sampleExpected32() };
}

/**
 * C, G, M, service 5/0/0, born 1990-06-15: outside the normal band g_mf (born on or after
 * 1994-01-01), so the service band cv applies with its service rules (owner rule O4, 2026-12-09).
 */
function sampleCv(): TestCandidate {
  return {
    id: 'c32-sample-cv',
    values: { ...sample32(), service_group: 'C', service_years: 5, birth_date: '1990-06-15' },
    expected: { overall: 'eligible', ageResult: 'meets', bandId: 'cv', fee: FULL_FEE },
  };
}

function sampleCF(): TestCandidate {
  return {
    id: 'c32-sample-c-f',
    values: { ...sample32(), category: 'C', gender: 'F' },
    expected: { overall: 'eligible', ageResult: 'meets', bandId: 'ct', fee: SC_ST_FEE },
  };
}

/**
 * C, G, M, West Bengal, service 13/6/0, born 1993-06-15: fails only min_age_after_service (age 30 −
 * 13 = 17; owner decision O4, 2026-12-08: whole years). The birth date is outside the normal band
 * g_mf (owner rule O4, 2026-12-09: inside it no service rule applies).
 */
function o4Values(): Record<string, unknown> {
  return {
    ...sample32(),
    service_group: 'C',
    service_years: 13,
    service_months: 6,
    birth_date: '1993-06-15',
  };
}

/** A copy of exam 32 without the band with this id. */
function withoutBand(id: string): FileCopy {
  return edited(CODE, (root) => {
    const bands = getAt(root, 'rules.age.bands') as JsonObject[];
    const index = bands.findIndex((band) => band.id === id);
    removeAt(root, `rules.age.bands[${String(index)}]`);
  });
}

describe('the runner', () => {
  it('TC-R1-10-28 the result of 1 candidate', () => {
    const report = run([sample(), sampleCv()]);
    expect(report.status).toBe('passed');
    const result = resultOf(report, 'c32-sample');
    expect(result.overall).toBe('eligible');
    expect(result.ageResult).toBe('meets');
    expect(result.bandId).toBe('g_mf');
    expect(result.limits).toStrictEqual({
      bornOnOrAfter: '1994-01-01',
      bornOnOrBefore: '2006-01-01',
    });
    expect(result.rules).toStrictEqual([
      {
        ruleId: 'age',
        outcome: 'meets',
        limits: { bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2006-01-01' },
      },
    ]);
    expect(result.failedRules).toEqual([]);
    expect(result.unknownRules).toEqual([]);
    expect(result.fieldErrors).toEqual([]);
    expect(result.fee).toStrictEqual(FULL_FEE);
    expect(Object.keys(result.fee)).toEqual(['rowId', 'online', 'esahaj']);
    for (const field of SERVICE_FIELDS) {
      expect(result.visibleFields).not.toContain(field);
    }
    expect(result.visibleFields).toContain('birth_date');
    expect(result.requiredDocuments).toEqual([]);
    expect(result.configVersion).toBe('kp_cons_2024.v1');
    expect(Object.keys(result)).toEqual([
      'id',
      'overall',
      'ageResult',
      'bandId',
      'limits',
      'rules',
      'failedRules',
      'unknownRules',
      'fieldErrors',
      'fee',
      'visibleFields',
      'requiredFields',
      'requiredDocuments',
      'configVersion',
    ]);

    const h = resultOf(report, 'c32-sample-cv');
    expect(h.bandId).toBe('cv');
    expect(h.rules).toContainEqual({
      ruleId: 'min_service',
      outcome: 'meets',
      limits: { years: 3, months: 0, days: 0 },
    });
    expect(h.rules).toContainEqual({
      ruleId: 'min_age_after_service',
      outcome: 'meets',
      limits: { minYears: 18, bornOnOrBefore: '2001-01-01' },
    });
    for (const field of SERVICE_FIELDS) {
      expect(h.visibleFields).toContain(field);
      expect(h.requiredFields).toContain(field);
    }
  });

  it('TC-R1-10-29 the age result', () => {
    const values = sample32();
    const noBirth = { ...values };
    delete noBirth.birth_date;
    const noCategory = { ...values };
    delete noCategory.category;
    const candidates: TestCandidate[] = [
      {
        id: 'a',
        values: { ...values, birth_date: '1993-12-31' },
        expected: { overall: 'not_eligible', ageResult: 'over_age', bandId: 'g_mf', fee: FULL_FEE },
      },
      {
        id: 'b',
        values: { ...values, birth_date: '2006-01-02' },
        expected: {
          overall: 'not_eligible',
          ageResult: 'under_age',
          bandId: 'g_mf',
          fee: FULL_FEE,
        },
      },
      {
        id: 'c',
        values: noBirth,
        expected: {
          overall: 'unknown',
          ageResult: 'unknown',
          bandId: 'g_mf',
          fee: FULL_FEE,
          fieldErrors: [{ path: 'values.birth_date', code: 'required', params: {} }],
        },
      },
      {
        id: 'd',
        values: noCategory,
        expected: {
          overall: 'unknown',
          ageResult: 'unknown',
          bandId: null,
          fee: { code: 'missing_value' },
        },
      },
      {
        id: 'cv-after-service',
        values: o4Values(),
        expected: {
          overall: 'not_eligible',
          ageResult: 'meets',
          bandId: 'cv',
          fee: FULL_FEE,
          failedRules: ['min_age_after_service'],
        },
      },
    ];
    const report = run(candidates);
    expect(report.mismatches).toEqual([]);
    expect(report.status).toBe('passed');
    expect(resultOf(report, 'a')).toMatchObject({
      ageResult: 'over_age',
      bandId: 'g_mf',
      overall: 'not_eligible',
    });
    expect(resultOf(report, 'b')).toMatchObject({
      ageResult: 'under_age',
      bandId: 'g_mf',
      overall: 'not_eligible',
    });
    const c = resultOf(report, 'c');
    expect(c).toMatchObject({ ageResult: 'unknown', bandId: 'g_mf', overall: 'unknown' });
    expect(c.fieldErrors).toStrictEqual([
      { path: 'values.birth_date', code: 'required', params: {} },
    ]);
    expect(resultOf(report, 'd')).toMatchObject({
      ageResult: 'unknown',
      bandId: null,
      overall: 'unknown',
      limits: null,
    });
    const hg = resultOf(report, 'cv-after-service');
    expect(hg.ageResult).toBe('meets');
    expect(hg.failedRules).toEqual(['min_age_after_service']);

    // (e) a copy of exam 32 without the band g_mf
    const e = run(
      [
        {
          id: 'e',
          values,
          expected: { overall: 'not_eligible', ageResult: 'no_band', bandId: null, fee: FULL_FEE },
        },
      ],
      withoutBand('g_mf'),
    );
    expect(resultOf(e, 'e')).toMatchObject({
      ageResult: 'no_band',
      bandId: null,
      overall: 'not_eligible',
      limits: null,
    });
  });

  it('TC-R1-10-30 a set with equal expected values passes', () => {
    const report = run([sample(), sampleCv(), sampleCF()]);
    const loaded = loadDriveConfig(driveBytes(CODE), drivePath(CODE));
    if (!loaded.ok) {
      throw new Error('the committed file did not load');
    }
    expect(report).toMatchObject({
      status: 'passed',
      driveCode: 'kp_cons_2024',
      version: 1,
      contentHash: loaded.contentHash,
      total: 3,
      passed: 3,
      failed: 0,
      mismatches: [],
      openPointResults: [],
      gaps: [],
      notConfigured: [],
      errors: [],
    });
    expect(report.results.map((result) => result.id)).toEqual([
      'c32-sample',
      'c32-sample-cv',
      'c32-sample-c-f',
    ]);
    expect(Object.keys(report)).toEqual([
      'status',
      'driveCode',
      'version',
      'contentHash',
      'total',
      'passed',
      'failed',
      'results',
      'mismatches',
      'openPointResults',
      'gaps',
      'notConfigured',
      'errors',
    ]);
  });

  it('TC-R1-10-31 each mismatch is in the report', () => {
    const report = run([
      { ...sample(), id: 'c1', expected: { ...sampleExpected32(), fee: { online: 27000 } } },
      {
        id: 'c2',
        values: { ...sample32(), birth_date: '1993-12-31' },
        expected: sampleExpected32(),
      },
      { ...sample(), id: 'c3' },
    ]);
    expect(report.status).toBe('failed');
    expect(report.total).toBe(3);
    expect(report.passed).toBe(1);
    expect(report.failed).toBe(2);
    expect(report.results).toHaveLength(3);
    expect(report.mismatches).toStrictEqual([
      { candidateId: 'c1', path: 'fee.online', expected: 27000, actual: 17000 },
      { candidateId: 'c2', path: 'ageResult', expected: 'meets', actual: 'over_age' },
      { candidateId: 'c2', path: 'overall', expected: 'eligible', actual: 'not_eligible' },
    ]);
  });

  it('TC-R1-10-31 (keys) each key of expected is compared, only where it is present', () => {
    const ageLimits = { bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2006-01-01' };
    const noCategory = { ...sample32() };
    delete noCategory.category;
    const passing: TestCandidate[] = [
      {
        id: 'all-keys',
        values: sample32(),
        expected: {
          ...sampleExpected32(),
          limits: ageLimits,
          rules: [{ ruleId: 'age', outcome: 'meets', limits: ageLimits }],
          failedRules: [],
          unknownRules: [],
          fieldErrors: [],
          requiredDocuments: [],
        },
      },
      {
        id: 'rules-without-limits',
        values: sample32(),
        expected: { ...sampleExpected32(), rules: [{ ruleId: 'age', outcome: 'meets' }] },
      },
      {
        id: 'fee-code',
        values: noCategory,
        expected: {
          overall: 'unknown',
          ageResult: 'unknown',
          bandId: null,
          fee: { code: 'missing_value', params: { fields: ['category'] } },
          unknownRules: ['age'],
        },
      },
      {
        id: 'field-error-without-params',
        values: { ...sample32(), birth_date: undefined },
        expected: {
          overall: 'unknown',
          ageResult: 'unknown',
          bandId: 'g_mf',
          fee: { online: 17000 },
          fieldErrors: [{ path: 'values.birth_date', code: 'required' }],
        },
      },
    ];
    const good = run(passing);
    expect(good.mismatches).toEqual([]);
    expect(good.status).toBe('passed');

    const failing: TestCandidate[] = [
      {
        id: 'm1',
        values: sample32(),
        expected: { ...sampleExpected32(), fee: { code: 'no_fee_rule' } },
      },
      {
        id: 'm2',
        values: noCategory,
        expected: { overall: 'unknown', ageResult: 'unknown', bandId: null, fee: { online: 1 } },
      },
      {
        id: 'm3',
        values: noCategory,
        expected: {
          overall: 'unknown',
          ageResult: 'unknown',
          bandId: null,
          fee: { code: 'missing_value', params: { fields: ['gender'] } },
        },
      },
      {
        id: 'm4',
        values: sample32(),
        expected: {
          ...sampleExpected32(),
          fee: { rowId: 'fee_sc_st', online: 17000, esahaj: 1 },
          rules: [{ ruleId: 'age', outcome: 'meets', limits: null }],
          visibleFields: ['x'],
        },
      },
      {
        id: 'm5',
        values: sample32(),
        expected: {
          ...sampleExpected32(),
          rules: [],
          fieldErrors: [{ path: 'values.x', code: 'required', params: {} }],
          limits: null,
        },
      },
      {
        id: 'm6',
        values: sample32(),
        expected: {
          ...sampleExpected32(),
          rules: [{ ruleId: 'age', outcome: 'unknown' }],
          fieldErrors: [],
        },
      },
    ];
    const report = run(failing);
    expect(report.status).toBe('failed');
    expect(report.passed).toBe(0);
    expect(report.failed).toBe(6);
    const actual = resultOf(report, 'm4');
    expect(report.mismatches).toStrictEqual([
      {
        candidateId: 'm1',
        path: 'fee',
        expected: { code: 'no_fee_rule' },
        actual: FULL_FEE,
      },
      {
        candidateId: 'm2',
        path: 'fee',
        expected: { online: 1 },
        actual: { code: 'missing_value', params: { fields: ['category'] } },
      },
      {
        candidateId: 'm3',
        path: 'fee',
        expected: { code: 'missing_value', params: { fields: ['gender'] } },
        actual: { code: 'missing_value', params: { fields: ['category'] } },
      },
      { candidateId: 'm4', path: 'fee.esahaj', expected: 1, actual: 19300 },
      { candidateId: 'm4', path: 'fee.rowId', expected: 'fee_sc_st', actual: 'fee_full' },
      {
        candidateId: 'm4',
        path: 'rules',
        expected: [{ ruleId: 'age', outcome: 'meets', limits: null }],
        actual: actual.rules,
      },
      { candidateId: 'm4', path: 'visibleFields', expected: ['x'], actual: actual.visibleFields },
      {
        candidateId: 'm5',
        path: 'fieldErrors',
        expected: [{ path: 'values.x', code: 'required', params: {} }],
        actual: [],
      },
      { candidateId: 'm5', path: 'limits', expected: null, actual: actual.limits },
      { candidateId: 'm5', path: 'rules', expected: [], actual: actual.rules },
      {
        candidateId: 'm6',
        path: 'rules',
        expected: [{ ruleId: 'age', outcome: 'unknown' }],
        actual: actual.rules,
      },
    ]);
  });

  it('TC-R1-10-33 a configuration with a fault runs no candidate', () => {
    const config = edited(CODE, (root) => {
      setAt(root, 'closesAt', '2024-02-01T00:00:00+05:30');
      removeAt(root, 'editWindow');
    });
    const report = run([sample()], config);
    expect(report).toStrictEqual({
      status: 'invalid_config',
      driveCode: null,
      version: null,
      contentHash: null,
      total: 0,
      passed: 0,
      failed: 0,
      results: [],
      mismatches: [],
      openPointResults: [],
      gaps: [],
      notConfigured: [],
      errors: [{ path: 'closesAt', code: 'closes_before_opens', params: {} }],
    });
  });

  it('TC-R1-10-30 (report) reportText gives the same text 2 times, with a new line at the end', () => {
    const report = run([sample(), sampleCv()]);
    const first = reportText(report);
    const second = reportText(run([sample(), sampleCv()]));
    expect(first).toBe(second);
    expect(first.endsWith('\n')).toBe(true);
    expect(first).toBe(`${JSON.stringify(report, null, 2)}\n`);
    expect(JSON.parse(first)).toEqual(report);
  });

  it('TC-R1-10-28 (direct) evaluateCandidate maps 1 set of values', () => {
    const loaded = loadDriveConfig(driveBytes(CODE), drivePath(CODE));
    if (!loaded.ok) {
      throw new Error('the committed file did not load');
    }
    const result = evaluateCandidate(loaded.rules, 'direct', sample32());
    expect(result.id).toBe('direct');
    expect(result.fee).toStrictEqual(FULL_FEE);
    const notObject = evaluateCandidate(loaded.rules, 'bad', 'not an object');
    expect(notObject.overall).toBe('unknown');
    expect(notObject.fieldErrors).toContainEqual({
      path: 'values',
      code: 'wrong_type',
      params: {},
    });
  });

  it('TC-R1-10-28 (direct) a configuration without age and without the channel online', () => {
    const loaded = loadDriveConfig(driveBytes(CODE), drivePath(CODE));
    if (!loaded.ok) {
      throw new Error('the committed file did not load');
    }
    const plain = JSON.parse(JSON.stringify(loaded.rules)) as JsonObject;
    removeAt(plain, 'age');
    setAt(plain, 'fee.rows[1].channels', { esahaj: 2300 });
    const parsed = parseRuleConfig(plain);
    if (!parsed.ok) {
      throw new Error(JSON.stringify(parsed.errors));
    }
    const result = evaluateCandidate(parsed.config, 'no-age', { ...base32(), category: 'G' });
    expect(result.ageResult).toBe('unknown');
    expect(result.bandId).toBeNull();
    expect(result.limits).toBeNull();
    // Without the channel online, `online` is the fee without a channel charge.
    expect(result.fee).toStrictEqual({ rowId: 'fee_full', online: 17000, esahaj: 19300 });
  });
});
