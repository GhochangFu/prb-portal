import { describe, expect, it } from 'vitest';
import { loadDriveConfig } from '../src/loader.js';
import { reportText } from '../src/report.js';
import { runDrive } from '../src/runner.js';
import type { RunnerReport } from '../src/types.js';
import { edited, setAt } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import { driveBytes, drivePath, driveText, rootBytes } from './support/files.js';
import {
  LSI,
  PL,
  SEAT_DRIVE,
  SI,
  k1,
  pickList,
  singleObcCandidates,
  sm1,
  so1,
  sox,
} from './support/seat-matrix.js';

/**
 * A run of a copy of `kp_si_2023` with its committed candidates (or `candidates`) and open points.
 * A single-form copy has the pick-list `PL.O`: it runs with `singleObcCandidates()`.
 */
function run(
  copy: FileCopy,
  candidates: Uint8Array = driveBytes(SEAT_DRIVE, 'v1.candidates.json'),
): RunnerReport {
  return runDrive({
    configPath: copy.path,
    config: copy.bytes,
    candidates,
    openPoints: rootBytes('open-points.json'),
  });
}

/** The seat matrix of SO1 in the report (TC-R1-89-02), written in its key order. */
function so1Report() {
  return {
    posts: [
      {
        post: 'si',
        total: 100,
        vertical: { UR: 40, SC: 22, ST: 6, OBC: 17, EWS: 15 },
        horizontal: { exsm: 3, cv: 6, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
        byGender: null,
      },
      {
        post: 'lsi',
        total: 20,
        vertical: { UR: 8, SC: 4, ST: 1, OBC: 4, EWS: 3 },
        horizontal: { exsm: 0, cv: 1, hg_nvf: 0, msp: 0, sports: 0, others: 0 },
        byGender: { M: 0, F: 20, T: 0 },
      },
    ],
    totals: {
      total: 120,
      vertical: { UR: 48, SC: 26, ST: 7, OBC: 21, EWS: 18 },
      horizontal: { exsm: 3, cv: 7, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
    },
  };
}

/** The seat matrix of SM1 in the report (a copy of the function of the R1-11 report test). */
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

describe('TC-R1-89-02 the report of the single form', () => {
  it('TC-R1-89-02 SO1 passes and its report has the single-form totals in a fixed key order', () => {
    const report = run(so1(), singleObcCandidates());
    expect(report.errors).toStrictEqual([]);
    expect(report.status).toBe('passed');
    expect(report.seatMatrix).toStrictEqual(so1Report());
    const text = JSON.stringify(report.seatMatrix);
    expect(text).toBe(JSON.stringify(so1Report()));
    expect(text).not.toContain('OBC-A');
    expect(text).not.toContain('OBC-B');
    expect(Object.keys(report).at(-1)).toBe('seatMatrix');
  });
});

describe('TC-R1-89-10 (report) the split by gender of a post over the 5 cells', () => {
  it('TC-R1-89-10 (a) (report) the lsi post of SO1 has the sum of the 5 splits', () => {
    expect(run(so1(), singleObcCandidates()).seatMatrix?.posts[1]?.byGender).toStrictEqual({
      M: 0,
      F: 20,
      T: 0,
    });
  });

  it('TC-R1-89-10 (e) (report) the si post with a split in each of the 5 cells', () => {
    const report = run(
      so1((config: JsonObject) => {
        setAt(config, `${SI}.UR.byGender`, { M: 40 });
        setAt(config, `${SI}.SC.byGender`, { M: 22 });
        setAt(config, `${SI}.ST.byGender`, { M: 6 });
        setAt(config, `${SI}.OBC.byGender`, { M: 17 });
        setAt(config, `${SI}.EWS.byGender`, { M: 15 });
      }),
      singleObcCandidates(),
    );
    expect(report.errors).toStrictEqual([]);
    expect(report.seatMatrix?.posts[0]?.byGender).toStrictEqual({ M: 100, F: 0, T: 0 });
  });

  it('TC-R1-89-10 (f) (report) the lsi OBC cell with women and third gender', () => {
    const report = run(
      so1((config: JsonObject) => {
        setAt(config, `${LSI}.OBC.byGender`, { F: 2, T: 2 });
      }),
      singleObcCandidates(),
    );
    expect(report.errors).toStrictEqual([]);
    expect(report.seatMatrix?.posts[1]?.byGender).toStrictEqual({ M: 0, F: 18, T: 2 });
  });
});

describe('TC-R1-89-17 the seat matrix changes only its own report key', () => {
  it('TC-R1-89-17 the reports of K1, SM1 and SO1 differ only in contentHash and seatMatrix', () => {
    const plain = run(k1());
    const split = run(sm1());
    // Owner answer Q4 of #118: SO1 has the pick-list PL.O, so it is compared with K1 with PL.O.
    const plainSingle = run(edited(SEAT_DRIVE, pickList(PL.O)), singleObcCandidates());
    const single = run(so1(), singleObcCandidates());
    const keys = [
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
    ] as const;
    for (const key of keys) {
      expect(split[key]).toStrictEqual(plain[key]);
      expect(single[key]).toStrictEqual(plainSingle[key]);
    }
    expect(new Set([plain.contentHash, split.contentHash, single.contentHash]).size).toBe(3);
    expect(split.seatMatrix).toStrictEqual(sm1Report());
    const text = JSON.stringify(split.seatMatrix);
    expect(text).toBe(JSON.stringify(sm1Report()));
    expect(text).not.toContain('"OBC":');
  });
});

describe('TC-R1-89-18 the largest single-form seat matrix', () => {
  it('TC-R1-89-18 SOX loads and its totals are exact integers', () => {
    const copy = sox();
    expect(copy.bytes.length).toBeLessThan(1_048_576);
    const loaded = loadDriveConfig(copy.bytes, copy.path);
    expect(loaded.ok ? [] : loaded.errors).toStrictEqual([]);
    const matrix = run(copy, singleObcCandidates()).seatMatrix;
    expect(matrix?.posts).toHaveLength(50);
    for (const entry of matrix?.posts ?? []) {
      expect(entry.vertical).toStrictEqual({ UR: 0, SC: 0, ST: 0, OBC: 1_000_000, EWS: 0 });
      expect(entry.byGender).toStrictEqual({ M: 1_000_000, F: 0, T: 0 });
    }
    expect(matrix?.totals.total).toBe(50_000_000);
    expect(matrix?.totals.vertical).toStrictEqual({
      UR: 0,
      SC: 0,
      ST: 0,
      OBC: 50_000_000,
      EWS: 0,
    });
    expect(matrix?.totals.horizontal.k01).toBe(2_500_000);
  });
});

const COMMITTED: [string, number][] = [
  ['kp_si_2023', 1],
  ['kp_cons_2024', 1],
  ['kp_cons_2024', 2],
  ['wbp_cons_2024', 1],
  ['wbp_cons_2024', 2],
  ['wbp_si_2024', 1],
  ['wbp_si_2024', 2],
];

describe('TC-R1-89-16 the committed drive files give the same results', () => {
  it.each(COMMITTED)(
    'TC-R1-89-16 %s v%i: the load, the content hash and the report text',
    (code, n) => {
      const name = `v${String(n)}`;
      const config = driveBytes(code, `${name}.json`);
      const path = drivePath(code, `${name}.json`);
      const committed = driveText(code, `${name}.report.json`);
      const loaded = loadDriveConfig(config, path);
      expect(loaded.ok ? [] : loaded.errors).toStrictEqual([]);
      expect(loaded.ok && loaded.contentHash).toBe(
        (JSON.parse(committed) as { contentHash: string }).contentHash,
      );
      expect(loaded.ok && loaded.facts.seatMatrix).toBeNull();
      const report = runDrive({
        configPath: path,
        config,
        candidates: driveBytes(code, `${name}.candidates.json`),
        openPoints: rootBytes('open-points.json'),
      });
      expect(reportText(report)).toBe(committed);
      expect(Object.hasOwn(report, 'seatMatrix')).toBe(false);
    },
  );
});
