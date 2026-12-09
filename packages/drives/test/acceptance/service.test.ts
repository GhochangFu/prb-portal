import { describe, expect, it } from 'vitest';
import { buildCandidates } from './build-candidates.js';
import type { CandidateSource } from './build-candidates.js';
import { committedReport, committedWith, expectResult } from './committed.js';
import { DRIVE_CODE } from './tables/base.js';
import {
  TABLE_72,
  TABLE_72_DRIVES,
  TABLE_73,
  TABLE_73_DRIVES,
  TABLE_74,
} from './tables/service.js';
import type { ServiceCase, ServiceDrive } from './tables/service.js';

/** The committed candidates with the prefix equal the candidates made from the tables. */
function fromTables(code: string, prefix: string): CandidateSource[] {
  const committed = committedWith(code, prefix);
  expect(committed).toStrictEqual(
    buildCandidates(code).filter((candidate) => candidate.id.startsWith(prefix)),
  );
  return committed;
}

/** The candidate with an id; it throws when the list does not have it. */
function byId(candidates: readonly CandidateSource[], id: string): CandidateSource {
  const candidate = candidates.find((entry) => entry.id === id);
  if (candidate === undefined) {
    throw new Error(`no candidate ${id}`);
  }
  return candidate;
}

function ruleOf(code: string, candidate: CandidateSource, ruleId: string) {
  return expectResult(code, candidate).rules.find((rule) => rule.ruleId === ruleId);
}

/** Asserts the engine columns of Table 72 or Table 73 for 1 drive. */
function expectServiceCases(drive: ServiceDrive, table: readonly ServiceCase[], prefix: string) {
  const code = DRIVE_CODE[drive.exam];
  const candidates = fromTables(code, `c${String(drive.exam)}-${prefix}-`);
  expect(candidates.map((candidate) => candidate.id)).toStrictEqual(
    table.map((entry) => `c${String(drive.exam)}-${entry.id}`),
  );
  for (const entry of table) {
    const candidate = byId(candidates, `c${String(drive.exam)}-${entry.id}`);
    const result = expectResult(code, candidate);
    // Owner rule O4 "normal band wins" (2026-12-09): `null` outcomes mean the normal band.
    const inNormal = entry.minService === null;
    expect(result.bandId, candidate.id).toBe(inNormal ? drive.normalBandId : drive.bandId);
    expect(result.overall, candidate.id).toBe(entry.overall);
    expect(ruleOf(code, candidate, 'min_service')?.outcome ?? null, candidate.id).toBe(
      entry.minService,
    );
    const ageAfterService = ruleOf(code, candidate, 'min_age_after_service');
    expect(ageAfterService?.outcome ?? null, candidate.id).toBe(entry.ageAfterService);
    if (entry.ageAfterServiceLimit !== undefined) {
      expect(ageAfterService?.limits?.bornOnOrBefore, candidate.id).toBe(
        entry.ageAfterServiceLimit,
      );
    }
  }
  return candidates;
}

describe('TC-R1-10-72 to TC-R1-10-74 the service checks and the service groups', () => {
  it('TC-R1-10-72 service checks where the engine and the legacy rule agree (Table 72)', () => {
    expect(TABLE_72).toHaveLength(11);
    for (const drive of TABLE_72_DRIVES) {
      const candidates = expectServiceCases(drive, TABLE_72, '72');
      expect(candidates).toHaveLength(11);
      const code = DRIVE_CODE[drive.exam];
      for (const candidate of candidates) {
        expect(Object.hasOwn(candidate, 'openPoint'), candidate.id).toBe(false);
        expect(Object.hasOwn(candidate, 'legacy'), candidate.id).toBe(false);
      }
      const errorsOf = (id: string) =>
        expectResult(code, byId(candidates, id)).fieldErrors.map((error) => ({
          path: error.path,
          code: error.code,
        }));
      const exam = String(drive.exam);
      expect(errorsOf(`c${exam}-72-09`)).toStrictEqual([
        { path: 'values.service_days', code: 'above_max' },
      ]);
      expect(errorsOf(`c${exam}-72-10`)).toStrictEqual([
        { path: 'values.service_months', code: 'above_max' },
      ]);
      expect(errorsOf(`c${exam}-72-11`)).toStrictEqual([
        { path: 'values.service_years', code: 'above_max' },
      ]);
      for (const id of ['72-01', '72-04', '72-08']) {
        expect(errorsOf(`c${exam}-${id}`)).toStrictEqual([]);
      }
    }
  });

  it('TC-R1-10-73 age minus service near the limit (Table 73, O4)', () => {
    expect(TABLE_73).toHaveLength(8);
    for (const drive of TABLE_73_DRIVES) {
      const code = DRIVE_CODE[drive.exam];
      const candidates = expectServiceCases(drive, TABLE_73, '73');
      for (const entry of TABLE_73) {
        const candidate = byId(candidates, `c${String(drive.exam)}-${entry.id}`);
        expect(candidate.openPoint, candidate.id).toBe('O4');
        // The legacy result (whole years) is kept next to the engine result; nothing is hidden.
        expect(candidate.legacy, candidate.id).toStrictEqual({ overall: entry.legacyOverall });
      }
      const o4 = committedReport(code).openPointResults.filter((entry) => entry.openPoint === 'O4');
      expect(o4).toHaveLength(8);
      // Owner rule O4 "normal band wins" (2026-12-09, PR #36): each case is inside the normal band
      // and eligible. Only 73-05 differs from the legacy result (20 − 3 = 17: not eligible).
      for (const entry of o4) {
        expect(entry.actual, entry.candidateId).toStrictEqual({ overall: 'eligible' });
        expect(entry.differsFromLegacy, entry.candidateId).toBe(
          entry.candidateId === `c${String(drive.exam)}-73-05`,
        );
      }
      expect(o4.find((entry) => entry.differsFromLegacy)?.legacy).toStrictEqual({
        overall: 'not_eligible',
      });
    }
  });

  it('TC-R1-10-74 service groups and the departmental field of each drive (Table 74)', () => {
    expect(TABLE_74).toHaveLength(10);
    for (const entry of TABLE_74) {
      const code = DRIVE_CODE[entry.exam];
      const id = `c${String(entry.exam)}-${entry.id}`;
      const candidates = fromTables(code, id);
      expect(candidates.map((candidate) => candidate.id)).toStrictEqual([id]);
      const result = expectResult(code, byId(candidates, id));
      expect(result.overall, id).toBe(entry.overall);
      expect(result.ageResult, id).toBe(entry.ageResult);
      expect(result.bandId, id).toBe(entry.bandId);
      expect(result.failedRules, id).toStrictEqual(entry.failedRules);
      expect(
        result.fieldErrors.map((error) => ({ path: error.path, code: error.code })),
        id,
      ).toStrictEqual(entry.fieldErrors);
    }
  });
});
