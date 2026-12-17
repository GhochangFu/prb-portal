// R1-61 Task 6: `drive-config check` (the built dist/cli.js) accepts the `v2` files of the 3
// drives of 2024; the report text does not depend on the time zone of the process.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadDriveConfig } from '@prb/drives';
import { beforeAll, describe, expect, it } from 'vitest';
import { CLI_JS, runProcess } from './support/cli.js';
import { REPO_DRIVES_ROOT } from './support/trees.js';

const CODES = ['kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'];

beforeAll(() => {
  if (!existsSync(CLI_JS)) {
    throw new Error(
      'Build first: pnpm --filter @prb/drive-config build (pnpm --filter @prb/drive-config test does it)',
    );
  }
});

describe('TC-R1-61-75 the config check accepts v2', () => {
  it.each(CODES)(
    'TC-R1-61-75 %s: exit code 0 and the committed report in 2 time zones',
    async (code) => {
      const file = join(REPO_DRIVES_ROOT, code, 'v2.json');
      expect(existsSync(file), file).toBe(true);
      const expected = readFileSync(join(REPO_DRIVES_ROOT, code, 'v2.report.json'), 'utf8');
      for (const tz of ['UTC', 'Asia/Kolkata']) {
        const run = await runProcess(['check', file], { TZ: tz });
        expect(run.code, tz).toBe(0);
        expect(run.stderr, tz).toBe('');
        expect(run.stdout, tz).toBe(expected);
      }
      const report = JSON.parse(expected) as Record<string, unknown>;
      expect(report.status).toBe('passed');
      expect(report.version).toBe(2);
      expect(report.mismatches).toStrictEqual([]);
      expect(report.gaps).toStrictEqual([]);
      const loaded = loadDriveConfig(new Uint8Array(readFileSync(file)), `drives/${code}/v2.json`);
      expect(loaded.ok ? [] : loaded.errors).toStrictEqual([]);
    },
  );
});
