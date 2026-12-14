import { describe, expect, it } from 'vitest';
import { loadDriveConfig } from '../src/loader.js';
import { reportText } from '../src/report.js';
import { runDrive } from '../src/runner.js';
import type { RunnerReport } from '../src/types.js';
import { getAt, removeAt, setAt } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import { driveBytes, drivePath, driveText, rootBytes } from './support/files.js';
import { LSI, SEAT_DRIVE, SI, k1, sm1, smx, sp1 } from './support/seat-matrix.js';

const CATEGORIES = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];

/** A run of a copy of `kp_si_2023` with its committed candidates and open points (decision P7). */
function run(copy: FileCopy): RunnerReport {
  return runDrive({
    configPath: copy.path,
    config: copy.bytes,
    candidates: driveBytes(SEAT_DRIVE, 'v1.candidates.json'),
    openPoints: rootBytes('open-points.json'),
  });
}

/** The seat matrix of SM1 in the report, written in the order of TC-R1-11-25. */
function sm1Report() {
  return {
    posts: [
      {
        post: 'si',
        total: 100,
        vertical: { UR: 40, SC: 22, ST: 6, 'OBC-A': 10, 'OBC-B': 7, EWS: 15 },
        horizontal: { exsm: 3, cv: 6, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
        byGender: null,
      },
      {
        post: 'lsi',
        total: 20,
        vertical: { UR: 8, SC: 4, ST: 1, 'OBC-A': 2, 'OBC-B': 2, EWS: 3 },
        horizontal: { exsm: 0, cv: 1, hg_nvf: 0, msp: 0, sports: 0, others: 0 },
        byGender: { M: 0, F: 20, T: 0 },
      },
    ],
    totals: {
      total: 120,
      vertical: { UR: 48, SC: 26, ST: 7, 'OBC-A': 12, 'OBC-B': 9, EWS: 18 },
      horizontal: { exsm: 3, cv: 7, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
    },
  };
}

describe('TC-R1-11-02 posts without a seat matrix give no report key', () => {
  it('TC-R1-11-02 SP1 passes and its report has no key seatMatrix', () => {
    const report = run(sp1());
    expect(report.errors).toStrictEqual([]);
    expect(report.status).toBe('passed');
    expect(Object.hasOwn(report, 'seatMatrix')).toBe(false);
  });
});

describe('TC-R1-11-24 the largest seat matrix', () => {
  it('TC-R1-11-24 SMX loads and its totals are exact integers (the sum of the kinds is the seats)', () => {
    const copy = smx();
    expect(copy.bytes.length).toBeLessThan(1_048_576);
    const loaded = loadDriveConfig(copy.bytes, copy.path);
    expect(loaded.ok ? [] : loaded.errors).toStrictEqual([]);
    const report = run(copy);
    const matrix = report.seatMatrix;
    expect(matrix?.posts).toHaveLength(50);
    for (const entry of matrix?.posts ?? []) {
      expect(Object.keys(entry.horizontal)).toHaveLength(20);
      for (const value of Object.values(entry.horizontal)) {
        expect(value).toBe(50_000);
      }
      expect(entry.byGender).toStrictEqual({ M: 1_000_000, F: 0, T: 0 });
    }
    expect(matrix?.totals.total).toBe(50_000_000);
    expect(matrix?.totals.vertical.UR).toBe(50_000_000);
    expect(matrix?.totals.horizontal.k01).toBe(2_500_000);
  });
});

describe('TC-R1-11-25 the report gives the totals of the seat matrix', () => {
  it('TC-R1-11-25 SM1 passes and its report has the totals in a fixed key order', () => {
    const report = run(sm1());
    expect(report.status).toBe('passed');
    expect(report.seatMatrix).toStrictEqual(sm1Report());
    expect(JSON.stringify(report.seatMatrix)).toBe(JSON.stringify(sm1Report()));
    expect(Object.keys(report).at(-1)).toBe('seatMatrix');
  });
});

describe('TC-R1-11-26 the report rules of horizontal and byGender', () => {
  it('TC-R1-11-26 (a) no horizontal kind gives horizontal {} in each entry and in the totals', () => {
    const report = run(
      sm1((config) => {
        setAt(config, 'seatMatrix.horizontalKinds', []);
        for (const entry of [SI, LSI]) {
          for (const category of CATEGORIES) {
            const cell = getAt(config, `${entry}.${category}`) as JsonObject;
            if (Object.hasOwn(cell, 'horizontal')) {
              removeAt(config, `${entry}.${category}.horizontal`);
            }
          }
        }
      }),
    );
    const expected = sm1Report();
    for (const entry of expected.posts) {
      (entry as { horizontal: object }).horizontal = {};
    }
    (expected.totals as { horizontal: object }).horizontal = {};
    expect(report.seatMatrix).toStrictEqual(expected);
  });
  it('TC-R1-11-26 (b) a split by gender in each cell of a post gives the sums', () => {
    const report = run(
      sm1((config) => {
        for (const category of CATEGORIES) {
          const seats = getAt(config, `${SI}.${category}.seats`);
          setAt(config, `${SI}.${category}.byGender`, { M: seats });
        }
      }),
    );
    expect(report.seatMatrix?.posts[0]?.byGender).toStrictEqual({ M: 100, F: 0, T: 0 });
    expect(report.seatMatrix?.posts[1]).toStrictEqual(sm1Report().posts[1]);
  });
  it('TC-R1-11-26 (partial) a post with a split in only some cells gives invalid_config', () => {
    const report = run(
      sm1((config) => {
        removeAt(config, `${LSI}.EWS.byGender`);
      }),
    );
    expect(report.status).toBe('invalid_config');
    expect(report.errors).toStrictEqual([
      { path: `${LSI}.EWS`, code: 'gender_split_partial', params: {} },
    ]);
    expect(Object.hasOwn(report, 'seatMatrix')).toBe(false);
  });
});

describe('TC-R1-11-27 the committed report files do not change', () => {
  it.each(['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'])(
    'TC-R1-11-27 the report text of %s is the committed report file',
    (code) => {
      const report = runDrive({
        configPath: drivePath(code),
        config: driveBytes(code),
        candidates: driveBytes(code, 'v1.candidates.json'),
        openPoints: rootBytes('open-points.json'),
      });
      expect(reportText(report)).toBe(driveText(code, 'v1.report.json'));
      expect(Object.hasOwn(report, 'seatMatrix')).toBe(false);
    },
  );
});

describe('TC-R1-11-28 a seat error gives the report of an invalid configuration', () => {
  it('TC-R1-11-28 SM1 with si UR seats 41 gives invalid_config with no seat matrix', () => {
    const report = run(
      sm1((config) => {
        setAt(config, `${SI}.UR.seats`, 41);
      }),
    );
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
      errors: [
        {
          path: 'seatMatrix.posts[0].vertical',
          code: 'seat_total_mismatch',
          params: { expected: 100, actual: 101 },
        },
      ],
    });
  });
});

describe('TC-R1-11-29 the seat matrix has no effect on eligibility and fee', () => {
  it('TC-R1-11-29 the reports of K1 and SM1 differ only in contentHash and seatMatrix', () => {
    const plain = run(k1()) as unknown as Record<string, unknown>;
    const seats = run(sm1()) as unknown as Record<string, unknown>;
    const same = [
      'status',
      'driveCode',
      'version',
      'total',
      'passed',
      'failed',
      'results',
      'mismatches',
      'openPointResults',
      'gaps',
      'notConfigured',
      'errors',
    ];
    for (const key of same) {
      expect(seats[key]).toStrictEqual(plain[key]);
    }
    expect(seats.contentHash).not.toBe(plain.contentHash);
    expect(Object.hasOwn(plain, 'seatMatrix')).toBe(false);
    expect(Object.hasOwn(seats, 'seatMatrix')).toBe(true);
  });
});
