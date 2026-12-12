// `drive-config check` and the upload rules (R1-15).
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runDriveConfigCli } from '../src/index.js';
import { recordIo } from './support/cli.js';
import { REPO_DRIVES_ROOT, configPath, makeTree } from './support/trees.js';

const CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;
const roots: string[] = [];

afterAll(async () => {
  for (const root of roots) {
    await rm(root, { recursive: true, force: true });
  }
});

async function check(file: string, root?: string): Promise<{ code: number; stdout: string }> {
  const recorded = recordIo();
  const argv = root === undefined ? ['check', file] : ['check', file, '--root', root];
  const code = await runDriveConfigCli(argv, {}, recorded.io);
  return { code, stdout: recorded.stdout() };
}

describe('drive-config check and uploads', () => {
  it.each(CODES)(
    'TC-R1-15-01 (check) drive-config check passes and the report of %s stays the same',
    async (code) => {
      const file = join(REPO_DRIVES_ROOT, code, 'v1.json');
      const run = await check(file);
      expect(run.code).toBe(0);
      const report = readFileSync(join(REPO_DRIVES_ROOT, code, 'v1.report.json'), 'utf8');
      expect(run.stdout).toBe(report);
      expect(JSON.parse(run.stdout)).toMatchObject({ status: 'passed' });
    },
  );

  it('TC-R1-15-03 (check) drive-config check refuses a bad uploads key', async () => {
    const photo = {
      contentTypes: ['image/jpeg'],
      minKb: 0,
      maxKb: 50,
      widthPx: 138,
      heightPx: 177,
    };
    const root = await makeTree([
      {
        edit: (config) => {
          config.uploads = {
            photo,
            signature: { ...photo, minKb: 10, maxKb: 30, widthPx: 350, heightPx: 90 },
            documents: { contentTypes: ['application/pdf'], minKb: 100, maxKb: 300 },
          };
        },
      },
    ]);
    roots.push(root);
    const run = await check(configPath(root), root);
    expect(run.code).toBe(2);
    const report = JSON.parse(run.stdout) as { status: string; errors: unknown[] };
    expect(report.status).toBe('invalid_config');
    expect(report.errors).toStrictEqual([
      { path: 'uploads.photo.minKb', code: 'below_min', params: { min: 1 } },
    ]);
  });
});
