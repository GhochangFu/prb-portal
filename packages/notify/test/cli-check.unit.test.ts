// The command check-sms-templates (R1-110, lead decision T7 (a)): 1 JSON line for each SMS template,
// and exit code 1 when a template is not registered. It needs no setting, no database and no
// network. The names and the IDs of this file are own copies.
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../src/index.js';
import type { TemplateRegistry } from '../src/index.js';
import { runNotifyCli } from '../src/run-cli.js';
import type { NotifyCliDeps } from '../src/run-cli.js';

const COMMAND = 'check-sms-templates';

function line(code: string, approvedText: string, dltTemplateId: string | null) {
  return { code, approvedText, dltTemplateId, registered: dltTemplateId !== null };
}

// The order of the registry.
const LINES = [
  line('otp_registration_sms', 'WBPRB_OTP_VALIDATE', '1207166005457296983'),
  line('otp_password_reset_sms', 'WBPRB_OTP_VALIDATE', '1207166005457296983'),
  line('otp_contact_change_sms', 'WBPRB_OTP_VALIDATE', '1207166005457296983'),
  line('otp_application_edit_sms', 'WBPRB_OTP_VALIDATE', '1207166005457296983'),
  line('otp_contact_request_sms', 'WBPRB_OTP_VALIDATE', '1207166005457296983'),
  line('account_registered_sms', 'WBPRB_ACC_', '1207166005430640863'),
  line('account_password_changed_sms', 'WBPRB_newpwd', '1207166005406234130'),
  line('account_security_notice_sms', 'WBPRB_ACC_ALERT', null),
  line('application_complete_sms_en', 'WBPRB_APPLSUB', '1207166005441553170'),
  line('application_complete_sms_bn', 'WBPRB_APPLSUB', '1207166005441553170'),
  line('application_edited_sms_en', 'WBPRB_APPLSUB', '1207166005441553170'),
  line('application_edited_sms_bn', 'WBPRB_APPLSUB', '1207166005441553170'),
  line('contact_request_warning_sms_en', 'WBPRB_ACC_ALERT', null),
  line('contact_request_done_sms_en', 'WBPRB_ACC_ALERT', null),
];

// The registry with an ID for each text.
const ALL_REGISTERED: TemplateRegistry = {
  ...TEMPLATES,
  sms: TEMPLATES.sms.map((template) =>
    template.registered
      ? template
      : { ...template, registered: true, dltTemplateId: '1207000000000000015' },
  ),
};

interface Run {
  code: number;
  out: string[];
  err: string[];
  calls: number; // the calls of the audit function and of the adapter
}

async function run(
  args: readonly string[],
  env: Record<string, string> = {},
  extra: NotifyCliDeps = {},
): Promise<Run> {
  const result: Run = { code: -1, out: [], err: [], calls: 0 };
  result.code = await runNotifyCli(
    args,
    env,
    { out: (text) => result.out.push(text), err: (text) => result.err.push(text) },
    {
      audit: () => {
        result.calls += 1;
        return Promise.resolve();
      },
      smsAdapter: {
        provider: 'relay',
        send: () => {
          result.calls += 1;
          return Promise.resolve({ providerMessageId: 'msg-1' });
        },
      },
      ...extra,
    },
  );
  return result;
}

function expectPresentRegistry(result: Run): void {
  expect(result.err).toEqual([]);
  expect(result.out.map((text): unknown => JSON.parse(text))).toStrictEqual(LINES);
  expect(result.code).toBe(1);
  expect(result.calls).toBe(0);
}

describe('check-sms-templates', () => {
  it('TC-R1-110-91 check-sms-templates prints each SMS template and gives 1', async () => {
    const result = await run([COMMAND]);
    expectPresentRegistry(result);
    expect(result.out[0]).toBe(
      '{"code":"otp_registration_sms","approvedText":"WBPRB_OTP_VALIDATE","dltTemplateId":"1207166005457296983","registered":true}',
    );
    for (const text of result.out) {
      expect(text).not.toContain('_email');
      // The placeholder ID is not a DLT ID: the line has null.
      expect(text).not.toContain('1007');
    }
    // pnpm can pass a first-level `--`.
    expectPresentRegistry(await run(['--', COMMAND]));
  });

  it('TC-R1-110-92 with each template registered the code is 0', async () => {
    const first = await run([COMMAND], {}, { templates: ALL_REGISTERED });
    expect(first.err).toEqual([]);
    expect(first.code).toBe(0);
    const lines = first.out.map((text) => JSON.parse(text) as Record<string, unknown>);
    expect(lines.map((item) => item.code)).toEqual(LINES.map((item) => item.code));
    for (const item of lines) {
      expect(item.registered).toBe(true);
      expect(item.dltTemplateId).toMatch(/^[0-9]{19}$/);
    }
    expect(await run([COMMAND], {}, { templates: ALL_REGISTERED })).toEqual(first);
  });

  it('TC-R1-110-93 an argument is a usage error, and no line has a secret', async () => {
    const bad = await run([COMMAND, '--to', '9876500001']);
    expect(bad.code).toBe(1);
    expect(bad.out).toEqual([]);
    expect(bad.err).toEqual(['the arguments are not valid. usage: check-sms-templates']);

    const result = await run([COMMAND], {
      CENTRAL_DATABASE_URL: 'postgres://prb_app:pw-unit@127.0.0.1:1/prb_central',
    });
    expectPresentRegistry(result);
    expect(result.out.join('\n')).not.toContain('pw-unit');

    // The usage lines of the present commands do not change.
    expect((await run(['send-test-sms'])).err).toEqual([
      'option --to is missing. usage: send-test-sms --to <10 digit mobile number> --reason <text>',
    ]);
    expect((await run(['other'])).err).toEqual([
      'unknown command. usage: send-test-email --to <address> --reason <text>',
    ]);
  });
});
