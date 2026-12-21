// R1-87 planner decision P3: `drive-config check` reads the master codes of `rules.profileAreas`
// from the masters file of the repository. No database.
import { readFileSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunnerReport } from '@prb/drives';
import { afterAll, describe, expect, it } from 'vitest';
import { runCheck } from '../src/check-command.js';
import { DEFAULT_MASTERS_FILE } from '../src/files.js';
import { recordIo } from './support/cli.js';
import type { RecordedIo } from './support/cli.js';
import { REPO_DRIVES_ROOT, candidateText } from './support/trees.js';

const EFR_FIXTURE = new URL('../../drives/test/fixtures/efr_test/v1.json', import.meta.url);
const REPO_MASTERS = new URL('../../../masters/v1.json', import.meta.url);

const dirs: string[] = [];

afterAll(async () => {
  for (const dir of dirs) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'prb-areas-'));
  dirs.push(dir);
  return dir;
}

/** A drives root with `efr_test/v1.json` (the fixture of R1-87) and 1 candidate. */
async function efrRoot(): Promise<{ root: string; file: string }> {
  const root = await tempDir();
  await mkdir(join(root, 'efr_test'));
  const file = join(root, 'efr_test', 'v1.json');
  await writeFile(file, readFileSync(EFR_FIXTURE));
  const candidate = {
    id: 'c-hill',
    values: {
      birth_date: '2000-06-15',
      gender: 'M',
      category: 'G',
      domicile_state: '36',
      bengali: false,
      hill_area: true,
    },
    expected: {
      overall: 'eligible',
      ageResult: 'meets',
      bandId: 'all',
      fee: { rowId: 'no_fee', online: 0 },
    },
  };
  await writeFile(
    join(root, 'efr_test', 'v1.candidates.json'),
    candidateText('efr_test', 1, [candidate], { gapFields: [] }),
  );
  return { root, file };
}

interface CheckRun extends RecordedIo {
  code: number;
}

async function check(file: string, root: string, mastersFile?: string): Promise<CheckRun> {
  const recorded = recordIo();
  const code =
    mastersFile === undefined
      ? await runCheck(file, root, recorded.io)
      : await runCheck(file, root, recorded.io, mastersFile);
  return { ...recorded, code };
}

function reportOf(run: CheckRun): RunnerReport {
  return JSON.parse(run.stdout()) as RunnerReport;
}

/** Each file under a folder, read as text. */
function sourceTexts(folder: URL): string[] {
  const texts: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) {
      texts.push(readFileSync(join(entry.parentPath, entry.name), 'utf8'));
    }
  }
  return texts;
}

describe('R1-87 drive-config check with the masters file', () => {
  it('TC-R1-87-42 a code that is not in the masters file fails the check', async () => {
    const { root, file } = await efrRoot();
    const masters = JSON.parse(readFileSync(REPO_MASTERS, 'utf8')) as {
      subdivisions: { code: string }[];
      policeStations: { subdivisionCode: string }[];
    };
    masters.subdivisions = masters.subdivisions.filter((row) => row.code !== '68');
    masters.policeStations = masters.policeStations.filter((row) => row.subdivisionCode !== '68');
    const mastersFile = join(await tempDir(), 'masters.json');
    await writeFile(mastersFile, JSON.stringify(masters));

    const refused = await check(file, root, mastersFile);
    expect(refused.code).toBe(2);
    expect(refused.err).toStrictEqual([]);
    expect(reportOf(refused).errors).toStrictEqual([
      {
        path: 'rules.profileAreas[0].subdivisions[3]',
        code: 'unknown_code',
        params: { value: '68' },
      },
    ]);
    expect(refused.stdout()).toContain('"path": "rules.profileAreas[0].subdivisions[3]"');

    const passed = await check(file, root);
    expect(passed.code).toBe(0);
    expect(reportOf(passed).status).toBe('passed');

    // The codes come from the masters file, not from a list in the code.
    const sources = [
      ...sourceTexts(new URL('../../drives/src/', import.meta.url)),
      ...sourceTexts(new URL('../src/', import.meta.url)),
    ];
    for (const text of sources) {
      expect(text).not.toContain("'68'");
      expect(text).not.toContain('"68"');
    }
  });

  it('R1-87 P3 the default masters file is the file of the repository', () => {
    expect(DEFAULT_MASTERS_FILE).toBe(fileURLToPath(REPO_MASTERS));
  });

  it('R1-87 P3 a missing masters file fails closed', async () => {
    const { root, file } = await efrRoot();
    const run = await check(file, root, join(root, 'no-such-masters.json'));
    expect(run.code).toBe(2);
    expect(run.err).toStrictEqual(['masters_file_missing']);
    expect(reportOf(run).errors.map((error) => [error.path, error.code])).toStrictEqual([
      ['rules.profileAreas[0].subdivisions[0]', 'unknown_code'],
      ['rules.profileAreas[0].subdivisions[1]', 'unknown_code'],
      ['rules.profileAreas[0].subdivisions[2]', 'unknown_code'],
      ['rules.profileAreas[0].subdivisions[3]', 'unknown_code'],
    ]);
  });

  it('R1-87 P3 a drive with no profileAreas does not need the masters file', async () => {
    const file = join(REPO_DRIVES_ROOT, 'wbp_cons_2024', 'v2.json');
    const missing = await check(file, REPO_DRIVES_ROOT, join(await tempDir(), 'none.json'));
    const normal = await check(file, REPO_DRIVES_ROOT);
    expect(missing.code).toBe(0);
    expect(missing.err).toStrictEqual([]);
    expect(missing.stdout()).toBe(normal.stdout());
  });
});
