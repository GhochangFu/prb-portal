import { describe, expect, it } from 'vitest';
import { loadDriveConfig, parseOpenPoints } from '../../src/index.js';
import type { OpenPoint } from '../../src/index.js';
import { driveBytes, drivePath, rootBytes } from '../support/files.js';
import { committedCandidates, committedReport } from './committed.js';
import { COPY_OPEN_POINT_CASES } from './tables/open-points.js';

const DRIVE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'];

function openPoints(): OpenPoint[] {
  const result = parseOpenPoints(rootBytes('open-points.json'));
  if (!result.ok) {
    throw new Error(JSON.stringify(result.errors));
  }
  return result.points;
}

describe('TC-R1-10-36 the committed folder drives/', () => {
  it.each(DRIVE_CODES)(
    'TC-R1-10-36 (files) drives/ has the 4 drive folders and open-points.json (%s)',
    (code) => {
      const result = loadDriveConfig(driveBytes(code), drivePath(code));
      expect(result.ok ? [] : result.errors).toStrictEqual([]);
      expect(result.ok).toBe(true);
    },
  );

  it('TC-R1-10-36 (open points) open-points.json holds exactly O1 to O20', () => {
    expect(parseOpenPoints(rootBytes('open-points.json'))).toMatchObject({ ok: true });
    const points = openPoints();
    expect(points.map((point) => point.id)).toStrictEqual(
      Array.from({ length: 20 }, (_, index) => `O${String(index + 1)}`),
    );
    for (const point of points) {
      expect(point.source, point.id).toMatch(/doc 07 §|R1-09/);
      expect(point.drives.length, point.id).toBeGreaterThan(0);
      for (const drive of point.drives) {
        expect(DRIVE_CODES, `${point.id}: ${drive}`).toContain(drive);
      }
      expect(point.options.length, point.id).toBeGreaterThanOrEqual(2);
      expect(point.recommendation.trim(), point.id).not.toBe('');
      expect(point.question.trim(), point.id).not.toBe('');
      expect(point.current.trim(), point.id).not.toBe('');
    }
    expect(points.find((point) => point.id === 'O8')?.current).toContain('R1-22');
  });

  it('TC-R1-10-95 (open points) the owner decided each point on 2026-12-08', () => {
    const points = openPoints();
    for (const point of points) {
      expect(point.decision?.date, point.id).toBe('2026-12-08');
    }
    const byId = new Map(points.map((point) => [point.id, point]));
    // O4 is closed with the 2 decisions of the owner; O12 follows O4.
    const o4 = byId.get('O4')?.decision?.text ?? '';
    expect(o4).toMatch(/^B\b/);
    expect(o4).toContain('whole years');
    expect(o4).toContain('MST_Category');
    expect(byId.get('O4')?.current).toContain('whole years');
    // Owner review of 2026-12-09: exam 32 has no V option; the exact-length mode was removed, not
    // kept as an option; the normal band wins over a service band.
    expect(o4).toContain('Exam 32 has no V option');
    expect(o4).not.toMatch(/exam 32[^.]*V the Ex band/i);
    expect(o4).toContain('normal band wins');
    const o4Options = (byId.get('O4')?.options ?? []).join(' ');
    expect(o4Options).toContain('removed');
    expect(o4Options).not.toContain('a new option');
    expect(byId.get('O4')?.current).toContain('removed');
    expect(byId.get('O12')?.decision?.text).toContain('O4');
    for (const id of ['O1', 'O2', 'O3', 'O5', 'O6', 'O7', 'O8', 'O9', 'O10', 'O11']) {
      expect(byId.get(id)?.decision?.text, id).toMatch(/^A\b/);
    }
    for (const id of ['O13', 'O14', 'O15', 'O16', 'O17', 'O18', 'O19']) {
      expect(byId.get(id)?.decision?.text, id).toMatch(/^A\b/);
    }
    // O20: eligibility for each vacancy type, for R1-11 and R1-22; R1-10 does not build it.
    const o20 = byId.get('O20');
    expect(o20?.drives).toStrictEqual([...DRIVE_CODES]);
    expect(o20?.current).toContain('vacancy type');
    expect(o20?.recommendation).toMatch(/R1-11/);
    expect(o20?.recommendation).toMatch(/R1-22/);
  });

  it.each(DRIVE_CODES)(
    'TC-R1-10-36 each committed candidate set passes with 0 mismatches and 0 gaps (%s)',
    (code) => {
      const report = committedReport(code);
      expect(report.errors).toStrictEqual([]);
      expect(report.mismatches).toStrictEqual([]);
      expect(report.gaps).toStrictEqual([]);
      expect(report.status).toBe('passed');
      expect(report.total).toBe(committedCandidates(code).length);
      expect(report.passed).toBe(report.total);
    },
  );

  it.each(DRIVE_CODES)(
    'TC-R1-10-34 (acceptance) the 4 acceptance files have no gap (%s)',
    (code) => {
      expect(committedReport(code).gaps).toStrictEqual([]);
    },
  );

  it('TC-R1-10-36 (open points) each openPoint of a candidate is in the list, and each of O1 to O20 is used', () => {
    const ids = openPoints().map((point) => point.id);
    const used = new Map<string, number>(ids.map((id) => [id, 0]));
    const count = (openPoint: string, where: string) => {
      expect(ids, where).toContain(openPoint);
      used.set(openPoint, (used.get(openPoint) ?? 0) + 1);
    };
    for (const code of DRIVE_CODES) {
      for (const candidate of committedCandidates(code)) {
        if (candidate.openPoint !== undefined) {
          count(candidate.openPoint, `${code} ${candidate.id}`);
        }
      }
      for (const entry of committedReport(code).notConfigured) {
        count(entry.openPoint, `${code} ${entry.id}`);
      }
    }
    // The candidates of O11 and O12 run only on a test-only copy of a configuration (TC-R1-10-87
    // (b), TC-R1-10-88 (b)): they are in the tables, not in the committed files.
    for (const candidate of COPY_OPEN_POINT_CASES) {
      if (candidate.openPoint !== undefined) {
        count(candidate.openPoint, candidate.id);
      }
    }
    // O8 is for the edit item R1-22. O18 is a fact of the configuration (the edit window times,
    // TC-R1-10-58), not a result of a candidate. O20 (each vacancy type) is for R1-11 and R1-22:
    // R1-10 has no vacancy type (TC-R1-10-95).
    const unused = [...used].filter(([, uses]) => uses === 0).map(([id]) => id);
    expect(unused).toStrictEqual(['O8', 'O18', 'O20']);
    expect(openPoints().find((point) => point.id === 'O8')?.current).toContain('R1-22');
  });
});
