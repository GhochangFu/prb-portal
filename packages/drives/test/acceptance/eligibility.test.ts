import { describe, expect, it } from 'vitest';
import {
  ACCEPTANCE_CODES,
  committedReport,
  committedReportFile,
  expectCase,
  openPointResultOf,
} from './committed.js';
import { DRIVE_CODE, EXAMS } from './tables/base.js';
import { TABLE_75, TABLE_76, TABLE_85, TC_86 } from './tables/eligibility.js';
import type { AcceptanceCase } from './tables/eligibility.js';

function caseOf(table: readonly AcceptanceCase[], id: string, exam: number): AcceptanceCase {
  const entry = table.find((item) => item.id === id && item.exam === exam);
  if (entry === undefined) {
    throw new Error(`no case ${id} of exam ${String(exam)}`);
  }
  return entry;
}

function ruleIds(entry: AcceptanceCase): string[] {
  return expectCase(entry).result.rules.map((rule) => rule.ruleId);
}

describe('TC-R1-10-75, -76, -85, -86 eligibility rules, fields and documents', () => {
  it('TC-R1-10-75 not WB needs the category UR (Table 75)', () => {
    expect(TABLE_75.map((entry) => entry.id)).toStrictEqual(
      Array.from({ length: 12 }, (_, index) => `75-${String(index + 1).padStart(2, '0')}`),
    );
    for (const entry of TABLE_75) {
      const { candidate, result } = expectCase(entry);
      expect(result.overall, candidate.id).toBe(entry.expected.overall);
      expect(result.failedRules, candidate.id).toStrictEqual(entry.expected.failedRules);
      expect(result.ageResult, candidate.id).toBe('meets');
      expect(result.fieldErrors, candidate.id).toStrictEqual([]);
      if (entry.values.domicile_state === '10') {
        // The rule applies to each candidate of another state.
        expect(
          result.rules.map((rule) => rule.ruleId),
          candidate.id,
        ).toContain('domicile_ur');
      }
      if (entry.id === '75-09') {
        expect(candidate.openPoint).toBe('O15');
      } else {
        expect(Object.hasOwn(candidate, 'openPoint'), candidate.id).toBe(false);
        expect(Object.hasOwn(candidate, 'legacy'), candidate.id).toBe(false);
      }
    }
    // 75-12: West Bengal, the when of domicile_ur is false: the rule is not in the list.
    expect(ruleIds(caseOf(TABLE_75, '75-12', 32))).not.toContain('domicile_ur');
    expect(openPointResultOf('wbp_si_2024', 'c33-75-09')).toStrictEqual({
      candidateId: 'c33-75-09',
      openPoint: 'O15',
      legacy: { overall: 'not_eligible' },
      actual: { overall: 'not_eligible' },
      differsFromLegacy: false,
    });
  });

  it('TC-R1-10-76 EWS (Table 76)', () => {
    expect(TABLE_76.map((entry) => entry.id)).toStrictEqual(
      Array.from({ length: 13 }, (_, index) => `76-${String(index + 1).padStart(2, '0')}`),
    );
    for (const entry of TABLE_76) {
      const { candidate, result } = expectCase(entry);
      expect(result.overall, candidate.id).toBe(entry.expected.overall);
      expect(result.failedRules, candidate.id).toStrictEqual(entry.expected.failedRules);
      const ids = result.rules.map((rule) => rule.ruleId);
      if (entry.values.ews === true) {
        expect(ids, candidate.id).toEqual(expect.arrayContaining(['ews_wb', 'ews_ur']));
      } else {
        expect(ids, candidate.id).not.toContain('ews_wb');
        expect(ids, candidate.id).not.toContain('ews_ur');
      }
    }
    const c07 = expectCase(caseOf(TABLE_76, '76-07', 32)).result;
    expect(c07.failedRules).toStrictEqual(['domicile_ur', 'ews_wb', 'ews_ur']);
    const c13 = caseOf(TABLE_76, '76-13', 32);
    expect(c13.values.ews).toBe(false);
    expect(ruleIds(c13)).toStrictEqual(['age', 'domicile_ur']);
    expect(openPointResultOf('wbp_si_2024', 'c33-76-09')).toStrictEqual({
      candidateId: 'c33-76-09',
      openPoint: 'O15',
      legacy: { overall: 'eligible' },
      actual: { overall: 'eligible' },
      differsFromLegacy: false,
    });
    expect(openPointResultOf('kp_cons_2024', 'c32-76-13')).toStrictEqual({
      candidateId: 'c32-76-13',
      openPoint: 'O13',
      legacy: { overall: 'not_eligible' },
      actual: { overall: 'not_eligible' },
      differsFromLegacy: false,
    });
  });

  it('TC-R1-10-85 other rules of doc 07 §6 (Table 85)', () => {
    const rows = [...new Set(TABLE_85.map((entry) => entry.id.slice(0, 5)))];
    expect(rows).toStrictEqual(
      Array.from({ length: 20 }, (_, index) => `85-${String(index + 1).padStart(2, '0')}`),
    );
    for (const entry of TABLE_85) {
      const { candidate, result } = expectCase(entry);
      expect(result.overall, candidate.id).toBe(entry.expected.overall);
      expect(result.failedRules, candidate.id).toStrictEqual(entry.expected.failedRules);
      expect(Object.hasOwn(candidate, 'openPoint'), candidate.id).toBe(false);
    }
    const errors = (id: string, exam: number) =>
      expectCase(caseOf(TABLE_85, id, exam)).result.fieldErrors.map((error) => ({
        path: error.path,
        code: error.code,
      }));
    expect(errors('85-05', 31)).toStrictEqual([{ path: 'values.post_pref_2', code: 'required' }]);
    for (const exam of [31, 33]) {
      expect(errors('85-10', exam)).toStrictEqual([{ path: 'values.nco', code: 'unknown_field' }]);
      expect(errors('85-15', exam)).toEqual(
        expect.arrayContaining([
          { path: 'values.hs_year', code: 'required' },
          { path: 'values.graduation_year', code: 'required' },
        ]),
      );
      expect(errors('85-17', exam)).toStrictEqual([
        { path: 'values.paper_language', code: 'not_in_list' },
      ]);
      expect(errors('85-19-3', exam)).toStrictEqual([]);
      expect(errors('85-19-4', exam)).toStrictEqual([
        { path: 'values.previous_attempts', code: 'above_max' },
      ]);
    }
    for (const exam of [32, 34]) {
      expect(errors('85-14', exam)).toContainEqual({ path: 'values.msp_to', code: 'cross_field' });
      expect(
        expectCase(caseOf(TABLE_85, '85-14', exam)).result.fieldErrors.find(
          (error) => error.path === 'values.msp_to',
        )?.params,
      ).toStrictEqual({ ruleId: 'msp_order' });
      expect(errors('85-16', exam).filter((error) => error.code === 'required')).toStrictEqual([]);
      expect(errors('85-18', exam)).toStrictEqual([
        { path: 'values.paper_language', code: 'unknown_field' },
      ]);
    }
    expect(expectCase(caseOf(TABLE_85, '85-20', 32)).result.visibleFields).not.toContain(
      'tg_declaration',
    );
    // The legacy rules that R1-09 cannot express are in notConfigured of each report (O19).
    const expected: Record<number, string[]> = {
      31: ['class_x_year_min', 'previous_attempt_year', 'srw_language'],
      32: ['msp_from_year_min', 'class_x_year_min', 'srw_language'],
      33: ['class_x_year_min', 'previous_attempt_year', 'srw_language'],
      34: ['msp_from_year_min', 'class_x_year_min', 'srw_language'],
    };
    for (const exam of EXAMS) {
      const entries = committedReport(DRIVE_CODE[exam]).notConfigured;
      expect(entries.map((entry) => entry.id)).toStrictEqual(expected[exam]);
      for (const entry of entries) {
        expect(entry.openPoint, entry.id).toBe('O19');
        expect(entry.source, entry.id).toMatch(/^doc 07 §6/);
        expect(entry.note.trim(), entry.id).not.toBe('');
      }
    }
  });

  it('TC-R1-10-86 the fields shown and the documents required', () => {
    const run = (id: string, exam: number) => expectCase(caseOf(TC_86, id, exam)).result;
    const service = ['service_years', 'service_months', 'service_days'];
    // (a) Exam 32: service N shows no service field; H shows and requires the 3 fields.
    const n = run('86-a-n', 32);
    for (const field of service) {
      expect(n.visibleFields).not.toContain(field);
    }
    const h = run('86-a-h', 32);
    expect(h.visibleFields).toEqual(expect.arrayContaining(service));
    expect(h.requiredFields).toEqual(expect.arrayContaining(service));
    // (b) Exam 31: ALL3 shows and requires post_pref_2. Exam 33 has no post_pref_2.
    const b31 = run('86-b', 31);
    expect(b31.visibleFields).toContain('post_pref_2');
    expect(b31.requiredFields).toContain('post_pref_2');
    expect(run('86-b', 33).visibleFields).not.toContain('post_pref_2');
    // (c) Exams 33 and 34: gender T shows and requires tg_declaration; gender M does not show it.
    for (const exam of [33, 34]) {
      const t = run('86-c-t', exam);
      expect(t.visibleFields).toContain('tg_declaration');
      expect(t.requiredFields).toContain('tg_declaration');
      expect(run('86-c-m', exam).visibleFields).not.toContain('tg_declaration');
    }
    // (d) Each result of each committed report: no document at application time (doc 07 §6).
    for (const code of ACCEPTANCE_CODES) {
      const report = committedReportFile(code);
      expect(report.results.length, code).toBeGreaterThan(0);
      for (const result of report.results) {
        expect(result.requiredDocuments, `${code} ${result.id}`).toStrictEqual([]);
      }
    }
  });
});
