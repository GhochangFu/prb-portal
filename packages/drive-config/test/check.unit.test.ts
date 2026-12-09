// Tests of `drive-config check` in the test process: the exit code, the report on stdout and the
// fixed lines on stderr (design §8.4 step 2, §16).
import { readFileSync } from 'node:fs';
import { mkdir, rm, symlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { reportText, runDrive } from '@prb/drives';
import type { RunnerReport } from '@prb/drives';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_DRIVES_ROOT, runDriveConfigCli } from '../src/index.js';
import { recordIo } from './support/cli.js';
import type { RecordedIo } from './support/cli.js';
import {
  CODE,
  FULL_FEE,
  REPO_DRIVES_ROOT,
  candidateText,
  configPath,
  makeTree,
  passingThree,
  sample,
  sample32,
  sampleExpected32,
  testPoint,
} from './support/trees.js';
import type { JsonObject, TreeDrive } from './support/trees.js';

const roots: string[] = [];

afterAll(async () => {
  for (const root of roots) {
    await rm(root, { recursive: true, force: true });
  }
});

/** A new drives root; it is removed after the tests. */
async function tree(
  drives: readonly TreeDrive[] = [{}],
  openPoints: readonly unknown[] | null = null,
): Promise<string> {
  const root = await makeTree(drives, openPoints);
  roots.push(root);
  return root;
}

interface CheckRun extends RecordedIo {
  code: number;
}

async function cli(argv: readonly string[], env: NodeJS.ProcessEnv = {}): Promise<CheckRun> {
  const recorded = recordIo();
  const code = await runDriveConfigCli(argv, env, recorded.io);
  return { ...recorded, code };
}

/** `drive-config check <v1.json of the drive> --root <root>`. */
async function check(root: string, env: NodeJS.ProcessEnv = {}): Promise<CheckRun> {
  return cli(['check', configPath(root), '--root', root], env);
}

function reportOf(run: CheckRun): RunnerReport {
  return JSON.parse(run.stdout()) as RunnerReport;
}

/** The report of the runner for the exam 32 files of a tree, made in the test process. */
function expectedReport(root: string, withPoints = false): string {
  const path = configPath(root);
  return reportText(
    runDrive({
      configPath: path,
      config: new Uint8Array(readFileSync(path)),
      candidates: new Uint8Array(readFileSync(join(root, CODE, 'v1.candidates.json'))),
      openPoints: withPoints ? new Uint8Array(readFileSync(join(root, 'open-points.json'))) : null,
    }),
  );
}

function errorsOf(report: RunnerReport): [string, string][] {
  return report.errors.map((error) => [error.path, error.code]);
}

/** No line holds a stack trace or an error name (design §16). */
function expectNoTechnicalDetail(run: CheckRun): void {
  for (const line of [...run.out, ...run.err]) {
    expect(line).not.toMatch(/\bat \S*[/\\]/);
    expect(line).not.toContain('Error:');
  }
}

/**
 * C, G, M, West Bengal, service 13/6/0, born 1993-06-15: fails only min_age_after_service (age 30 −
 * 13 = 17; owner decision O4, 2026-12-08: whole years). The birth date is outside the normal band
 * g_mf (owner rule O4, 2026-12-09: inside it no service rule applies).
 */
function o4Candidate(more: JsonObject = {}): JsonObject {
  return {
    id: 'c32-o4',
    values: {
      ...sample32(),
      service_group: 'C',
      service_years: 13,
      service_months: 6,
      birth_date: '1993-06-15',
    },
    expected: {
      overall: 'not_eligible',
      ageResult: 'meets',
      bandId: 'cv',
      fee: FULL_FEE,
      failedRules: ['min_age_after_service'],
    },
    ...more,
  };
}

/** A copy of a candidate with a change. */
function changed(change: (candidate: JsonObject) => void): JsonObject {
  const candidate = sample();
  change(candidate);
  return candidate;
}

