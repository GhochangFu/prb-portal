// A drives root for a test: a new temporary folder with copies of the committed exam 32
// configuration, with edits, and with a candidate file made by the test.
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODE, sample32 } from '../../src/test-support/versions.js';
import type { JsonObject, TreeDrive } from '../../src/test-support/versions.js';

// The builders of exam 32 moved to the subpath `@prb/drive-config/test-support` (R1-29).
export { CODE, base32, sample32 } from '../../src/test-support/versions.js';
export type { JsonObject, TreeDrive } from '../../src/test-support/versions.js';

/** The folder `drives/` of the repository. */
export const REPO_DRIVES_ROOT = fileURLToPath(new URL('../../../../drives/', import.meta.url));

/** The committed exam 32 configuration as an object (a new copy for each call). */
export function committed32(): JsonObject {
  return JSON.parse(readFileSync(join(REPO_DRIVES_ROOT, CODE, 'v1.json'), 'utf8')) as JsonObject;
}

/**
 * The `gapFields` of the committed exam 32 candidate file. Each configuration of a tree is a copy of
 * exam 32, so each field of a band or fee `when` is in the list (TC-R1-10-90).
 */
const GAP_FIELDS_32: readonly string[] = ['category', 'gender', 'domicile_state', 'service_group'];

/** The text of a candidate file (the `gapFields` of exam 32 unless `more` gives them). */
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
    gapFields: GAP_FIELDS_32,
    candidates,
    ...more,
  };
  return `${JSON.stringify(file, null, 2)}\n`;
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
    // C, born 1990-06-15: outside the normal band g_mf, so the service band cv applies (owner
    // rule O4, 2026-12-09).
    {
      id: 'c32-sample-cv',
      values: { ...sample32(), service_group: 'C', service_years: 5, birth_date: '1990-06-15' },
      expected: { overall: 'eligible', ageResult: 'meets', bandId: 'cv', fee: FULL_FEE },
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

/**
 * R1-90: the legacy template and a `pdf` block of `count` text lines with `maxLength` 200. With 14
 * lines, the longest values cannot fit page 2 (`legacy_layout_overflow` at upload and at publish).
 */
export function longPdf(config: JsonObject, count = 14): void {
  config.templates = { applicationPdf: 'application_pdf_legacy' };
  config.formTitle = { en: 'TEST APPLICATION FORM' };
  const form = (config.rules as JsonObject).form as JsonObject;
  const fields = form.fields as JsonObject[];
  const lines: JsonObject[] = [];
  for (let index = 1; index <= count; index += 1) {
    const id = `long_${String(index)}`;
    fields.push({
      id,
      section: 'service',
      type: 'text',
      label: { en: `Long ${String(index)}`, bn: 'দীর্ঘ' },
      required: false,
      maxLength: 200,
    });
    lines.push({ field: id, label: { en: 'Long', bn: 'দীর্ঘ' } });
  }
  config.pdf = { examinations: ['madhyamik'], lines };
}
