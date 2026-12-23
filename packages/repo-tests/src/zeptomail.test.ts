// R1-110 (design 16): the command send-test-email is not a route and not a part of an app. Only
// the script `cli` of packages/notify starts it.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const CODE_FILE = /\.(ts|tsx|js|mjs|json)$/;
const COMMAND_WORDS = [
  'send-test-email',
  'runNotifyCli',
  'notify/src/run-cli',
  'notify/dist/run-cli',
  'notify/dist/cli',
];

// The files of git under a folder that are on the disk, relative to the repository root.
function gitFiles(dir: string): string[] {
  return execFileSync('git', ['ls-files', '--', dir], { cwd: repoRoot, encoding: 'utf8' })
    .split('\n')
    .filter((file) => file !== '' && existsSync(join(repoRoot, file)));
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

describe('the command send-test-email', () => {
  it('TC-R1-110-40 no app has the command, and only the script cli of packages/notify starts it', () => {
    const files = gitFiles('apps').filter((file) => CODE_FILE.test(file));
    expect(files.length).toBeGreaterThan(100);
    const uses = files.flatMap((file) => {
      const content = text(file);
      return COMMAND_WORDS.filter((word) => content.includes(word)).map(
        (word) => `${file}: ${word}`,
      );
    });
    expect(uses).toEqual([]);

    const pkg = JSON.parse(text('packages/notify/package.json')) as {
      scripts: Record<string, string>;
      exports: Record<string, unknown>;
    };
    expect(pkg.scripts.cli).toBe('node --env-file-if-exists=../../.env dist/cli.js');
    expect(Object.keys(pkg.exports)).toEqual(['.']);
    expect(text('packages/notify/src/index.ts')).not.toContain('run-cli');

    // Only the worker sends: the API and the OTP service do not name the adapter.
    const senders = files.filter(
      (file) =>
        /^apps\/(api|otp)\/src\//.test(file) && text(file).includes('createZeptomailEmailAdapter'),
    );
    expect(senders).toEqual([]);
  });
});
