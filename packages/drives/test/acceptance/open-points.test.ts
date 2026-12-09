import { describe, expect, it } from 'vitest';
import { runDrive } from '../../src/index.js';
import type { RunnerReport } from '../../src/index.js';
import { candidateBytes } from '../support/candidates.js';
import { edited } from '../support/edit.js';
import type { JsonObject } from '../support/edit.js';
import { rootBytes } from '../support/files.js';
import {
  ACCEPTANCE_CODES,
  committedReportFile,
  expectCase,
  openPointResultOf,
} from './committed.js';
import { baseValues, DRIVE_CODE, EXAMS } from './tables/base.js';
import type { Exam } from './tables/base.js';
import type { AcceptanceCase } from './tables/eligibility.js';
import {
  TC_78,
  TC_79,
  TC_80,
  TC_81,
  TC_82,
  TC_83,
  TC_84,
  TC_87_A,
  TC_87_B,
  TC_87_B_REFERENCE,
  TC_87_C,
  TC_88_A_DAYS,
  TC_88_A_DRIVES,
  TC_88_A_MONTHS,
  TC_88_A_YEARS,
  TC_88_B,
  TC_88_B_REFERENCE,
  TC_89,
} from './tables/open-points.js';
import type { CopyCase } from './tables/open-points.js';

function caseOf(table: readonly AcceptanceCase[], id: string, exam: number): AcceptanceCase {
  const entry = table.find((item) => item.id === id && item.exam === exam);
  if (entry === undefined) {
    throw new Error(`no case ${id} of exam ${String(exam)}`);
  }
  return entry;
}

/** The open point result of a table case in the committed run of its drive. */
function pointOf(entry: AcceptanceCase) {
  const { code, candidate } = expectCase(entry);
  return openPointResultOf(code, candidate.id);
}

/** The run of a candidate set of a test on a copy of a committed configuration. */
function runCopy(
  code: string,
  change: (config: JsonObject) => void,
  candidates: readonly CopyCase[],
): RunnerReport {
  const copy = edited(code, change);
  return runDrive({
    configPath: copy.path,
    config: copy.bytes,
    candidates: candidateBytes(code, candidates),
    openPoints: rootBytes('open-points.json'),
  });
}

/** A copy with another age reference date (the facts and the rules). */
function withReference(reference: string) {
  return (config: JsonObject) => {
    config.ageReferenceDate = reference;
    (config.rules as { age: JsonObject }).age.referenceDate = reference;
  };
}

/** Each candidate of a test-only run has its expected result (status passed, no mismatch). */
function expectPassed(report: RunnerReport, count: number): void {
  expect(report.errors).toStrictEqual([]);
  expect(report.mismatches).toStrictEqual([]);
  expect(report.gaps).toStrictEqual([]);
  expect(report.status).toBe('passed');
  expect(report.total).toBe(count);
}

function resultIn(report: RunnerReport, id: string) {
  const result = report.results.find((entry) => entry.id === id);
  if (result === undefined) {
    throw new Error(`no result ${id}`);
  }
  return result;
}