/** The bytes of a text. */
function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe('drive-config check', () => {
  it('TC-R1-10-30 (command) a set that passes gives exit code 0 and the report on stdout', async () => {
    const root = await tree([{ candidates: passingThree() }]);
    const run = await check(root);
    expect(run.code).toBe(0);
    expect(run.err).toEqual([]);
    expect(run.stdout()).toBe(expectedReport(root));
    expect(reportOf(run)).toMatchObject({
      status: 'passed',
      driveCode: CODE,
      version: 1,
      total: 3,
      passed: 3,
      failed: 0,
      mismatches: [],
      openPointResults: [],
      gaps: [],
      notConfigured: [],
      errors: [],
    });
    expect(reportOf(run).contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(reportOf(run).results.map((result) => result.id)).toEqual([
      'c32-sample',
      'c32-sample-cv',
      'c32-sample-c-f',
    ]);
  });

  it('TC-R1-10-31 (command) a mismatch gives exit code 1', async () => {
    const root = await tree([
      {
        candidates: [
          { ...sample('c1'), expected: { ...sampleExpected32(), fee: { online: 27000 } } },
          {
            id: 'c2',
            values: { ...sample32(), birth_date: '1993-12-31' },
            expected: sampleExpected32(),
          },
          sample('c3'),
        ],
      },
    ]);
    const run = await check(root);
    expect(run.code).toBe(1);
    expect(run.err).toEqual([]);
    expect(run.stdout()).toBe(expectedReport(root));
    const report = reportOf(run);
    expect(report).toMatchObject({ status: 'failed', total: 3, passed: 1, failed: 2 });
    expect(report.results).toHaveLength(3);
    expect(report.mismatches).toStrictEqual([
      { candidateId: 'c1', path: 'fee.online', expected: 27000, actual: 17000 },
      { candidateId: 'c2', path: 'ageResult', expected: 'meets', actual: 'over_age' },
      { candidateId: 'c2', path: 'overall', expected: 'eligible', actual: 'not_eligible' },
    ]);
  });

  describe('TC-R1-10-32 (command) open points', () => {
    const points = [testPoint('O3'), testPoint('O4')];

    it('TC-R1-10-32 (command) an open point with a legacy difference gives exit code 0', async () => {
      const root = await tree(
        [
          {
            candidates: [
              o4Candidate({ legacy: { overall: 'eligible' }, openPoint: 'O4' }),
              { ...sample('c32-o3'), legacy: { overall: 'eligible' }, openPoint: 'O3' },
              { ...sample('c32-o4-null'), legacy: null, openPoint: 'O4' },
            ],
          },
        ],
        points,
      );
      const run = await check(root);
      expect(run.code).toBe(0);
      expect(run.err).toEqual([]);
      expect(run.stdout()).toBe(expectedReport(root, true));
      const report = reportOf(run);
      expect(report.status).toBe('passed');
      expect(report.openPointResults).toStrictEqual([
        {
          candidateId: 'c32-o4',
          openPoint: 'O4',
          legacy: { overall: 'eligible' },
          actual: { overall: 'not_eligible' },
          differsFromLegacy: true,
        },
        {
          candidateId: 'c32-o3',
          openPoint: 'O3',
          legacy: { overall: 'eligible' },
          actual: { overall: 'eligible' },
          differsFromLegacy: false,
        },
        {
          candidateId: 'c32-o4-null',
          openPoint: 'O4',
          legacy: null,
          actual: null,
          differsFromLegacy: true,
        },
      ]);
    });

    const faults: [string, JsonObject, string, string][] = [
      [
        '(b) legacy without openPoint',
        o4Candidate({ legacy: { overall: 'eligible' } }),
        'candidates[0].openPoint',
        'open_point_missing',
      ],
      [
        '(c) an open point that is not in the list',
        o4Candidate({ legacy: { overall: 'eligible' }, openPoint: 'O99' }),
        'candidates[0].openPoint',
        'unknown_open_point',
      ],
      [
        '(e) openPoint without legacy',
        o4Candidate({ openPoint: 'O4' }),
        'candidates[0].legacy',
        'missing',
      ],
    ];

    it.each(faults)(
      'TC-R1-10-32 (command) %s: a candidate file fault gives exit code 2',
      async (_name, candidate, path, code) => {
        const root = await tree([{ candidates: [candidate] }], points);
        const run = await check(root);
        expect(run.code).toBe(2);
        const report = reportOf(run);
        expect(report.status).toBe('invalid_file');
        expect(errorsOf(report)).toEqual([[path, code]]);
      },
    );
  });

  it('TC-R1-10-33 (command) a configuration with a fault gives exit code 2', async () => {
    const root = await tree([
      {
        edit: (config) => {
          config.closesAt = '2024-02-01T00:00:00+05:30';
          delete config.editWindow;
        },
      },
    ]);
    const run = await check(root);
    expect(run.code).toBe(2);
    expect(run.err).toEqual([]);
    expect(reportOf(run)).toStrictEqual({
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
      errors: [{ path: 'closesAt', code: 'closes_before_opens', params: {} }],
    });
  });

  describe('TC-R1-10-26 (command) a candidate file with a fault gives exit code 2', () => {
    const many = (count: number, prefix: string) =>
      Array.from({ length: count }, (_, index) => sample(`${prefix}-${String(index)}`));
    const text = candidateText(CODE, 1, [sample()]);
    const padded = `${text}${' '.repeat(8_388_609 - bytes(text).length)}`;
    const noGapFields = `${JSON.stringify({
      formatVersion: 1,
      driveCode: CODE,
      version: 1,
      candidates: [sample()],
    })}\n`;
    const faults: [string, TreeDrive, string, string][] = [
      ['(a) bad JSON', { candidates: bytes('{"formatVersion": 1,') }, '', 'invalid_json'],
      [
        '(b) expected.colour',
        {
          candidates: [
            changed((c) => {
              (c.expected as JsonObject).colour = 'red';
            }),
          ],
        },
        'candidates[0].expected.colour',
        'unknown_key',
      ],
      [
        '(c) a repeated id',
        { candidates: [sample('c32-dup'), sample('c32-dup')] },
        'candidates[1].id',
        'duplicate_id',
      ],
      [
        '(d) another drive',
        { more: { driveCode: 'wbp_cons_2024' } },
        'driveCode',
        'candidate_set_mismatch',
      ],
      ['(e) another version', { more: { version: 2 } }, 'version', 'candidate_set_mismatch'],
      ['(f) no candidate', { candidates: [] }, 'candidates', 'invalid_value'],
      ['(g) 5,001 candidates', { candidates: many(5001, 'c32-g') }, 'candidates', 'too_large'],
      [
        '(h) no expected',
        {
          candidates: [
            changed((c) => {
              delete c.expected;
            }),
          ],
        },
        'candidates[0].expected',
        'missing',
      ],
      [
        '(i) expected without fee',
        {
          candidates: [
            changed((c) => {
              delete (c.expected as JsonObject).fee;
            }),
          ],
        },
        'candidates[0].expected.fee',
        'missing',
      ],
      ['(j) the id c32 g', { candidates: [sample('c32 g')] }, 'candidates[0].id', 'invalid_value'],
      ['(l) 8,388,609 bytes', { candidates: bytes(padded) }, '', 'file_too_large'],
      ['(m) no gapFields', { candidates: bytes(noGapFields) }, 'gapFields', 'missing'],
      [
        '(n) gapFields no_such_field',
        { more: { gapFields: ['no_such_field'] } },
        'gapFields[0]',
        'invalid_value',
      ],
      [
        'TC-R1-10-90 (a) gapFields without service_group',
        { more: { gapFields: ['category', 'gender', 'domicile_state'] } },
        'gapFields',
        'gap_field_missing',
      ],
    ];

    it.each(faults)('TC-R1-10-26 (command) %s', async (_name, drive, path, code) => {
      const root = await tree([drive]);
      const run = await check(root);
      expect(run.code).toBe(2);
      expect(run.err).toEqual([]);
      const report = reportOf(run);
      expect(report).toMatchObject({ status: 'invalid_file', total: 0, results: [] });
      expect(errorsOf(report)).toEqual([[path, code]]);
    });

    it('TC-R1-10-26 (command) (g, l) the limits are in the params', async () => {
      const tooMany = reportOf(await check(await tree([faults[6]?.[1] ?? {}])));
      expect(tooMany.errors).toEqual([
        { path: 'candidates', code: 'too_large', params: { max: 5000 } },
      ]);
      const tooLarge = reportOf(await check(await tree([faults[10]?.[1] ?? {}])));
      expect(tooLarge.errors).toEqual([
        { path: '', code: 'file_too_large', params: { max: 8388608 } },
      ]);
    });

    it('TC-R1-10-26 (command) (k) exactly 5,000 valid candidates give exit code 0', async () => {
      const root = await tree([{ candidates: many(5000, 'c32-k') }]);
      const run = await check(root);
      expect(run.code).toBe(0);
      expect(reportOf(run)).toMatchObject({ status: 'passed', total: 5000, passed: 5000 });
    });
  });

  it('TC-R1-10-34 (command) a gap gives exit code 1', async () => {
    const root = await tree([
      {
        edit: (config) => {
          const age = (config.rules as JsonObject).age as JsonObject;
          age.bands = (age.bands as JsonObject[]).filter((band) => band.id !== 'ct');
        },
        more: { gapFields: ['category', 'gender', 'domicile_state', 'service_group'] },
      },
    ]);
    const run = await check(root);
    expect(run.code).toBe(1);
    const report = reportOf(run);
    expect(report.status).toBe('failed');
    expect(report.mismatches).toEqual([]);
    expect(report.gaps).toHaveLength(12);
    for (const gap of report.gaps) {
      expect(gap.ageResult).toBe('no_band');
      expect(['C', 'T']).toContain(gap.values.category);
      expect(gap.values.service_group).toBe('N');
    }
  });

  describe('TC-R1-10-35 fixed lines', () => {
    it('TC-R1-10-35 a path that does not exist gives exit code 2 and the line file not found', async () => {
      const root = await tree();
      const run = await cli(['check', configPath(root, CODE, 7), '--root', root]);
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err).toEqual(['file not found']);
      const nothing = join(root, 'nothing');
      const noRoot = await cli(['check', configPath(nothing), '--root', nothing]);
      expect(noRoot.code).toBe(2);
      expect(noRoot.err).toEqual(['file not found']);
      expectNoTechnicalDetail(run);
    });

    it('TC-R1-10-35 an unknown option gives exit code 2 and a line unknown option', async () => {
      const root = await tree();
      const run = await cli(['check', configPath(root), '--root', root, '--force']);
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err[0]).toMatch(/^unknown option/);
      expect(run.err.join('\n')).not.toContain('--force');
      expectNoTechnicalDetail(run);
    });

    it.each([
      ['no file argument', ['check']],
      ['2 file arguments', ['check', 'a/v1.json', 'b/v1.json']],
      ['no command', []],
      ['an unknown command', ['publish', 'kp_cons_2024/v1.json']],
      ['--root without a value', ['check', 'kp_cons_2024/v1.json', '--root']],
    ])('TC-R1-10-35 %s gives exit code 2 and the usage line', async (_name, argv) => {
      const run = await cli(argv);
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err.some((line) => line.startsWith('usage: '))).toBe(true);
      expectNoTechnicalDetail(run);
    });

    it('TC-R1-10-35 (more) a configuration without a candidate file gives test_candidates_missing', async () => {
      const root = await tree([{ candidates: null }]);
      const run = await check(root);
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err).toEqual(['test_candidates_missing']);

      // A configuration with a fault: the report shows the fault.
      const faulty = await tree([{ candidates: null, edit: (config) => (config.version = 2) }]);
      const run2 = await check(faulty);
      expect(run2.code).toBe(2);
      expect(reportOf(run2).status).toBe('invalid_config');
      expect(run2.err).toEqual([]);
    });

    it('TC-R1-10-35 (more) a relative path is resolved against INIT_CWD', async () => {
      const root = await tree();
      const fromRoot = await cli(['check', `${CODE}/v1.json`, '--root', root], { INIT_CWD: root });
      expect(fromRoot.code).toBe(0);
      const parent = dirname(root);
      const relativeRoot = await cli(
        ['--', 'check', join(basename(root), CODE, 'v1.json'), '--root', basename(root)],
        { INIT_CWD: parent },
      );
      expect(relativeRoot.code).toBe(0);
      expect(relativeRoot.stdout()).toBe(fromRoot.stdout());
    });

    it('TC-R1-10-35 (more) the default root is the folder drives/ of the repository', async () => {
      expect(DEFAULT_DRIVES_ROOT).toBe(REPO_DRIVES_ROOT);
      // A file of the default root passes the file rule; the same file with another root does not.
      const inDefault = await cli(['check', `${CODE}/v999999.json`], {
        INIT_CWD: REPO_DRIVES_ROOT,
      });
      expect(inDefault.err).toEqual(['file not found']);
      const root = await tree();
      const otherRoot = await cli(['check', `${CODE}/v999999.json`, '--root', root], {
        INIT_CWD: REPO_DRIVES_ROOT,
      });
      expect(otherRoot.err).toEqual(['invalid_file_name']);
    });
  });

  describe('TC-R1-10-57 (check) the file rule', () => {
    it('TC-R1-10-57 (check) a path outside the root gives invalid_file_name and reads no file', async () => {
      const root = await tree();
      const passwd = await cli(['check', '../../etc/passwd', '--root', root], {
        INIT_CWD: join(root, CODE),
      });
      expect(passwd.code).toBe(2);
      expect(passwd.out).toEqual([]);
      expect(passwd.err).toEqual(['invalid_file_name']);

      // A valid set outside the root: the command does not read it.
      const outside = await tree([{ candidates: passingThree() }]);
      const viaParent = await cli([
        'check',
        join(root, '..', basename(outside), CODE, 'v1.json'),
        '--root',
        root,
      ]);
      expect(viaParent.code).toBe(2);
      expect(viaParent.out).toEqual([]);
      expect(viaParent.err).toEqual(['invalid_file_name']);
    });

    it('TC-R1-10-57 (check) a symbolic link that points outside the root gives invalid_file_name', async () => {
      const outside = await tree([{ candidates: passingThree() }], [testPoint('O3')]);

      const linkedFile = await tree([]);
      await mkdir(join(linkedFile, CODE));
      await symlink(configPath(outside), configPath(linkedFile));
      const run = await check(linkedFile);
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err).toEqual(['invalid_file_name']);

      const linkedFolder = await tree([]);
      await symlink(join(outside, CODE), join(linkedFolder, CODE));
      expect((await check(linkedFolder)).err).toEqual(['invalid_file_name']);

      const linkedCandidates = await tree([{ candidates: null }]);
      await symlink(
        join(outside, CODE, 'v1.candidates.json'),
        join(linkedCandidates, CODE, 'v1.candidates.json'),
      );
      const candidatesRun = await check(linkedCandidates);
      expect(candidatesRun.out).toEqual([]);
      expect(candidatesRun.err).toEqual(['invalid_file_name']);

      const linkedPoints = await tree();
      await symlink(join(outside, 'open-points.json'), join(linkedPoints, 'open-points.json'));
      const pointsRun = await check(linkedPoints);
      expect(pointsRun.out).toEqual([]);
      expect(pointsRun.err).toEqual(['invalid_file_name']);
    });

    it.each([
      ['a candidate file', `${CODE}/v1.candidates.json`],
      ['a version with a 0', `${CODE}/v01.json`],
      ['3 segments', `x/${CODE}/v1.json`],
      ['1 segment', 'v1.json'],
      ['the root', '.'],
      ['a folder ..', `../${CODE}/v1.json`],
    ])('TC-R1-10-57 (check) %s gives invalid_file_name before a read', async (_name, relative) => {
      const root = await tree();
      const run = await cli(['check', relative, '--root', root], { INIT_CWD: root });
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err).toEqual(['invalid_file_name']);
    });

    it('TC-R1-10-57 (check) a folder with the name of a configuration file is not found', async () => {
      const root = await tree([]);
      await mkdir(configPath(root), { recursive: true });
      const run = await check(root);
      expect(run.code).toBe(2);
      expect(run.err).toEqual(['file not found']);
    });

    it('TC-R1-10-57 (check) no output line holds the password of MIGRATION_DATABASE_URL', async () => {
      const password = ['Pw', String(process.pid), 'a@b'].join('-');
      const url = `postgres://prb_migrator:${encodeURIComponent(password)}@127.0.0.1:1/prb_central`;
      const root = await tree(
        [
          {
            more: {
              notConfigured: [
                {
                  id: 'msp_from_year_min',
                  source: 'doc 07 §6',
                  openPoint: 'O19',
                  note: `raw ${password} url ${url}`,
                },
              ],
            },
          },
        ],
        [testPoint('O19')],
      );
      const run = await check(root, { MIGRATION_DATABASE_URL: url });
      expect(run.code).toBe(0);
      const text = [...run.out, ...run.err].join('\n');
      expect(text).not.toContain(password);
      expect(text).not.toContain(encodeURIComponent(password));
      expect(text).not.toContain('postgres://prb_migrator');
      // The report stays JSON.
      expect(reportOf(run).notConfigured).toHaveLength(1);
    });
  });
});
