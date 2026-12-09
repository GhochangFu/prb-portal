import { describe, expect, it } from 'vitest';
import { driveText } from '../support/files.js';
import { buildCandidates, candidateFileText } from './build-candidates.js';
import type { CandidateSource } from './build-candidates.js';
import {
  CANDIDATE_FILE,
  committedCandidates,
  committedReport,
  committedWith,
  expectResult,
} from './committed.js';
import { DRIVE_CODE, EXAMS } from './tables/base.js';
import { feeOf } from './tables/fee.js';
import { P6_TABLES } from './tables/p6.js';
import type { BandTable } from './tables/p6.js';
import { AGE_AFTER_SERVICE_LIMIT, P6S_TABLES } from './tables/p6s.js';

const SIDES = ['a-minus', 'a', 'a-plus', 'b-minus', 'b', 'b-plus'];

function tableOf(tables: readonly BandTable[], number: number): BandTable {
  const table = tables.find((entry) => entry.table === number);
  if (table === undefined) {
    throw new Error(`no table ${String(number)}`);
  }
  return table;
}

/**
 * The committed candidates of a table: they equal the candidates made from the table (same ids,
 * values and expected values, in order), and their number is 6 for each row.
 */
function candidatesOf(table: BandTable, count: number): CandidateSource[] {
  const code = DRIVE_CODE[table.exam];
  const prefixes = table.rows.map((row) => `c${String(table.exam)}-${row.row}-`);
  const fromTable = buildCandidates(code).filter((candidate) =>
    prefixes.some((prefix) => candidate.id.startsWith(prefix)),
  );
  const committed = committedCandidates(code).filter((candidate) =>
    prefixes.some((prefix) => candidate.id.startsWith(prefix)),
  );
  expect(committed).toStrictEqual(fromTable);
  expect(committed).toHaveLength(count);
  expect(committed.map((candidate) => candidate.id)).toStrictEqual(
    table.rows.flatMap((row) => SIDES.map((side) => `c${String(table.exam)}-${row.row}-${side}`)),
  );
  return committed;
}

/** Asserts the result of each candidate of a P6 or P6S table with the band and limits of its row. */
function expectTable(table: BandTable, count: number): CandidateSource[] {
  const code = DRIVE_CODE[table.exam];
  const candidates = candidatesOf(table, count);
  for (const candidate of candidates) {
    const row = table.rows.find((entry) =>
      candidate.id.startsWith(`c${String(table.exam)}-${entry.row}-`),
    );
    const result = expectResult(code, candidate);
    // P6S: a birth date inside the normal band of the row gives that band (owner rule O4).
    const birth = String(candidate.values.birth_date);
    const normal =
      row?.normal !== undefined && row.normal.a <= birth && birth <= row.normal.b
        ? row.normal
        : undefined;
    expect(result.bandId, candidate.id).toBe(normal?.band ?? row?.band);
    expect(result.limits, candidate.id).toStrictEqual({
      bornOnOrAfter: normal?.a ?? row?.a,
      bornOnOrBefore: normal?.b ?? row?.b,
    });
    expect(result.fee, candidate.id).toStrictEqual(feeOf(table.exam, row?.category ?? ''));
    expect(result.fieldErrors, candidate.id).toStrictEqual([]);
    expect(result.requiredDocuments, candidate.id).toStrictEqual([]);
  }
  return candidates;
}

/** The candidate with an id; it throws when the list does not have it. */
function byId(candidates: readonly CandidateSource[], id: string): CandidateSource {
  const candidate = candidates.find((entry) => entry.id === id);
  if (candidate === undefined) {
    throw new Error(`no candidate ${id}`);
  }
  return candidate;
}

function noLegacy(candidates: readonly CandidateSource[]): void {
  for (const candidate of candidates) {
    expect(Object.hasOwn(candidate, 'legacy'), candidate.id).toBe(false);
    expect(Object.hasOwn(candidate, 'openPoint'), candidate.id).toBe(false);
  }
}

function openPointResult(code: string, id: string) {
  return committedReport(code).openPointResults.find((entry) => entry.candidateId === id);
}

