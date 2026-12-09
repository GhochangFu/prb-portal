// Tests of `drive-config open-points` in the test process: the list of questions for the owner,
// with the test candidates whose result differs from the legacy result (design §8.3, §11.4).
import { readFileSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { OpenPoint, RunnerReport } from '@prb/drives';
import { afterAll, describe, expect, it } from 'vitest';
import { openPointsMarkdown, runDriveConfigCli } from '../src/index.js';
import { recordIo } from './support/cli.js';
import type { RecordedIo } from './support/cli.js';
import { CODE, REPO_DRIVES_ROOT, makeTree, sample, testPoint } from './support/trees.js';
import type { TreeDrive } from './support/trees.js';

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

interface Run extends RecordedIo {
  code: number;
}

async function cli(argv: readonly string[], env: NodeJS.ProcessEnv = {}): Promise<Run> {
  const recorded = recordIo();
  const code = await runDriveConfigCli(argv, env, recorded.io);
  return { ...recorded, code };
}

/** The committed open point list. */
function committedPoints(): OpenPoint[] {
  const file = JSON.parse(readFileSync(join(REPO_DRIVES_ROOT, 'open-points.json'), 'utf8')) as {
    points: OpenPoint[];
  };
  return file.points;
}

/** The lines of each part (`### O<n>: ...` up to the next part), by point id. */
function partsOf(lines: readonly string[]): Map<string, string[]> {
  const parts = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of lines) {
    const heading = /^### (O[0-9]+): /.exec(line);
    if (heading?.[1] !== undefined) {
      current = [line];
      parts.set(heading[1], current);
    } else if (current !== null) {
      current.push(line);
    }
  }
  return parts;
}

/** The text after `<label>: ` of the one line of a part that starts with it. */
function lineOf(part: readonly string[], label: string): string {
  const found = part.filter((line) => line.startsWith(`${label}: `));
  expect(found, label).toHaveLength(1);
  return (found[0] ?? '').slice(label.length + 2);
}

/** The list lines after the line `Options:` of a part. */
function optionsOf(part: readonly string[]): string[] {
  const start = part.indexOf('Options:');
  expect(start).toBeGreaterThan(0);
  const rest = part.slice(start + 1);
  const first = rest.findIndex((line) => line.startsWith('- '));
  const options: string[] = [];
  for (const line of rest.slice(first)) {
    if (!line.startsWith('- ')) {
      break;
    }
    options.push(line.slice(2));
  }
  return options;
}

/** The `<drive>/<candidate id>` of each committed candidate with the open point `point`. */
function committedCandidatesOf(point: string, legacy: 'null' | 'any'): string[] {
  const ids: string[] = [];
  const folders = ['kp_cons_2024', 'kp_si_2023', 'wbp_cons_2024', 'wbp_si_2024'];
  for (const folder of folders) {
    const file = JSON.parse(
      readFileSync(join(REPO_DRIVES_ROOT, folder, 'v1.candidates.json'), 'utf8'),
    ) as { candidates: { id: string; openPoint?: string; legacy?: unknown }[] };
    for (const candidate of file.candidates) {
      if (candidate.openPoint === point && (legacy === 'any' || candidate.legacy === null)) {
        ids.push(`${folder}/${candidate.id}`);
      }
    }
  }
  return ids;
}

