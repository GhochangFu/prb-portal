// R1-144: the repository is public. The guide and the drive file of a real drive are not in git.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { repoRoot } from './paths.js';

const files = execFileSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' }).split('\n');
const TEST_DRIVE = /^t_[a-z0-9_]+$/;

function driveCodeOf(file: string): unknown {
  return (JSON.parse(readFileSync(join(repoRoot, file), 'utf8')) as { driveCode?: unknown })
    .driveCode;
}

describe('the guides of git', () => {
  test('TC-R1-144-24 git has only guides and drive files of invented test drives', () => {
    const guides = files.filter((file) => /(^|\/)guide\.json$/.test(file));
    const driveFiles = files.filter((file) => /^apps\/portal\/guide\/drives\//.test(file));
    expect(guides.length).toBeGreaterThan(0);
    expect(driveFiles.length).toBeGreaterThan(0);
    for (const file of [...guides, ...driveFiles]) {
      expect(driveCodeOf(file), file).toMatch(TEST_DRIVE);
    }
    // Each picture of a guide is in the folder of a test drive.
    for (const file of files.filter((name) => name.endsWith('.webp'))) {
      if (file.includes('guides/')) expect(file.split('/').at(-2), file).toMatch(TEST_DRIVE);
    }
  });

  // The rules for the code of the pages do not apply to the script (web-source.test.ts), so the
  // pages must not use it.
  test('TC-R1-144-24 (portal) no file of the portal imports the guide script', () => {
    const script = join(repoRoot, 'apps/portal/guide');
    const product = files.filter(
      (file) =>
        /^apps\/portal\/(?!guide\/|test\/|e2e\/).*\.tsx?$/.test(file) &&
        existsSync(join(repoRoot, file)),
    );
    expect(product.length).toBeGreaterThan(50);
    const users = product.filter((file) =>
      [...readFileSync(join(repoRoot, file), 'utf8').matchAll(/['"](\.{1,2}\/[^'"]+)['"]/g)].some(
        ([, path = '']) => `${resolve(repoRoot, dirname(file), path)}/`.startsWith(`${script}/`),
      ),
    );
    expect(users).toEqual([]);
  });
});