describe('TC-R1-10-59 to TC-R1-10-71 the age bands of the 4 drives', () => {
  it('TC-R1-10-59 (file) the committed candidate files are the text of the tables', () => {
    for (const exam of EXAMS) {
      const code = DRIVE_CODE[exam];
      expect(driveText(code, CANDIDATE_FILE), code).toBe(candidateFileText(code));
    }
  });

  it('TC-R1-10-59 exam 31 normal band (Table 59, P6)', () => {
    const table = tableOf(P6_TABLES, 59);
    const candidates = expectTable(table, 54);
    noLegacy(candidates);
    // The gender T gets no relaxation in exam 31: the limits of the rows with M.
    const limits = (id: string) => expectResult('kp_si_2023', byId(candidates, id)).limits;
    expect(limits('c31-59-03-a')).toStrictEqual(limits('c31-59-01-a'));
    expect(limits('c31-59-06-a')).toStrictEqual(limits('c31-59-04-a'));
    expect(limits('c31-59-09-a')).toStrictEqual(limits('c31-59-07-a'));
  });

  it('TC-R1-10-60 exam 31 has no departmental band (O16)', () => {
    const code = 'kp_si_2023';
    const candidates = committedWith(code, 'c31-60-');
    expect(candidates).toStrictEqual(
      buildCandidates(code).filter((candidate) => candidate.id.startsWith('c31-60-')),
    );
    expect(candidates.map((candidate) => candidate.id)).toStrictEqual([
      'c31-60-a',
      'c31-60-b',
      'c31-60-c',
      'c31-60-d',
    ]);
    const get = (id: string): CandidateSource => byId(candidates, id);
    // (a)
    const a = expectResult(code, get('c31-60-a'));
    expect([a.ageResult, a.bandId, a.overall]).toStrictEqual(['over_age', 'g', 'not_eligible']);
    expect(a.limits).toStrictEqual({ bornOnOrAfter: '1996-01-01', bornOnOrBefore: '2003-01-01' });
    expect(get('c31-60-a').legacy).toStrictEqual({ ageResult: 'over_age' });
    expect(openPointResult(code, 'c31-60-a')).toStrictEqual({
      candidateId: 'c31-60-a',
      openPoint: 'O16',
      legacy: { ageResult: 'over_age' },
      actual: { ageResult: 'over_age' },
      differsFromLegacy: false,
    });
    // (b)
    const b = expectResult(code, get('c31-60-b'));
    expect([b.ageResult, b.bandId, b.overall]).toStrictEqual(['meets', 'g', 'eligible']);
    // (c)
    const c = expectResult(code, get('c31-60-c'));
    expect([c.ageResult, c.bandId, c.overall]).toStrictEqual(['over_age', 'ct', 'not_eligible']);
    expect(c.limits).toStrictEqual({ bornOnOrAfter: '1991-01-01', bornOnOrBefore: '2003-01-01' });
    expect(openPointResult(code, 'c31-60-c')).toMatchObject({
      openPoint: 'O16',
      legacy: { ageResult: 'over_age' },
      differsFromLegacy: false,
    });
    // (d)
    const d = expectResult(code, get('c31-60-d'));
    expect(d.fieldErrors).toStrictEqual([
      { path: 'values.service_group', code: 'unknown_field', params: {} },
    ]);
    expect([d.ageResult, d.bandId, d.limits]).toStrictEqual([a.ageResult, a.bandId, a.limits]);
  });

  it('TC-R1-10-61 exam 32 normal band (Table 61, P6)', () => {
    noLegacy(expectTable(tableOf(P6_TABLES, 61), 60));
  });

  it('TC-R1-10-62 exam 32 ex-servicemen (Table 62, P6)', () => {
    const table = tableOf(P6_TABLES, 62);
    const candidates = expectTable(table, 24);
    noLegacy(candidates);
    for (const candidate of candidates) {
      const result = expectResult('kp_cons_2024', candidate);
      expect(result.bandId).toBe('ex');
      expect(result.limits).toStrictEqual({
        bornOnOrAfter: '1984-01-01',
        bornOnOrBefore: '2006-01-01',
      });
      const ruleIds = result.rules.map((rule) => rule.ruleId);
      expect(ruleIds).not.toContain('min_service');
      expect(ruleIds).not.toContain('min_age_after_service');
      if (candidate.id.startsWith('c32-62-01-')) {
        expect(result.fee).toStrictEqual({ rowId: 'fee_full', online: 17000, esahaj: 19300 });
      }
    }
    // Row 62-02 (domicile 10) is eligible from A to B: E is open to all states.
    for (const side of ['a', 'a-plus', 'b-minus', 'b']) {
      const candidate = byId(candidates, `c32-62-02-${side}`);
      expect(candidate.values.domicile_state).toBe('10');
      expect(expectResult('kp_cons_2024', candidate).overall).toBe('eligible');
    }
  });

  it('TC-R1-10-63 exam 32 Home Guard (Table 63, P6S)', () => {
    const candidates = expectTable(tableOf(P6S_TABLES, 63), 24);
    noLegacy(candidates);
    // The Home Guard bands of exam 32 have the limits of the normal band (doc 07 §5). Owner rule
    // O4 "normal band wins" (2026-12-09): each edge inside the band meets with the normal band and
    // no service rule; only the 2 edges outside (A - 1 day, B + 1 day) keep the Home Guard band.
    for (const candidate of candidates) {
      const result = expectResult('kp_cons_2024', candidate);
      const outside = /-(a-minus|b-plus)$/.test(candidate.id);
      expect(result.bandId?.startsWith('hg_'), candidate.id).toBe(outside);
      if (!outside) {
        expect(result.overall, candidate.id).toBe('eligible');
        expect(result.rules.map((entry) => entry.ruleId)).not.toContain('min_service');
        continue;
      }
      const rule = result.rules.find((entry) => entry.ruleId === 'min_age_after_service');
      const aSide = candidate.values.service_years === 5;
      expect(rule?.limits?.bornOnOrBefore, candidate.id).toBe(
        aSide ? AGE_AFTER_SERVICE_LIMIT.a : AGE_AFTER_SERVICE_LIMIT.b,
      );
      expect(rule?.limits?.bornOnOrBefore, candidate.id).toBe(aSide ? '2001-01-01' : '2003-01-01');
    }
  });

  it('TC-R1-10-64 exam 32 civic volunteer (Table 64, P6S)', () => {
    const candidates = expectTable(tableOf(P6S_TABLES, 64), 18);
    noLegacy(candidates);
    // Owner rule O4 "normal band wins" (2026-12-09): B - 1 day and B are inside the normal band;
    // in row 64-03 (C, T: band ct 1989-01-01 to 2006-01-01) also A and A + 1 day.
    const normalIds = [
      'c32-64-01-b-minus',
      'c32-64-01-b',
      'c32-64-02-b-minus',
      'c32-64-02-b',
      'c32-64-03-a',
      'c32-64-03-a-plus',
      'c32-64-03-b-minus',
      'c32-64-03-b',
    ];
    for (const candidate of candidates) {
      const result = expectResult('kp_cons_2024', candidate);
      if (normalIds.includes(candidate.id)) {
        expect(result.bandId, candidate.id).not.toBe('cv');
        expect(result.overall, candidate.id).toBe('eligible');
        continue;
      }
      expect(result.bandId, candidate.id).toBe('cv');
      expect(result.limits).toStrictEqual({
        bornOnOrAfter: '1989-01-01',
        bornOnOrBefore: '2006-01-01',
      });
    }
  });

  it('TC-R1-10-65 exam 33 normal band (Table 65, P6); exam 32 has no category E', () => {
    const candidates = expectTable(tableOf(P6_TABLES, 65), 66);
    noLegacy(candidates);
    // E gets the bands of G.
    const band = (id: string) => expectResult('wbp_si_2024', byId(candidates, id)).bandId;
    expect(band('c33-65-02-a')).toBe(band('c33-65-01-a'));
    expect(band('c33-65-05-a')).toBe(band('c33-65-04-a'));
    const e = committedWith('kp_cons_2024', 'c32-65-e');
    expect(e).toStrictEqual(
      buildCandidates('kp_cons_2024').filter((candidate) => candidate.id === 'c32-65-e'),
    );
    const result = expectResult('kp_cons_2024', byId(e, 'c32-65-e'));
    expect(result.fieldErrors).toStrictEqual([
      { path: 'values.category', code: 'not_in_list', params: {} },
    ]);
    expect(result.ageResult).toBe('unknown');
    expect(result.overall).toBe('unknown');
  });

  it('TC-R1-10-66 exam 33 departmental, WB (Table 66, P6)', () => {
    const candidates = expectTable(tableOf(P6_TABLES, 66), 42);
    noLegacy(candidates);
    for (const candidate of candidates) {
      expect(candidate.values.departmental).toBe(true);
      expect(candidate.values.domicile_state).toBe('36');
      expect(expectResult('wbp_si_2024', candidate).bandId?.startsWith('dept_')).toBe(true);
    }
  });

  it('TC-R1-10-67 exam 33 departmental, not WB (Table 67, P6, O2)', () => {
    const code = 'wbp_si_2024';
    // (a)
    const candidates = expectTable(tableOf(P6_TABLES, 67), 12);
    for (const candidate of candidates) {
      const result = expectResult(code, candidate);
      expect(candidate.values.departmental).toBe(true);
      expect(candidate.values.domicile_state).toBe('10');
      expect(candidate.openPoint).toBe('O2');
      expect(candidate.legacy).toStrictEqual({ ageResult: result.ageResult });
      expect(['g_mf', 'g_t']).toContain(result.bandId);
      expect(openPointResult(code, candidate.id)).toStrictEqual({
        candidateId: candidate.id,
        openPoint: 'O2',
        legacy: { ageResult: result.ageResult },
        actual: { ageResult: result.ageResult },
        differsFromLegacy: false,
      });
    }
    // (b)
    const b = committedWith(code, 'c33-67-b-');
    expect(b).toStrictEqual(
      buildCandidates(code).filter((candidate) => candidate.id.startsWith('c33-67-b-')),
    );
    const wb = expectResult(code, byId(b, 'c33-67-b-36'));
    expect([wb.ageResult, wb.bandId, wb.overall]).toStrictEqual(['meets', 'dept_g_mf', 'eligible']);
    const other = expectResult(code, byId(b, 'c33-67-b-10'));
    expect([other.ageResult, other.bandId, other.overall]).toStrictEqual([
      'over_age',
      'g_mf',
      'not_eligible',
    ]);
    expect(other.limits).toStrictEqual({
      bornOnOrAfter: '1994-01-01',
      bornOnOrBefore: '2004-01-01',
    });
    expect(openPointResult(code, 'c33-67-b-10')).toStrictEqual({
      candidateId: 'c33-67-b-10',
      openPoint: 'O2',
      legacy: { ageResult: 'over_age' },
      actual: { ageResult: 'over_age' },
      differsFromLegacy: false,
    });
  });

  it('TC-R1-10-68 exam 34 normal band (Table 68, P6)', () => {
    noLegacy(expectTable(tableOf(P6_TABLES, 68), 54));
  });

  it('TC-R1-10-69 exam 34 ex-servicemen (Table 69, P6)', () => {
    const candidates = expectTable(tableOf(P6_TABLES, 69), 24);
    noLegacy(candidates);
    for (const candidate of candidates) {
      const result = expectResult('wbp_cons_2024', candidate);
      const ruleIds = result.rules.map((rule) => rule.ruleId);
      expect(ruleIds).not.toContain('min_service');
      expect(ruleIds).not.toContain('min_age_after_service');
    }
    for (const side of ['a', 'a-plus', 'b-minus', 'b']) {
      const candidate = byId(candidates, `c34-69-02-${side}`);
      expect(candidate.values.domicile_state).toBe('10');
      expect(expectResult('wbp_cons_2024', candidate).overall).toBe('eligible');
    }
  });

  it('TC-R1-10-70 exam 34 Home Guard and NVF (Table 70, P6S)', () => {
    const candidates = expectTable(tableOf(P6S_TABLES, 70), 24);
    noLegacy(candidates);
    // Owner rule O4 "normal band wins" (2026-12-09): B - 1 day and B are inside the normal band.
    for (const candidate of candidates) {
      const inside = /-(b-minus|b)$/.test(candidate.id);
      expect(expectResult('wbp_cons_2024', candidate).bandId === 'ex_hv', candidate.id).toBe(
        !inside,
      );
    }
  });

  it('TC-R1-10-71 exam 34 civic volunteer (Table 71, P6S)', () => {
    const candidates = expectTable(tableOf(P6S_TABLES, 71), 36);
    noLegacy(candidates);
    const band = (id: string) => expectResult('wbp_cons_2024', byId(candidates, id)).bandId;
    // The gender does not change the OA band.
    expect(band('c34-71-01-a')).toBe('cv_g');
    expect(band('c34-71-02-a')).toBe('cv_g');
  });
});
