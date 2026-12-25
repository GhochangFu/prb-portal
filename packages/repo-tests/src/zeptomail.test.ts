// R1-110 (design 16): the command send-test-email is not a route and not a part of an app. Only
// the script `cli` of packages/notify starts it. No file of the repository has a ZeptoMail key, and
// the README tells the operator how to use the adapter.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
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
// The header of a request with a key. The pattern has 2 parts, so this file does not match it.
const KEY_TEXT = new RegExp(['Zoho-enczapikey', '[A-Za-z0-9+/=_-]{16,}'].join(' '));
const MAX_BYTES = 2_000_000;

// The files of git under a folder that are on the disk, relative to the repository root.
function gitFiles(dir: string): string[] {
  return execFileSync('git', ['ls-files', '--', dir], { cwd: repoRoot, encoding: 'utf8' })
    .split('\n')
    .filter((file) => file !== '' && existsSync(join(repoRoot, file)));
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

// The lines of a text, each with single spaces (prettier fills the cells of a table).
function flatRows(content: string): string[] {
  return content.split('\n').map((line) => line.replace(/ +/g, ' '));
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
    // The audit acceptance test (R1-36) runs the command. It is a test, not a part of an app.
    expect(uses.sort()).toEqual([
      'apps/api/test/audit-acceptance-catalog.ts: send-test-email',
      'apps/api/test/audit-acceptance-commands.test.ts: send-test-email',
    ]);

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

describe('the ZeptoMail key', () => {
  it('TC-R1-110-38 .env.example has the 2 settings with no value, and no file has a key', () => {
    const example = text('.env.example');
    const lines = example.split('\n');
    for (const name of ['ZEPTOMAIL_API_KEY', 'ZEPTOMAIL_API_URL']) {
      expect(lines.filter((line) => line === `# ${name}=`)).toHaveLength(1);
      // Each other line has the name in a text, with no value.
      expect(lines.filter((line) => line.includes(`${name}=`))).toEqual([`# ${name}=`]);
    }
    expect(lines.filter((line) => line.startsWith('ZEPTOMAIL_'))).toEqual([]);
    const names = Object.keys(parseEnv(example));
    expect(names.filter((name) => name.startsWith('ZEPTOMAIL'))).toEqual([]);

    // The pattern finds a key that is made here.
    expect(KEY_TEXT.test(['Zoho-enczapikey', 'a'.repeat(16)].join(' '))).toBe(true);
    const files = gitFiles('.').filter((file) => {
      const stat = statSync(join(repoRoot, file));
      return stat.isFile() && stat.size < MAX_BYTES;
    });
    expect(files.length).toBeGreaterThan(100);
    // The message of a failure has the names of the files only.
    expect(files.filter((file) => KEY_TEXT.test(text(file)))).toEqual([]);
  });
});

describe('the operator document', () => {
  it('TC-R1-110-39 the README tells about the settings, the codes, the command and the key change', () => {
    const readme = text('README.md');
    const start = readme.indexOf('\n## OTP and notifications\n');
    expect(start).toBeGreaterThan(-1);
    const end = readme.indexOf('\n## ', start + 1);
    const section = readme.slice(start, end === -1 ? undefined : end);
    const flat = section.replace(/\s+/g, ' ');
    const rows = (begin: string): string[] =>
      flatRows(section).filter((line) => line.startsWith(begin));

    expect(rows('| `ZEPTOMAIL_API_KEY`')).toHaveLength(1);
    expect(rows('| `ZEPTOMAIL_API_URL`')).toHaveLength(1);
    expect(rows('| `EMAIL_ADAPTER`')).toEqual([expect.stringContaining('`zeptomail`')]);
    expect(rows('| `email` | `zeptomail`')).toHaveLength(1);
    expect(section).toContain('\n#### ZeptoMail\n');
    const missing = [
      'zeptomail_key_refused',
      'zeptomail_unexpected_answer',
      'pnpm --filter @prb/notify cli send-test-email',
      'To change the ZeptoMail key',
      'When ZeptoMail does not answer',
      'can get the same message 2 times',
      'Accepted is not delivered',
      'client_reference',
      'notification.test_email',
    ].filter((words) => !flat.includes(words));
    expect(missing).toEqual([]);
  });
});