describe('drive-config open-points', () => {
  it('TC-R1-10-36 (owner list) the command prints the 20 open points with options, a recommendation and the decision', async () => {
    // No --root: the folder drives/ of the repository.
    const run = await cli(['open-points']);
    expect(run.code).toBe(0);
    expect(run.err).toEqual([]);
    const headings = run.out.filter((line) => line.startsWith('### O'));
    expect(headings).toHaveLength(20);
    const points = committedPoints();
    expect(points.map((point) => point.id)).toEqual(
      Array.from({ length: 20 }, (_, index) => `O${String(index + 1)}`),
    );
    expect(headings).toEqual(points.map((point) => `### ${point.id}: ${point.question}`));
    const parts = partsOf(run.out);
    for (const point of points) {
      const part = parts.get(point.id) ?? [];
      expect(lineOf(part, 'Source')).toBe(point.source);
      expect(lineOf(part, 'Drives')).toBe(point.drives.join(', '));
      expect(lineOf(part, 'Now')).toBe(point.current);
      const options = optionsOf(part);
      expect(options.length).toBeGreaterThanOrEqual(2);
      expect(options).toEqual(point.options);
      options.forEach((option, index) => {
        expect(option.startsWith(`${'ABCDE'.charAt(index)}: `)).toBe(true);
      });
      expect(lineOf(part, 'Recommendation')).toBe(point.recommendation);
      expect(point.decision).toBeDefined();
      expect(lineOf(part, `Decision (${point.decision?.date ?? ''})`)).toBe(point.decision?.text);
      expect(lineOf(part, 'Legacy differences')).toMatch(/^[0-9]+ test candidates?( \(.*\))?$/);
    }
    // The same text with --root.
    const again = await cli(['open-points', '--root', REPO_DRIVES_ROOT]);
    expect(again.code).toBe(0);
    expect(again.out).toEqual(run.out);
  });

  it('TC-R1-10-73 (owner list) O4 shows only the normal-band differences', async () => {
    // Owner decision O4 (2026-12-08): whole years of service as legacy, so the cases that differed
    // with the exact service length now have the legacy result. Owner rule O4 (2026-12-09): inside
    // the normal band the service claim does not matter, so case 73-05 of each drive (legacy: not
    // eligible) is eligible.
    const run = await cli(['open-points', '--root', REPO_DRIVES_ROOT]);
    expect(run.code).toBe(0);
    const part = partsOf(run.out).get('O4') ?? [];
    expect(lineOf(part, 'Legacy differences')).toBe(
      '2 test candidates (kp_cons_2024/c32-73-05, wbp_cons_2024/c34-73-05)',
    );
    expect(committedCandidatesOf('O4', 'any')).toHaveLength(16);
  });

  it('TC-R1-10-78 (owner list) O5 shows the candidates with no legacy result', async () => {
    // (a) A tree: a candidate with `legacy: null` is shown; a candidate with the legacy result
    // is not shown.
    const root = await tree(
      [
        {
          candidates: [
            sample(),
            { ...sample('c32-o5-null'), legacy: null, openPoint: 'O5' },
            { ...sample('c32-o5-same'), legacy: { overall: 'eligible' }, openPoint: 'O5' },
          ],
        },
      ],
      [testPoint('O4'), testPoint('O5')],
    );
    const run = await cli(['open-points', '--root', root]);
    expect(run.code).toBe(0);
    expect(run.err).toEqual([]);
    const parts = partsOf(run.out);
    expect(lineOf(parts.get('O5') ?? [], 'Legacy differences')).toBe(
      `1 test candidate (${CODE}/c32-o5-null)`,
    );
    expect(lineOf(parts.get('O4') ?? [], 'Legacy differences')).toBe('0 test candidates');

    // (b) The committed files: each candidate of O5 has no legacy result (TC-R1-10-78), and the
    // list shows each of them.
    const committed = await cli(['open-points', '--root', REPO_DRIVES_ROOT]);
    expect(committed.code).toBe(0);
    const withO5 = committedCandidatesOf('O5', 'any');
    expect(committedCandidatesOf('O5', 'null')).toEqual(withO5);
    const differences = lineOf(partsOf(committed.out).get('O5') ?? [], 'Legacy differences');
    expect(differences).toBe(
      withO5.length === 0
        ? '0 test candidates'
        : `${String(withO5.length)} test candidate${withO5.length === 1 ? '' : 's'} (${withO5.join(', ')})`,
    );
  });

  it('TC-R1-10-95 (owner list) a point shows its decision, or "open" without one', () => {
    const open = testPoint('O1') as unknown as OpenPoint;
    const decided: OpenPoint = { ...open, id: 'O2', decision: { date: '2026-12-08', text: 'A.' } };
    const text = openPointsMarkdown([open, decided], []);
    const parts = partsOf(text.split('\n'));
    expect(lineOf(parts.get('O1') ?? [], 'Decision')).toBe('open');
    expect(lineOf(parts.get('O2') ?? [], 'Decision (2026-12-08)')).toBe('A.');
    // The decision comes after the recommendation, before the legacy differences.
    const part = parts.get('O2') ?? [];
    const at = (prefix: string) => part.findIndex((line) => line.startsWith(prefix));
    expect(at('Recommendation: ')).toBeLessThan(at('Decision ('));
    expect(at('Decision (')).toBeLessThan(at('Legacy differences: '));
  });

  it('TC-R1-10-36 (owner list) at most 10 ids, then the number of the others', () => {
    const point: OpenPoint = { ...(testPoint('O4') as unknown as OpenPoint), drives: [CODE] };
    const report = {
      driveCode: CODE,
      openPointResults: Array.from({ length: 12 }, (_, index) => ({
        candidateId: `c${String(index + 1)}`,
        openPoint: 'O4',
        legacy: null,
        actual: null,
        differsFromLegacy: true,
      })),
    } as unknown as RunnerReport;
    const text = openPointsMarkdown([point], [report]);
    expect(text.endsWith('\n')).toBe(true);
    const ids = Array.from({ length: 10 }, (_, index) => `${CODE}/c${String(index + 1)}`);
    expect(text).toContain(
      `Legacy differences: 12 test candidates (${ids.join(', ')}, and 2 more)`,
    );
    expect(openPointsMarkdown([], [report])).toBe('');
  });

  it('TC-R1-10-36 (owner list) the newest version of each drive is used', async () => {
    const root = await tree(
      [
        { candidates: [{ ...sample('c32-v1'), legacy: null, openPoint: 'O4' }] },
        { version: 2, candidates: [{ ...sample('c32-v2'), legacy: null, openPoint: 'O4' }] },
        // A drive without a candidate file has no test candidates.
        { code: 'kp_other_2024', candidates: null },
      ],
      [testPoint('O4')],
    );
    const run = await cli(['open-points', '--root', root]);
    expect(run.code).toBe(0);
    expect(run.err).toEqual([]);
    expect(lineOf(partsOf(run.out).get('O4') ?? [], 'Legacy differences')).toBe(
      `1 test candidate (${CODE}/c32-v2)`,
    );
  });

  it('TC-R1-10-36 (owner list) no open point list gives no output', async () => {
    const root = await tree([{}], null);
    const run = await cli(['open-points', '--root', root]);
    expect(run.code).toBe(0);
    expect(run.out).toEqual([]);
    expect(run.err).toEqual([]);
  });

  describe('TC-R1-10-36 (owner list) a file that is not valid gives exit code 2', () => {
    it('TC-R1-10-36 (owner list) an open point list with an error', async () => {
      const root = await tree([{}], [{ ...testPoint('O1'), options: ['A: only 1 option.'] }]);
      const run = await cli(['open-points', '--root', root]);
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err).toEqual(['open-points.json points[0].options: invalid_value']);
    });

    it('TC-R1-10-36 (owner list) an open point list that is not JSON', async () => {
      const root = await tree([{}], []);
      await writeFile(join(root, 'open-points.json'), '{');
      const run = await cli(['open-points', '--root', root]);
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err).toHaveLength(1);
      expect(run.err[0]).toMatch(/^open-points\.json: [a-z_]+$/);
    });

    it('TC-R1-10-36 (owner list) a configuration with an error', async () => {
      const root = await tree(
        [
          {
            edit: (config) => {
              config.unknownKey = true;
            },
          },
        ],
        [testPoint('O4')],
      );
      const run = await cli(['open-points', '--root', root]);
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err).toEqual([`${CODE}/v1.json unknownKey: unknown_key`]);
    });

    it('TC-R1-10-36 (owner list) a configuration with an error and no candidate file', async () => {
      const root = await tree(
        [
          {
            candidates: null,
            edit: (config) => {
              config.unknownKey = true;
            },
          },
        ],
        [testPoint('O4')],
      );
      const run = await cli(['open-points', '--root', root]);
      expect(run.code).toBe(2);
      expect(run.err).toEqual([`${CODE}/v1.json unknownKey: unknown_key`]);
    });

    it('TC-R1-10-36 (owner list) a candidate file with an error', async () => {
      const root = await tree(
        [{ candidates: [{ ...sample(), openPoint: 'O9', legacy: null }] }],
        [testPoint('O4')],
      );
      const run = await cli(['open-points', '--root', root]);
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err).toHaveLength(1);
      expect(run.err[0]).toMatch(
        new RegExp(`^${CODE}/v1\\.candidates\\.json candidates\\[0\\]\\.openPoint: [a-z_]+$`),
      );
    });

    it('TC-R1-10-36 (owner list) a root that does not exist', async () => {
      const run = await cli(['open-points', '--root', join(REPO_DRIVES_ROOT, 'no_such_folder')]);
      expect(run.code).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err).toEqual(['file not found']);
    });
  });

  it('TC-R1-10-36 (owner list) a usage error gives exit code 2', async () => {
    const usage = 'usage: drive-config open-points [--root <dir>]';
    for (const argv of [
      ['open-points', 'extra'],
      ['open-points', '--actor', 'staff-0001'],
      ['open-points', '--root'],
    ]) {
      const run = await cli(argv);
      expect(run.code, argv.join(' ')).toBe(2);
      expect(run.out).toEqual([]);
      expect(run.err.at(-1)).toBe(usage);
    }
    const unknown = await cli(['open-points', '--all']);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toEqual(['unknown option', usage]);
  });

  it('TC-R1-10-57 (e) an option before the command: the usage text and exit code of that command', async () => {
    // Item gate 2026-12-09: the value of `--root` is not the command.
    const recordUsage =
      'usage: drive-config record <file> --actor <staff id> --reason <text> [--root <dir>]';
    const record = await cli(['--root', '/d', 'record', 'drives/a/v1.json', '--bogus']);
    expect(record.code).toBe(1);
    expect(record.out).toEqual([]);
    expect(record.err).toEqual(['unknown option', recordUsage]);
    const inline = await cli(['--root=/d', 'record', 'drives/a/v1.json', '--bogus']);
    expect(inline.code).toBe(1);
    expect(inline.err).toEqual(['unknown option', recordUsage]);
    const points = await cli(['--root', '/d', 'open-points', '--all']);
    expect(points.code).toBe(2);
    expect(points.err).toEqual([
      'unknown option',
      'usage: drive-config open-points [--root <dir>]',
    ]);
  });
});
