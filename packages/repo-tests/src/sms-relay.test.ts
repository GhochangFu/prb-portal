// R1-110 (design 16, 17): no file of packages/ and apps/ has a hostname of the SMS relay. The
// command send-test-sms is not a route and not a part of an app. The README tells the operator how
// to use the relay adapter.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const CODE_FILE = /\.(ts|tsx|js|mjs|json)$/;
// The first part of the relay hostname. The word has 2 parts, so this file does not have it.
const HOST_WORD = ['eiipl', 'notification'].join('-');
const MAX_BYTES = 2_000_000;

// The files of git under the folders that are on the disk, relative to the repository root.
function gitFiles(...dirs: string[]): string[] {
  return execFileSync('git', ['ls-files', '--', ...dirs], { cwd: repoRoot, encoding: 'utf8' })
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

describe('the SMS relay', () => {
  it('TC-R1-110-71 no file of packages and apps has a hostname of the relay', () => {
    const files = gitFiles('packages', 'apps').filter(
      (file) => statSync(join(repoRoot, file)).size < MAX_BYTES,
    );
    expect(files.length).toBeGreaterThan(100);
    // The result has the names of the files only.
    expect(files.filter((file) => text(file).toLowerCase().includes(HOST_WORD))).toEqual([]);
  });

  it('TC-R1-110-72 .env.example has the setting with no value, and no app has the command', () => {
    const example = text('.env.example');
    expect(example.split('\n').filter((line) => line.includes('SMS_RELAY_URL='))).toEqual([
      '# SMS_RELAY_URL=',
    ]);
    expect(Object.keys(parseEnv(example))).not.toContain('SMS_RELAY_URL');

    const files = gitFiles('apps').filter((file) => CODE_FILE.test(file));
    expect(files.length).toBeGreaterThan(100);
    // The audit acceptance test (R1-36) runs the command. It is a test, not a part of an app.
    expect(files.filter((file) => text(file).includes('send-test-sms')).sort()).toEqual([
      'apps/api/test/audit-acceptance-catalog.ts',
      'apps/api/test/audit-acceptance-commands.test.ts',
    ]);
    // Only the worker sends: the API and the OTP service do not name the adapter.
    const senders = gitFiles('apps/api/src', 'apps/otp/src').filter((file) =>
      text(file).includes('createSmsRelayAdapter'),
    );
    expect(senders).toEqual([]);

    const index = text('packages/notify/src/index.ts');
    expect(index).not.toContain('run-cli');
    expect(index).not.toContain('http-post');
  });

  it('TC-R1-110-73 the README tells about the setting, the codes, the command and the risks', () => {
    const readme = text('README.md');
    const start = readme.indexOf('\n## OTP and notifications\n');
    expect(start).toBeGreaterThan(-1);
    const end = readme.indexOf('\n## ', start + 1);
    const section = readme.slice(start, end === -1 ? undefined : end);
    const rows = (begin: string): string[] =>
      flatRows(section).filter((line) => line.startsWith(begin));

    expect(rows('| `SMS_RELAY_URL`')).toHaveLength(1);
    expect(rows('| `SMS_ADAPTER`')).toEqual([expect.stringContaining('`relay`')]);
    expect(rows('| `sms` | `relay`')).toHaveLength(1);
    expect(section.replace(/\s+/g, ' ')).not.toContain('There is no real SMS adapter yet');

    const title = '\n#### SMS relay\n';
    const relayStart = section.indexOf(title);
    expect(relayStart).toBeGreaterThan(-1);
    const flat = (section.slice(relayStart + title.length).split(/\n#{3,4} /, 1)[0] ?? '').replace(
      /\s+/g,
      ' ',
    );
    const missing = [
      'sms_relay_ip_refused',
      'sms_relay_not_accepted',
      'sms_relay_number_failed',
      'sms_template_not_registered',
      'pnpm --filter @prb/notify cli send-test-sms',
      'notification.test_sms',
      'fixed outgoing IP address',
      'When the relay does not answer',
      'can get the same SMS 2 times',
      'Accepted is not delivered',
      'pnpm --filter @prb/notify cli check-sms-templates',
    ].filter((words) => !flat.includes(words));
    expect(missing).toEqual([]);
  });
});
