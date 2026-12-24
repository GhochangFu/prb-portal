// The command send-test-sms (R1-110) without a database: the arguments and the settings. The audit
// function and the SMS adapter are fakes that count their calls. No line holds the value of a bad
// option or of a bad setting.
import type { AuditContext } from '@prb/audit';
import { notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../src/index.js';
import type { SmsMessage } from '../src/index.js';
import { runNotifyCli } from '../src/run-cli.js';
import type { NotifyCliDeps } from '../src/run-cli.js';

const NUMBER = '9876500001';
const USAGE = 'usage: send-test-sms --to <10 digit mobile number> --reason <text>';
const REASON = 'R1-110 staging check';
const ARGS = ['send-test-sms', '--to', NUMBER, '--reason', REASON];
const TEST_TEXT =
  'Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is TEST valid upto TEST. Please do not share it with anyone. WBPRBR';
const CLI_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  ...notifyTestEnv(),
  SMS_ADAPTER: 'relay',
  SMS_RELAY_URL: 'https://sms-relay.example.test',
  SMS_DLT_ENTITY_ID: '1001000000000000001',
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
  sent: SmsMessage[];
}

async function run(
  args: readonly string[],
  env: Record<string, string> = CLI_ENV,
  fakeSms = true,
): Promise<Run> {
  const result: Run = { code: -1, out: [], err: [], audits: [], sent: [] };
  const deps: NotifyCliDeps = {
    audit: (context) => {
      result.audits.push(context);
      return Promise.resolve();
    },
    ...(fakeSms
      ? {
          smsAdapter: {
            provider: 'relay',
            send: (message) => {
              result.sent.push(message);
              return Promise.resolve({ providerMessageId: 'msg-1.A_b' });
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
  return ['send-test-sms', '--to', NUMBER, '--reason', reason];
}

function withTo(to: string): string[] {
  return ['send-test-sms', '--to', to, '--reason', REASON];
}

const BAD_TO = 'option --to is not valid';
const BAD_REASON = 'option --reason is not valid';

describe('send-test-sms: arguments and settings', () => {
  // The name, the arguments, the message, and the values that the line must not hold.
  it.each<[string, string[], string, string[]]>([
    ['(a) no --to', ['send-test-sms', '--reason', REASON], 'option --to is missing', [REASON]],
    ['(b) a first digit 5', withTo('5876500001'), BAD_TO, ['5876500001']],
    ['(c) 9 digits', withTo('987650000'), BAD_TO, ['987650000']],
    ['(d) 11 digits', withTo('98765000011'), BAD_TO, ['98765000011']],
    ['(e) an address', withTo('known@example.test'), BAD_TO, ['known@example.test']],
    ['(f) 2 numbers', withTo('9876500001,9876500002'), BAD_TO, [NUMBER, '9876500002']],
    ['(g) Bengali digits', withTo('৯৮৭৬৫০০০০১'), BAD_TO, ['৯৮৭৬৫০০০০১']],
    ['(h) no --reason', ['send-test-sms', '--to', NUMBER], 'option --reason is missing', [NUMBER]],
    ['(i) an empty reason', withReason('  '), BAD_REASON, [NUMBER]],
    ['(j) a reason of 1001 characters', withReason('x'.repeat(1001)), BAD_REASON, ['xx']],
    ['(k) a line break', withReason('a\nb'), BAD_REASON, ['a\nb', '\n']],
    ['(l) a reason with the number', withReason(`check of ${NUMBER}`), BAD_REASON, [NUMBER]],
    ['(m) the 91 form', withReason(`check of 91${NUMBER}`), BAD_REASON, [NUMBER]],
    ['(n) the +91 form', withReason(`check of +91${NUMBER}`), BAD_REASON, [NUMBER]],
    ['(o) the database password', withReason('password pw-unit'), BAD_REASON, ['pw-unit']],
    ['(p) the option --text', [...ARGS, '--text', 'abc'], 'unknown option --text', ['abc']],
    [
      '(r) a reason with no quotes',
      ['send-test-sms', '--to', NUMBER, '--reason', 'staging', 'check'],
      'the arguments are not valid',
      ['staging check', NUMBER],
    ],
    [
      '(q) the number with a space',
      withReason('check of 98765 00001'),
      BAD_REASON,
      ['98765 00001'],
    ],
    [
      '(q) the number with a hyphen',
      withReason('check of 98765-00001'),
      BAD_REASON,
      ['98765-00001'],
    ],
  ])('TC-R1-110-69 %s is a usage error', async (_name, args, message, hidden) => {
    const result = await run(args);
    expect(result.code).toBe(1);
    expect(result.out).toEqual([]);
    expect(result.err).toEqual([`${message}. ${USAGE}`]);
    for (const value of hidden) expect(result.err[0]).not.toContain(value);
    expect(result.audits).toHaveLength(0);
    expect(result.sent).toHaveLength(0);
  });

  it.each([1, 1000])('TC-R1-110-69 a reason of %i characters is accepted', async (length) => {
    const result = await run(withReason('x'.repeat(length)));
    expect(result.err).toEqual([]);
    expect(result.code).toBe(0);
    expect(result.audits).toHaveLength(1);
    expect(result.sent).toHaveLength(1);
    expect(result.sent[0]).toStrictEqual({
      to: '+919876500001',
      text: TEST_TEXT,
      dltTemplateId: '1207166005457296983',
      header: 'WBPRBR',
      entityId: '1001000000000000001',
      unicode: false,
      registered: true,
    });
  });

  it('TC-R1-110-94 send-test-sms uses the registry values of WBPRB_OTP_VALIDATE', async () => {
    const result = await run(ARGS);
    expect(result.code).toBe(0);
    expect(result.sent).toHaveLength(1);
    expect(result.sent[0]).toStrictEqual({
      to: '+919876500001',
      text: TEST_TEXT,
      dltTemplateId: '1207166005457296983',
      header: 'WBPRBR',
      entityId: '1001000000000000001',
      unicode: false,
      registered: true,
    });
    const template = TEMPLATES.sms.find((t) => t.code === 'otp_registration_sms');
    expect(template?.text.split('{#var#}').join('TEST')).toBe(result.sent[0]?.text);
    expect(template?.dltTemplateId).toBe(result.sent[0]?.dltTemplateId);
    expect(template?.header).toBe(result.sent[0]?.header);
  });

  it('TC-R1-110-70 (a) the fake adapter is refused', async () => {
    const result = await run(ARGS, { ...CLI_ENV, SMS_ADAPTER: 'fake' }, false);
    expect(result.code).toBe(1);
    expect(result.out).toEqual([]);
    expect(result.err).toEqual(['the fake adapter sends nothing: set SMS_ADAPTER to relay']);
    expect(result.audits).toHaveLength(0);
  });

  it.each(['SMS_RELAY_URL', 'CENTRAL_DATABASE_URL'])(
    'TC-R1-110-70 (b), (c) without %s the line names the variable only',
    async (name) => {
      const result = await run(ARGS, withoutSetting(name), false);
      expect(result.code).toBe(1);
      expect(result.out).toEqual([]);
      expect(result.err).toHaveLength(1);
      expect(result.err[0]).toContain(name);
      for (const value of ['pw-unit', 'sms-relay.example.test', NUMBER]) {
        expect(result.err[0]).not.toContain(value);
      }
      expect(result.audits).toHaveLength(0);
    },
  );
});
