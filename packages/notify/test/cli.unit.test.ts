// The command send-test-email (R1-110) without a database: the arguments and the settings. The
// audit function and the e-mail adapter are fakes that count their calls. No line holds the value
// of a bad option or of a bad setting.
import type { AuditContext } from '@prb/audit';
import { notifyTestEnv, testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import type { EmailMessage } from '../src/index.js';
import { runNotifyCli } from '../src/run-cli.js';
import type { NotifyCliDeps } from '../src/run-cli.js';

const KEY = testPassword('zeptomail');
const TO = 'known@example.test';
const USAGE = 'usage: send-test-email --to <address> --reason <text>';
const REASON = 'R1-110 staging check';
const ARGS = ['send-test-email', '--to', TO, '--reason', REASON];
const CLI_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  ...notifyTestEnv(),
  EMAIL_ADAPTER: 'zeptomail',
  ZEPTOMAIL_API_KEY: KEY,
  ZEPTOMAIL_API_URL: 'https://zeptomail.example.test',
  CENTRAL_DATABASE_URL: 'postgres://prb_app:pw-unit@127.0.0.1:1/prb_central',
};

function withoutSetting(name: string): Record<string, string> {
  return Object.fromEntries(Object.entries(CLI_ENV).filter(([key]) => key !== name));
}

interface Run {
  code: number;
  out: string[];
  err: string[];
  audits: AuditContext[];
  sent: EmailMessage[];
}

async function run(
  args: readonly string[],
  env: Record<string, string> = CLI_ENV,
  fakeEmail = true,
): Promise<Run> {
  const result: Run = { code: -1, out: [], err: [], audits: [], sent: [] };
  const deps: NotifyCliDeps = {
    audit: (context) => {
      result.audits.push(context);
      return Promise.resolve();
    },
    ...(fakeEmail
      ? {
          emailAdapter: {
            provider: 'zeptomail',
            send: (message) => {
              result.sent.push(message);
              return Promise.resolve({ providerMessageId: 'req-1.A_b' });
            },
          },
        }
      : {}),
  };
  result.code = await runNotifyCli(
    args,
    env,
    { out: (line) => result.out.push(line), err: (line) => result.err.push(line) },
    deps,
  );
  return result;
}

function withReason(reason: string): string[] {
  return ['send-test-email', '--to', TO, '--reason', reason];
}

function withTo(to: string): string[] {
  return ['send-test-email', '--to', to, '--reason', REASON];
}

describe('send-test-email: arguments and settings', () => {
  // The name, the arguments, the message, and the values that the line must not hold.
  it.each<[string, string[], string, string[]]>([
    ['(a) no --to', ['send-test-email', '--reason', REASON], 'option --to is missing', [REASON]],
    ['(b) a bad address', withTo('not-an-email'), 'option --to is not valid', ['not-an-email']],
    [
      '(c) 2 addresses',
      withTo('a@example.test,b@example.test'),
      'option --to is not valid',
      ['a@example.test', 'b@example.test'],
    ],
    ['(d) no --reason', ['send-test-email', '--to', TO], 'option --reason is missing', [TO]],
    ['(e) an empty reason', withReason('  '), 'option --reason is not valid', [TO]],
    [
      '(f) a reason of 1001 characters',
      withReason('x'.repeat(1001)),
      'option --reason is not valid',
      ['xx'],
    ],
    ['(g) a line break', withReason('a\nb'), 'option --reason is not valid', ['a\nb', '\n']],
    [
      '(h) an unknown option',
      [...ARGS, '--key', 'abc-secret'],
      'unknown option --key',
      ['abc-secret'],
    ],
    [
      '(k) a reason with the address of --to',
      withReason(`check of ${TO.toUpperCase()}`),
      'option --reason is not valid',
      [TO, TO.toUpperCase()],
    ],
    [
      '(l) a reason with the ZeptoMail key',
      withReason(`new key ${KEY}`),
      'option --reason is not valid',
      [KEY],
    ],
    [
      '(m) --to with no value',
      ['send-test-email', '--reason', REASON, '--to'],
      'the arguments are not valid',
      [REASON],
    ],
    ['(i) an unknown command', ['send-sms', ...ARGS.slice(1)], 'unknown command', ['send-sms']],
    ['(j) no command', [], 'unknown command', []],
  ])('TC-R1-110-35 %s is a usage error', async (_name, args, message, hidden) => {
    const result = await run(args);
    expect(result.code).toBe(1);
    expect(result.out).toEqual([]);
    expect(result.err).toEqual([`${message}. ${USAGE}`]);
    for (const value of hidden) expect(result.err[0]).not.toContain(value);
    expect(result.audits).toHaveLength(0);
    expect(result.sent).toHaveLength(0);
  });

  it.each<[string, string[]]>([
    ['a reason of 1 character', withReason('x')],
    ['a reason of 1000 characters', withReason('x'.repeat(1000))],
    ['a first argument --', ['--', ...ARGS]],
  ])('TC-R1-110-35 %s is accepted', async (_name, args) => {
    const result = await run(args);
    expect(result.err).toEqual([]);
    expect(result.code).toBe(0);
    expect(result.audits).toHaveLength(1);
    expect(result.sent).toHaveLength(1);
  });

  it('TC-R1-110-36 (a) the memory adapter is refused', async () => {
    const result = await run(ARGS, { ...CLI_ENV, EMAIL_ADAPTER: 'memory' }, false);
    expect(result.code).toBe(1);
    expect(result.out).toEqual([]);
    expect(result.err).toEqual([
      'the memory adapter sends nothing: set EMAIL_ADAPTER to zeptomail or smtp',
    ]);
    expect(result.audits).toHaveLength(0);
  });

  it.each(['ZEPTOMAIL_API_KEY', 'CENTRAL_DATABASE_URL'])(
    'TC-R1-110-36 (b), (c) without %s the line names the variable only',
    async (name) => {
      const result = await run(ARGS, withoutSetting(name), false);
      expect(result.code).toBe(1);
      expect(result.out).toEqual([]);
      expect(result.err).toHaveLength(1);
      expect(result.err[0]).toContain(name);
      for (const value of [KEY, 'pw-unit', 'zeptomail.example.test']) {
        expect(result.err[0]).not.toContain(value);
      }
      expect(result.audits).toHaveLength(0);
    },
  );
});