describe('TC-R1-10-78 to TC-R1-10-89 the open points', () => {
  it('TC-R1-10-78 the fee of the categories O and E; no challan channel (O5, O17)', () => {
    // (a) O in each drive, and E in exam 33: the full fee, no legacy result (O5).
    const full: Record<Exam, { rowId: string; online: number; esahaj: number }> = {
      31: { rowId: 'fee_full', online: 27000, esahaj: 29300 },
      32: { rowId: 'fee_full', online: 17000, esahaj: 19300 },
      33: { rowId: 'fee_full', online: 27000, esahaj: 29300 },
      34: { rowId: 'fee_full', online: 17000, esahaj: 19300 },
    };
    const a = TC_78.filter((entry) => entry.openPoint === 'O5');
    expect(a.map((entry) => `${String(entry.exam)} ${String(entry.values.category)}`)).toEqual(
      expect.arrayContaining(['31 O', '32 O', '33 O', '33 E', '34 O']),
    );
    expect(a).toHaveLength(5);
    for (const entry of a) {
      const { candidate, result } = expectCase(entry);
      expect(result.fee, candidate.id).toStrictEqual(full[entry.exam]);
      expect(candidate.legacy, candidate.id).toBeNull();
      expect(pointOf(entry), candidate.id).toStrictEqual({
        candidateId: candidate.id,
        openPoint: 'O5',
        legacy: null,
        actual: null,
        differsFromLegacy: true,
      });
    }
    // (b) Each fee result has only the channels online and esahaj (O17).
    for (const code of ACCEPTANCE_CODES) {
      for (const result of committedReportFile(code).results) {
        if ('rowId' in result.fee) {
          expect(Object.keys(result.fee), `${code} ${result.id}`).toStrictEqual([
            'rowId',
            'online',
            'esahaj',
          ]);
        }
      }
    }
    const challan: Record<Exam, { G: number; C: number }> = {
      31: { G: 30600, C: 5600 },
      32: { G: 20600, C: 5600 },
      33: { G: 30600, C: 5600 },
      34: { G: 20600, C: 5600 },
    };
    for (const exam of EXAMS) {
      const b = TC_78.filter((entry) => entry.openPoint === 'O17' && entry.exam === exam);
      expect(b.map((entry) => entry.values.category)).toStrictEqual(['G', 'C']);
      for (const entry of b) {
        const category = entry.values.category === 'G' ? 'G' : 'C';
        const { candidate, result } = expectCase(entry);
        expect(pointOf(entry), candidate.id).toStrictEqual({
          candidateId: candidate.id,
          openPoint: 'O17',
          legacy: { fee: { challan: challan[exam][category] } },
          actual: { fee: result.fee },
          differsFromLegacy: true,
        });
      }
    }
  });

  it('TC-R1-10-79 exam 33 uses the bands of MST_Category (O1)', () => {
    expect(TC_79).toHaveLength(5);
    for (const entry of TC_79) {
      const { candidate, result } = expectCase(entry);
      expect(result.ageResult, candidate.id).toBe('meets');
      expect(result.overall, candidate.id).toBe('eligible');
      expect(pointOf(entry), candidate.id).toStrictEqual({
        candidateId: candidate.id,
        openPoint: 'O1',
        legacy: { ageResult: 'meets' },
        actual: { ageResult: 'meets' },
        differsFromLegacy: false,
      });
    }
    for (const id of ['79-01', '79-02', '79-03']) {
      const result = expectCase(caseOf(TC_79, id, 33)).result;
      expect(result.bandId).toBe('g_mf');
      expect(result.limits).toStrictEqual({
        bornOnOrAfter: '1994-01-01',
        bornOnOrBefore: '2004-01-01',
      });
    }
  });

  it('TC-R1-10-80 the Ex band of exam 32 is 18 to 40 (O3)', () => {
    expect(TC_80).toHaveLength(5);
    for (const entry of TC_80) {
      const { candidate, result } = expectCase(entry);
      expect(candidate.note, candidate.id).toMatch(/MaxAgeEx (33|36|38)/);
      expect(result.bandId, candidate.id).toBe('ex');
      expect(result.limits, candidate.id).toStrictEqual({
        bornOnOrAfter: '1984-01-01',
        bornOnOrBefore: '2006-01-01',
      });
      const ageResult = entry.values.birth_date === '1983-12-31' ? 'over_age' : 'meets';
      expect(result.ageResult, candidate.id).toBe(ageResult);
      expect(result.overall, candidate.id).toBe(
        ageResult === 'meets' ? 'eligible' : 'not_eligible',
      );
      expect(pointOf(entry), candidate.id).toStrictEqual({
        candidateId: candidate.id,
        openPoint: 'O3',
        legacy: { ageResult },
        actual: { ageResult },
        differsFromLegacy: false,
      });
    }
  });

  it('TC-R1-10-81 the Home Guard band of exams 32 and 34 (O6)', () => {
    const exam32 = expectCase(caseOf(TC_81, '81', 32));
    expect([exam32.result.ageResult, exam32.result.bandId, exam32.result.overall]).toStrictEqual([
      'over_age',
      'hg_g_mf',
      'not_eligible',
    ]);
    expect(exam32.result.limits).toStrictEqual({
      bornOnOrAfter: '1994-01-01',
      bornOnOrBefore: '2006-01-01',
    });
    const exam34 = expectCase(caseOf(TC_81, '81', 34));
    expect([exam34.result.ageResult, exam34.result.bandId, exam34.result.overall]).toStrictEqual([
      'meets',
      'ex_hv',
      'eligible',
    ]);
    expect(exam34.result.limits).toStrictEqual({
      bornOnOrAfter: '1984-01-01',
      bornOnOrBefore: '2006-01-01',
    });
    for (const entry of TC_81) {
      const point = pointOf(entry);
      expect(point?.openPoint).toBe('O6');
      expect(point?.differsFromLegacy).toBe(false);
    }
    expect(pointOf(caseOf(TC_81, '81', 32))?.legacy).toStrictEqual({ ageResult: 'over_age' });
    expect(pointOf(caseOf(TC_81, '81', 34))?.legacy).toStrictEqual({ ageResult: 'meets' });
  });

  it('TC-R1-10-82 no minimum service for ex-servicemen (O7)', () => {
    expect(TC_82).toHaveLength(4);
    for (const entry of TC_82) {
      const { candidate, result } = expectCase(entry);
      expect([result.ageResult, result.bandId, result.overall], candidate.id).toStrictEqual([
        'meets',
        'ex',
        'eligible',
      ]);
      expect(
        result.rules.map((rule) => rule.ruleId),
        candidate.id,
      ).not.toContain('min_service');
      expect(result.visibleFields, candidate.id).toEqual(
        expect.arrayContaining(['service_years', 'service_months', 'service_days']),
      );
      expect(pointOf(entry), candidate.id).toStrictEqual({
        candidateId: candidate.id,
        openPoint: 'O7',
        legacy: { overall: 'eligible' },
        actual: { overall: 'eligible' },
        differsFromLegacy: false,
      });
    }
  });

  it('TC-R1-10-83 the Class X year has a fixed maximum (O9)', () => {
    for (const exam of EXAMS) {
      const year2023 = caseOf(TC_83, '83-2023', exam);
      const accepted = expectCase(year2023).result;
      // Class X 2023 is accepted in each drive.
      expect(accepted.fieldErrors.filter((error) => error.path === 'values.class_x_year')).toEqual(
        [],
      );
      const point2023 = pointOf(year2023);
      expect(point2023?.openPoint).toBe('O9');
      expect(point2023?.legacy).toStrictEqual({ fieldErrors: [] });
      if (exam === 31 || exam === 33) {
        // HS 2 years after Class X runs in the engine (O10). With Class X 2023 no HS year of the
        // form (at most 2023 or 2024) can meet it. Legacy checked it only in the browser: the
        // difference stays visible.
        expect(accepted.fieldErrors).toStrictEqual([
          { path: 'values.hs_year', code: 'cross_field', params: { ruleId: 'hs_after_x' } },
        ]);
        expect(point2023?.differsFromLegacy).toBe(true);
      } else {
        expect(accepted.fieldErrors).toStrictEqual([]);
        expect(point2023?.differsFromLegacy).toBe(false);
      }
      const year2024 = caseOf(TC_83, '83-2024', exam);
      const refused = expectCase(year2024).result;
      expect(refused.fieldErrors.map((error) => ({ path: error.path, code: error.code }))).toEqual([
        { path: 'values.class_x_year', code: 'above_max' },
      ]);
      expect(pointOf(year2024)).toMatchObject({ openPoint: 'O9', differsFromLegacy: false });
    }
  });

  it('TC-R1-10-84 the HS and graduation checks run in the engine (O10)', () => {
    for (const exam of [31, 33]) {
      const a = expectCase(caseOf(TC_84, '84-a', exam)).result;
      expect(a.fieldErrors).toContainEqual({
        path: 'values.hs_year',
        code: 'cross_field',
        params: { ruleId: 'hs_after_x' },
      });
      const b = expectCase(caseOf(TC_84, '84-b', exam)).result;
      expect(b.fieldErrors.filter((error) => error.code === 'cross_field')).toStrictEqual([]);
      const c = expectCase(caseOf(TC_84, '84-c', exam)).result;
      expect(c.fieldErrors).toContainEqual({
        path: 'values.graduation_year',
        code: 'cross_field',
        params: { ruleId: 'grad_after_hs' },
      });
      const d = expectCase(caseOf(TC_84, '84-d', exam)).result;
      expect(d.fieldErrors.filter((error) => error.code === 'cross_field')).toStrictEqual([]);
      for (const id of ['84-a', '84-c']) {
        const entry = caseOf(TC_84, id, exam);
        expect(pointOf(entry)).toMatchObject({
          openPoint: 'O10',
          legacy: { fieldErrors: [] },
          differsFromLegacy: true,
        });
      }
    }
    const e = expectCase(caseOf(TC_84, '84-e', 33)).result;
    expect(e.visibleFields).not.toContain('previous_attempts');
    expect(e.fieldErrors).toStrictEqual([]);
    const f = expectCase(caseOf(TC_84, '84-f', 33)).result;
    expect(f.visibleFields).toContain('previous_attempts');
    expect(f.requiredFields).toContain('previous_attempts');
    expect(f.fieldErrors).toStrictEqual([]);
    expect(f.bandId).toBe('dept_g_mf');
  });

  it('TC-R1-10-87 the 29 February rule (O11)', () => {
    // (a) The committed configurations; legacy is the same (no open point).
    for (const entry of TC_87_A) {
      const { candidate, result } = expectCase(entry);
      expect(Object.hasOwn(candidate, 'openPoint'), candidate.id).toBe(false);
      expect(result.ageResult, candidate.id).toBe(entry.exam === 32 ? 'meets' : 'under_age');
    }
    // (b) A copy of exam 32 with the reference 2024-02-29.
    const b = runCopy('kp_cons_2024', withReference(TC_87_B_REFERENCE), TC_87_B);
    expectPassed(b, 3);
    for (const id of ['c32-87-b-2006-02-28', 'c32-87-b-1994-02-28', 'c32-87-b-1994-03-01']) {
      expect(resultIn(b, id).limits).toStrictEqual({
        bornOnOrAfter: '1994-03-01',
        bornOnOrBefore: '2006-02-28',
      });
    }
    expect(resultIn(b, 'c32-87-b-2006-02-28').ageResult).toBe('meets');
    expect(resultIn(b, 'c32-87-b-1994-03-01').ageResult).toBe('meets');
    expect(resultIn(b, 'c32-87-b-1994-02-28').ageResult).toBe('over_age');
    expect(b.openPointResults).toStrictEqual(
      TC_87_B.map((entry) => ({
        candidateId: entry.id,
        openPoint: 'O11',
        legacy: null,
        actual: null,
        differsFromLegacy: true,
      })),
    );
    // (c) Copies with the references 2018-02-28 and 2018-03-01, born 2000-02-29.
    for (const { reference, ...entry } of TC_87_C) {
      const c = runCopy('kp_cons_2024', withReference(reference), [entry]);
      expectPassed(c, 1);
      expect(resultIn(c, entry.id).ageResult).toBe(
        reference === '2018-02-28' ? 'under_age' : 'meets',
      );
      expect(c.openPointResults).toStrictEqual([]);
    }
  });

  it('TC-R1-10-88 the service length at the end of a month (O12)', () => {
    // (a) 144 cases made in a loop (not in the committed files), reference 2024-01-01.
    let count = 0;
    for (const drive of TC_88_A_DRIVES) {
      const code = DRIVE_CODE[drive.exam];
      const candidates: CopyCase[] = [];
      for (const years of TC_88_A_YEARS) {
        for (const months of TC_88_A_MONTHS) {
          for (const days of TC_88_A_DAYS) {
            const outcome = years === 3 ? 'meets' : 'does_not_meet';
            candidates.push({
              id: `c${String(drive.exam)}-88-a-${String(years)}-${String(months)}-${String(days)}`,
              note: 'TC-R1-10-88 (a)',
              values: {
                ...baseValues(drive.exam),
                ...drive.values,
                service_years: years,
                service_months: months,
                service_days: days,
              },
              expected: {
                overall: years === 3 ? 'eligible' : 'not_eligible',
                ageResult: 'meets',
                bandId: drive.bandId,
                rules: [
                  { ruleId: 'age', outcome: 'meets' },
                  { ruleId: 'min_service', outcome },
                  { ruleId: 'min_age_after_service', outcome: 'meets' },
                  { ruleId: 'service_group_wb', outcome: 'meets' },
                ],
                failedRules: years === 3 ? [] : ['min_service'],
                fee: drive.fee,
              },
            });
          }
        }
      }
      expect(candidates).toHaveLength(72);
      const report = runCopy(code, () => undefined, candidates);
      expectPassed(report, 72);
      for (const result of report.results) {
        const minService = result.rules.find((rule) => rule.ruleId === 'min_service');
        // The same as the legacy whole-years check: years 3 meets, years 2 does not.
        expect(minService?.outcome, result.id).toBe(
          result.id.includes('-88-a-3-') ? 'meets' : 'does_not_meet',
        );
      }
      count += report.total;
    }
    expect(count).toBe(144);
    // (b) A copy of exam 34 with the reference 2024-03-31: the clamp of 31 February.
    const b = runCopy('wbp_cons_2024', withReference(TC_88_B_REFERENCE), TC_88_B);
    expectPassed(b, 3);
    // O12 follows the owner decision O4 (2026-12-08): whole years; the month of the service and
    // the end of the month do not change the limit.
    for (const result of b.results) {
      const rule = result.rules.find((entry) => entry.ruleId === 'min_age_after_service');
      expect(rule?.limits?.bornOnOrBefore, result.id).toBe('1990-03-31');
    }
    expect(
      resultIn(b, 'c34-88-b-1990-02-28').rules.find(
        (rule) => rule.ruleId === 'min_age_after_service',
      )?.outcome,
    ).toBe('meets');
    expect(b.openPointResults).toStrictEqual([
      {
        candidateId: 'c34-88-b-1990-03-01',
        openPoint: 'O12',
        legacy: { overall: 'eligible' },
        actual: { overall: 'eligible' },
        differsFromLegacy: false,
      },
      {
        candidateId: 'c34-88-b-1990-04-01',
        openPoint: 'O12',
        legacy: { overall: 'not_eligible' },
        actual: { overall: 'not_eligible' },
        differsFromLegacy: false,
      },
    ]);
  });

  it('TC-R1-10-89 a rule with a false when, and a fee row with an unknown when (O13, O14)', () => {
    const a = caseOf(TC_89, '89-a', 32);
    expect(expectCase(a).result.rules.map((rule) => rule.ruleId)).toStrictEqual(['age']);
    expect(pointOf(a)).toStrictEqual({
      candidateId: 'c32-89-a',
      openPoint: 'O13',
      legacy: { overall: 'eligible' },
      actual: { overall: 'eligible' },
      differsFromLegacy: false,
    });
    const b = caseOf(TC_89, '89-b', 32);
    const { candidate, result } = expectCase(b);
    expect(Object.hasOwn(candidate.values, 'category')).toBe(false);
    expect(result.fee).toStrictEqual({ code: 'missing_value', params: { fields: ['category'] } });
    expect([result.ageResult, result.bandId, result.overall]).toStrictEqual([
      'unknown',
      null,
      'unknown',
    ]);
    expect(result.fieldErrors).toStrictEqual([
      { path: 'values.category', code: 'required', params: {} },
    ]);
    expect(pointOf(b)).toStrictEqual({
      candidateId: 'c32-89-b',
      openPoint: 'O14',
      legacy: { overall: 'unknown' },
      actual: { overall: 'unknown' },
      differsFromLegacy: false,
    });
  });
});
