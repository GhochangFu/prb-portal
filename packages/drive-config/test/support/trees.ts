// A drives root for a test: a new temporary folder with copies of the committed exam 32
// configuration, with edits, and with a candidate file made by the test.
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A JSON object of a test copy. */
export interface JsonObject {
  [key: string]: unknown;
}

/** The folder `drives/` of the repository. */
export const REPO_DRIVES_ROOT = fileURLToPath(new URL('../../../../drives/', import.meta.url));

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

/** The committed exam 32 configuration as an object (a new copy for each call). */
export function committed32(): JsonObject {
  return JSON.parse(readFileSync(join(REPO_DRIVES_ROOT, CODE, 'v1.json'), 'utf8')) as JsonObject;
}

/**
 * The `gapFields` of the committed candidate file of each acceptance drive. Each field of a band or
 * fee `when` must be in the list (TC-R1-10-90).
 */
const COMMITTED_GAP_FIELDS: Readonly<Record<string, readonly string[]>> = {
  kp_si_2023: ['category', 'gender', 'domicile_state', 'departmental'],
  kp_cons_2024: ['category', 'gender', 'domicile_state', 'service_group'],
  wbp_si_2024: ['category', 'gender', 'domicile_state', 'departmental'],
  wbp_cons_2024: ['category', 'gender', 'domicile_state', 'service_group'],
};

/** The text of a candidate file (the committed `gapFields` of the drive unless `more` gives them). */
export function candidateText(
  code: string,
  version: number,
  candidates: readonly unknown[],
  more: Record<string, unknown> = {},
): string {
  const file = {
    formatVersion: 1,
    driveCode: code,
    version,
    gapFields: COMMITTED_GAP_FIELDS[code] ?? [],
    candidates,
    ...more,
  };
  return `${JSON.stringify(file, null, 2)}\n`;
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

export const FULL_FEE = { rowId: 'fee_full', online: 17000, esahaj: 19300 };
export const SC_ST_FEE = { rowId: 'fee_sc_st', online: 2000, esahaj: 4300 };

/** The expected result of `c32-sample` (the 4 required keys). */
export function sampleExpected32(): Record<string, unknown> {
  return { overall: 'eligible', ageResult: 'meets', bandId: 'g_mf', fee: FULL_FEE };
}

/** The candidate `c32-sample` (or a copy with another id). */
export function sample(id = 'c32-sample'): JsonObject {
  return { id, values: sample32(), expected: sampleExpected32() };
}

/** 3 candidates whose expected result is equal to the runner result. */
export function passingThree(): JsonObject[] {
  return [
    sample(),
    {
      id: 'c32-sample-h',
      values: { ...sample32(), service_group: 'H', service_years: 5 },
      expected: { overall: 'eligible', ageResult: 'meets', bandId: 'hg_g_mf', fee: FULL_FEE },
    },
    {
      id: 'c32-sample-c-f',
      values: { ...sample32(), category: 'C', gender: 'F' },
      expected: { overall: 'eligible', ageResult: 'meets', bandId: 'ct', fee: SC_ST_FEE },
    },
  ];
}

/** An open point of a test list. */
export function testPoint(id: string): JsonObject {
  return {
    id,
    source: 'doc 07 §8 point 4',
    drives: [CODE],
    current: 'The text of the current state.',
    question: 'The question for the owner?',
    options: ['A: the first option.', 'B: the second option.'],
    recommendation: 'A.',
  };
}

/** The text of an open point list. */
export function openPointText(points: readonly unknown[]): string {
  return `${JSON.stringify({ formatVersion: 1, points }, null, 2)}\n`;
}

/** The configuration of 1 drive of a tree, as text. */
export function configText(drive: TreeDrive): string {
  const code = drive.code ?? CODE;
  const version = drive.version ?? 1;
  const config = committed32();
  config.driveCode = code;
  config.version = version;
  (config.rules as JsonObject).version = `${code}.v${String(version)}`;
  drive.edit?.(config);
  return `${JSON.stringify(config, null, 2)}\n`;
}

/** Writes the files of 1 drive into a drives root. */
export async function writeDrive(root: string, drive: TreeDrive): Promise<void> {
  const code = drive.code ?? CODE;
  const version = drive.version ?? 1;
  const folder = join(root, code);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, `v${String(version)}.json`), configText(drive));
  const candidates = drive.candidates === undefined ? [sample()] : drive.candidates;
  if (candidates === null) {
    return;
  }
  const bytes =
    candidates instanceof Uint8Array
      ? candidates
      : candidateText(code, version, candidates, drive.more);
  await writeFile(join(folder, `v${String(version)}.candidates.json`), bytes);
}

/**
 * Writes a drives root in a new temporary folder and gives its path. `openPoints`: the points of
 * `open-points.json` (`null`: no file).
 */
export async function makeTree(
  drives: readonly TreeDrive[] = [{}],
  openPoints: readonly unknown[] | null = null,
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'prb-drives-'));
  for (const drive of drives) {
    await writeDrive(root, drive);
  }
  if (openPoints !== null) {
    await writeFile(join(root, 'open-points.json'), openPointText(openPoints));
  }
  return root;
}

/** The path of the configuration file of a drive in a tree. */
export function configPath(root: string, code = CODE, version = 1): string {
  return join(root, code, `v${String(version)}.json`);
}
