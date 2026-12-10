// The test versions of exam 32 (`kp_cons_2024`) and a builder of an edited version, for tests only
// (R1-10, R1-29). The app sources cannot import this subpath (repo test of R1-29 Task 8).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeUtf8, runDrive } from '@prb/drives';
import type { DriveFileSet } from '../files.js';

/** A JSON object of a test copy. */
export interface JsonObject {
  [key: string]: unknown;
}

/** The drive code of exam 32. */
export const CODE = 'kp_cons_2024';

/** 1 drive of a test tree. */
export interface TreeDrive {
  /** The folder and the drive code (default `kp_cons_2024`). */
  code?: string;
  /** The version (default 1). */
  version?: number;
  /** A change of the configuration (after the drive code and the version are set). */
  edit?: (config: JsonObject) => void;
  /**
   * The candidate file: a list of candidates (the file is made with `candidateText`), the bytes
   * of the file, or `null` for no candidate file. Default: the candidate `c32-sample`.
   */
  candidates?: readonly unknown[] | Uint8Array | null;
  /** More root keys of the candidate file (they replace the keys of `candidateText`). */
  more?: Record<string, unknown>;
}

/** The base values of a test candidate of exam 32. */
export function base32(): Record<string, unknown> {
  return {
    ews: false,
    service_group: 'N',
    service_years: 0,
    service_months: 0,
    service_days: 0,
    nco: false,
    msp: false,
    class_x_year: 2015,
    hs_passed: true,
    hs_year: 2017,
  };
}

/** The values of `c32-sample`: base values, M, G, West Bengal, born 1999-06-15. */
export function sample32(): Record<string, unknown> {
  return {
    ...base32(),
    gender: 'M',
    category: 'G',
    domicile_state: '36',
    birth_date: '1999-06-15',
  };
}

/** The fee of the row `fee_full` with an application fee of 16000 paise (TC-R1-10-21). */
export const FULL_FEE_16000 = { rowId: 'fee_full', online: 18000, esahaj: 20300 };

/** Sets the application fee of the row `fee_full` (rows[1]) of a configuration. */
export function setFullFee(config: JsonObject, paise: number): void {
  const fee = (config.rules as JsonObject).fee as JsonObject;
  const row = (fee.rows as JsonObject[])[1];
  if (row?.id !== 'fee_full') {
    throw new Error('rows[1] is not fee_full');
  }
  row.applicationFee = paise;
}

/** The candidate `c32-sample` of a configuration whose row `fee_full` has another fee. */
export function sampleWithFee(fee: Record<string, unknown>, id = 'c32-sample'): JsonObject {
  return {
    id,
    values: sample32(),
    expected: { overall: 'eligible', ageResult: 'meets', bandId: 'g_mf', fee },
  };
}

/**
 * The corrigendum `v2` of TC-R1-10-21: `closesAt` 2024-03-31T23:59:59+05:30 and the application
 * fee 16000 of `fee_full`, with a candidate that matches it.
 */
export function corrigendum(version = 2, code = CODE): TreeDrive {
  return {
    code,
    version,
    edit: (config) => {
      config.closesAt = '2024-03-31T23:59:59+05:30';
      setFullFee(config, 16000);
    },
    candidates: [sampleWithFee(FULL_FEE_16000)],
  };
}

/** A version 3 of exam 32: the corrigendum and another advertisement number. */
export function thirdVersion(): TreeDrive {
  return {
    version: 3,
    edit: (config) => {
      config.closesAt = '2024-03-31T23:59:59+05:30';
      config.advertisementNo = 'KPCONSLADYCONS24/C2';
      setFullFee(config, 16000);
    },
    candidates: [sampleWithFee(FULL_FEE_16000)],
  };
}

function readJson(path: string): JsonObject {
  return JSON.parse(readFileSync(path, 'utf8')) as JsonObject;
}

function jsonBytes(value: unknown): Uint8Array {
  return encodeUtf8(`${JSON.stringify(value, null, 2)}\n`);
}

/**
 * The files of a new version of a drive: the committed `v1` files of `<root>/<driveCode>` with
 * `version` and `rules.version` set and `edit` applied. The expected values of each candidate are
 * written again from the result of the runner for the changed rules, so the candidates pass. This
 * is fixture data, not an acceptance test. Throws when the edited version does not pass.
 */
export function editedVersionFiles(input: {
  root: string;
  driveCode: string;
  version: number;
  edit: (config: JsonObject) => void;
}): DriveFileSet {
  const { root, driveCode, version } = input;
  const folder = join(root, driveCode);
  const config = readJson(join(folder, 'v1.json'));
  config.version = version;
  (config.rules as JsonObject).version = `${driveCode}.v${String(version)}`;
  input.edit(config);
  const file = readJson(join(folder, 'v1.candidates.json'));
  file.version = version;
  const pointsPath = join(root, 'open-points.json');
  const files = {
    configPath: join(folder, `v${String(version)}.json`),
    config: jsonBytes(config),
    openPoints: existsSync(pointsPath) ? new Uint8Array(readFileSync(pointsPath)) : null,
  };
  const first = runDrive({ ...files, candidates: jsonBytes(file) });
  const candidates = file.candidates as JsonObject[];
  candidates.forEach((candidate, index) => {
    const result = first.results[index];
    if (result === undefined) {
      throw new Error('edited version: no result');
    }
    const view = JSON.parse(JSON.stringify(result)) as JsonObject;
    const expected = candidate.expected as JsonObject;
    for (const key of Object.keys(expected)) {
      expected[key] = view[key] ?? null;
    }
  });
  const result = { ...files, candidates: jsonBytes(file) };
  if (runDrive(result).status !== 'passed') {
    throw new Error('edited version: the candidates do not pass');
  }
  return result;
}
