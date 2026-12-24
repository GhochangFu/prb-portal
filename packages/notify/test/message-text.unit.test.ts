// R1-113 (owner decision D1): the processor gives the text of the message, its subject, the full
// recipient and the end time of an OTP to its notification_log row, and to no other place.
import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { notifyTestEnv } from '@prb/testing';
import { UnrecoverableError } from 'bullmq';
import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_JOB,
  PermanentSendError,
  SMS_TEMPLATES,
  TransientSendError,
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  createNotificationProcessor,
  encryptJobPayload,
  loadNotifyConfig,
} from '../src/index.js';
import type { JobPayload, NotificationJob, NotificationLogRow } from '../src/index.js';

const config = loadNotifyConfig({ NODE_ENV: 'test', ...notifyTestEnv() });
const T0 = Date.parse('2026-12-07T10:00:00.000Z');
const TTL_MS = 600_000;
const END = new Date(T0 + TTL_MS);
const CODE = '482913';
const MOBILE = '9876500001';
// The approved text with the end time of the job in Indian time (R1-110).
const SMS_TEXT = `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is ${CODE} valid upto 07/12/2026 15:40:00. Please do not share it with anyone. WBPRBR`;
const EMAIL_SUBJECT = 'WBPRB: your OTP for registration';
const EMAIL_TEXT = `${CODE} is your OTP for WBPRB registration. It is valid for 10 minutes. Do not share it with anyone.`;
const STAFF_SUBJECT = 'WBPRB Console: your code for password reset';
const STAFF_TEXT =
  ' is your OTP for your WBPRB Console password reset. It is valid for 10 minutes. Do not share it with anyone.';

const SMS_JOB: JobPayload = {
  templateCode: 'otp_registration_sms',
  channel: 'sms',
  recipient: MOBILE,
  variables: { code: CODE },
  purpose: 'registration',
  expiresAt: END.toISOString(),
  queuedAt: new Date(T0).toISOString(),
};
const EMAIL_JOB: JobPayload = {
  ...SMS_JOB,
  templateCode: 'otp_registration_email',
  channel: 'email',
  recipient: 'known@example.test',
};
const STAFF_JOB: JobPayload = {
  ...EMAIL_JOB,
  templateCode: 'otp_staff_password_reset_email',
  recipient: 'pa1@prb.example.test',
  purpose: 'staff_password_reset',
};

interface Rig {
  rows: NotificationLogRow[];
  lines: { event: unknown; fields: object }[];
  fs: ReturnType<typeof createFakeSmsAdapter>;
  fe: ReturnType<typeof createMemoryEmailAdapter>;
  run(payload: JobPayload, options?: { at?: number; attemptsMade?: number }): Promise<unknown>;
}

// The processor with a store that keeps each row. The clock is T0 + `at` ms.
function rig(insertError?: Error): Rig {
  const rows: NotificationLogRow[] = [];
  const lines: Rig['lines'] = [];
  const fs = createFakeSmsAdapter();
  const fe = createMemoryEmailAdapter();
  const keep = (fields: object): void => {
    lines.push({ event: (fields as { event?: unknown }).event, fields });
  };
  let clock = T0;
  const process = createNotificationProcessor({
    store: {
      exists: () => Promise.resolve(false),
      insert: (row) => {
        if (insertError !== undefined) return Promise.reject(insertError);
        rows.push(row);
        return Promise.resolve(true);
      },
    },
    config,
    logger: { info: keep, warn: keep, error: keep },
    sms: fs,
    email: fe,
    now: () => new Date(clock),
  });
  return {
    rows,
    lines,
    fs,
    fe,
    run(payload, { at = 0, attemptsMade = 0 } = {}) {
      clock = T0 + at;
      const id = randomUUID();
      const job: NotificationJob = {
        id,
        name: NOTIFICATION_JOB,
        data: encryptJobPayload(config.notifyJobKey, id, payload),
        attemptsMade,
        opts: { attempts: 4 },
      };
      return process(job);
    },
  };
}

function caught(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe('the text of a message in its notification_log row', () => {
  it('TC-R1-113-05 a sent row has the values that the adapter got', async () => {
    const r = rig();
    expect(await r.run(SMS_JOB)).toEqual({ status: 'sent' });
    expect(await r.run(EMAIL_JOB)).toEqual({ status: 'sent' });
    expect(r.rows).toMatchObject([
      {
        status: 'sent',
        subject: null,
        messageText: SMS_TEXT,
        recipient: MOBILE,
        recipientMasked: '98******01',
        expiresAt: END,
      },
      {
        status: 'sent',
        subject: EMAIL_SUBJECT,
        messageText: EMAIL_TEXT,
        recipient: 'known@example.test',
        recipientMasked: 'kn***@example.test',
        expiresAt: END,
      },
    ]);
    expect(r.fs.sent[0]?.text).toBe(r.rows[0]?.messageText);
    expect(r.fe.sent[0]?.text).toBe(r.rows[1]?.messageText);
    expect(r.fe.sent[0]?.subject).toBe(r.rows[1]?.subject);
  });

  it('TC-R1-113-07 a failed row has the text, and a retry writes no row', async () => {
    const saved = { messageText: SMS_TEXT, recipient: MOBILE, expiresAt: END };
    const permanent = rig();
    permanent.fs.failNext(1, () => new PermanentSendError('refused'));
    await caught(permanent.run(SMS_JOB));
    expect(permanent.rows).toMatchObject([
      { status: 'failed', attempts: 1, errorCode: 'permanent_send_error', ...saved },
    ]);

    const last = rig();
    last.fs.failNext(1, () => new TransientSendError('timeout'));
    await caught(last.run(SMS_JOB, { attemptsMade: 3 }));
    expect(last.rows).toMatchObject([
      { status: 'failed', attempts: 4, errorCode: 'transient_send_error', ...saved },
    ]);

    const first = rig();
    first.fs.failNext(1, () => new TransientSendError('timeout'));
    expect(await caught(first.run(SMS_JOB))).toBeInstanceOf(Error);
    expect(first.rows).toEqual([]);
  });

  it('TC-R1-113-08 an expired row has the text of the message that was not sent', async () => {
    const saved = { messageText: SMS_TEXT, recipient: MOBILE, expiresAt: END };
    const inTime = rig();
    expect(await inTime.run(SMS_JOB, { at: TTL_MS - 1 })).toEqual({ status: 'sent' });
    expect(inTime.fs.calls).toBe(1);
    expect(inTime.rows).toMatchObject([{ status: 'sent', ...saved }]);
    for (const attemptsMade of [0, 1]) {
      const late = rig();
      expect(await late.run(SMS_JOB, { at: TTL_MS, attemptsMade })).toEqual({ status: 'expired' });
      expect(late.fs.calls).toBe(0);
      expect(late.rows).toMatchObject([
        { status: 'expired', errorCode: 'otp_expired', attempts: attemptsMade, ...saved },
      ]);
    }
  });

  it('TC-R1-113-09 a message that does not expire has a null end time', async () => {
    const r = rig();
    await r.run({
      ...SMS_JOB,
      templateCode: 'account_registered_sms',
      variables: { registrationNumber: 'WBPRB26R0000001' },
      purpose: 'account_registered',
      expiresAt: null,
    });
    await r.run({
      ...EMAIL_JOB,
      templateCode: 'account_security_notice_email',
      variables: {},
      purpose: 'account_security_notice',
      expiresAt: null,
    });
    expect(r.rows).toMatchObject([
      {
        status: 'sent',
        subject: null,
        messageText:
          'Your account creation is successful. UID: WBPRB26R0000001, PWD: as chosen by you for West Bengal Police Recruitment Board. Thank you.',
        expiresAt: null,
      },
      {
        status: 'sent',
        subject: 'WBPRB: your account was changed',
        messageText:
          'Your WBPRB password or contact details were changed. If you did not do this, contact the WBPRB helpdesk.',
        expiresAt: null,
      },
    ]);
  });

  it.each<[string, JobPayload, string]>([
    ['(a)', { ...EMAIL_JOB, templateCode: 'otp_gone_email' }, 'unknown_template'],
    ['(b)', { ...EMAIL_JOB, templateCode: 'otp_registration_sms' }, 'template_channel_mismatch'],
    ['(c)', { ...EMAIL_JOB, variables: {} }, 'missing_template_variable'],
    ['(d)', { ...EMAIL_JOB, variables: { code: '' } }, 'invalid_template_variable'],
    ['(e)', { ...EMAIL_JOB, variables: { code: '1'.repeat(201) } }, 'invalid_template_variable'],
    ['(f)', { ...EMAIL_JOB, variables: { code: CODE, other: 'x' } }, 'unknown_template_variable'],
    ['(g)', { ...SMS_JOB, variables: { code: '1'.repeat(31) } }, 'invalid_template_variable'],
  ])(
    'TC-R1-113-13 %s a text that cannot be rendered gives a failed row with no text',
    async (_name, payload, errorCode) => {
      const r = rig();
      const error = await caught(r.run(payload));
      expect(error).toBeInstanceOf(UnrecoverableError);
      expect((error as Error).message).toBe(errorCode);
      expect(r.fs.calls + r.fe.calls).toBe(0);
      expect(r.rows).toMatchObject([
        {
          status: 'failed',
          attempts: 1,
          errorCode,
          subject: null,
          messageText: null,
          recipient: payload.recipient,
          expiresAt: END,
        },
      ]);
    },
  );

  it('TC-R1-113-13 (h) an expired job whose text cannot be rendered stays expired', async () => {
    const r = rig();
    const job = { ...EMAIL_JOB, variables: { code: '' } };
    expect(await r.run(job, { at: TTL_MS })).toEqual({ status: 'expired' });
    expect(r.fe.calls).toBe(0);
    expect(r.rows).toMatchObject([
      {
        status: 'expired',
        errorCode: 'otp_expired',
        subject: null,
        messageText: null,
        recipient: 'known@example.test',
        expiresAt: END,
      },
    ]);
  });

  it('TC-R1-113-16 the row of a staff password reset has no code, the message has it', async () => {
    const saved = {
      subject: STAFF_SUBJECT,
      messageText: `******${STAFF_TEXT}`,
      recipient: 'pa1@prb.example.test',
      expiresAt: END,
    };
    const sent = rig();
    expect(await sent.run(STAFF_JOB)).toEqual({ status: 'sent' });
    expect(sent.fe.sent).toMatchObject([{ subject: STAFF_SUBJECT, text: `${CODE}${STAFF_TEXT}` }]);
    expect(sent.rows).toMatchObject([{ status: 'sent', ...saved }]);

    const failed = rig();
    let given = '';
    failed.fe.send = (message) => {
      given = message.text;
      return Promise.reject(new PermanentSendError('refused'));
    };
    await caught(failed.run(STAFF_JOB));
    expect(given).toBe(`${CODE}${STAFF_TEXT}`);
    expect(failed.rows).toMatchObject([{ status: 'failed', ...saved }]);

    const expired = rig();
    expect(await expired.run(STAFF_JOB, { at: TTL_MS })).toEqual({ status: 'expired' });
    expect(expired.rows).toMatchObject([{ status: 'expired', ...saved }]);
    for (const row of [...sent.rows, ...failed.rows, ...expired.rows]) {
      expect(JSON.stringify(row)).not.toContain(CODE);
    }

    const bad = rig();
    await caught(bad.run({ ...STAFF_JOB, variables: { code: '' } }));
    expect(bad.rows).toMatchObject([
      {
        status: 'failed',
        errorCode: 'invalid_template_variable',
        subject: null,
        messageText: null,
      },
    ]);
  });

  it('TC-R1-113-17 each other OTP is saved with its code in clear', async () => {
    const r = rig();
    const purposes = [
      'registration',
      'password_reset',
      'contact_change',
      'application_edit',
      'contact_request',
    ];
    for (const purpose of purposes) {
      await r.run({ ...SMS_JOB, purpose, templateCode: `otp_${purpose}_sms` });
      await r.run({ ...EMAIL_JOB, purpose, templateCode: `otp_${purpose}_email` });
    }
    expect(r.rows).toHaveLength(10);
    for (const row of r.rows) {
      expect(row.status).toBe('sent');
      expect(row.messageText).toMatch(
        row.channel === 'sms' ? / is 482913 valid upto / : /^482913 is your OTP for /,
      );
      expect(row.messageText).not.toContain('******');
    }
    const texts = (channel: string) =>
      r.rows.filter((row) => row.channel === channel).map((row) => row.messageText);
    expect(texts('sms')).toEqual(r.fs.sent.map((message) => message.text));
    expect(texts('email')).toEqual(r.fe.sent.map((message) => message.text));
  });

  it('TC-R1-113-29 the row of each SMS template has the exact text of the adapter, also when it is refused', async () => {
    const values: Record<string, string> = {
      code: CODE,
      registrationNumber: 'WBPRB26R0000001',
      applicationNo: '2600000001',
    };
    expect(SMS_TEMPLATES.map((template) => template.code)).toContain(
      'account_password_changed_sms',
    );
    for (const template of SMS_TEMPLATES) {
      const job = {
        ...SMS_JOB,
        templateCode: template.code,
        variables: Object.fromEntries(template.variables.map((name) => [name, values[name] ?? ''])),
      };
      const sent = rig();
      expect(await sent.run(job), template.code).toEqual({ status: 'sent' });
      const text = sent.fs.sent[0]?.text ?? '';
      expect(text, template.code).not.toContain('{#var#}');
      expect(text, template.code).not.toContain('******');
      expect(sent.rows, template.code).toMatchObject([{ status: 'sent', messageText: text }]);

      const refused = rig();
      refused.fs.failNext(
        1,
        () => new PermanentSendError('refused', 'sms_template_not_registered'),
      );
      await caught(refused.run(job));
      expect(refused.rows, template.code).toMatchObject([
        { status: 'failed', errorCode: 'sms_template_not_registered', messageText: text },
      ]);
    }
  });

  it('TC-R1-113-30 an OTP SMS with no end time gives a failed row with no text', async () => {
    const r = rig();
    const error = await caught(r.run({ ...SMS_JOB, expiresAt: null }));
    expect(error).toBeInstanceOf(UnrecoverableError);
    expect(r.fs.calls).toBe(0);
    expect(r.rows).toMatchObject([
      {
        status: 'failed',
        errorCode: 'missing_expiry_time',
        messageText: null,
        recipient: MOBILE,
        expiresAt: null,
      },
    ]);
  });

  it('TC-R1-113-21 a refused insert puts no text in a log line or a job error', async () => {
    const refused = Object.assign(new Error(`bad row of ${MOBILE}`), {
      code: '23514',
      detail: `Failing row contains (1, ${SMS_TEXT}, ${MOBILE}).`,
      parameters: [SMS_TEXT, MOBILE],
    });
    const cases = [
      {
        attemptsMade: 0,
        permanent: false,
        message: 'log_store_error',
        event: 'notification_retry',
      },
      {
        attemptsMade: 3,
        permanent: false,
        message: 'log_store_error',
        event: 'notification_failed',
      },
      {
        attemptsMade: 0,
        permanent: true,
        message: 'permanent_send_error',
        event: 'notification_failed',
      },
    ];
    for (const { attemptsMade, permanent, message, event } of cases) {
      const r = rig(refused);
      if (permanent) r.fs.failNext(1, () => new PermanentSendError(SMS_TEXT));
      const error = (await caught(r.run(SMS_JOB, { attemptsMade }))) as Error;
      expect(error).toBeInstanceOf(Error);
      expect(error instanceof UnrecoverableError).toBe(permanent);
      expect(error.message).toBe(message);
      expect(error.cause).toBeUndefined();
      expect(r.lines).toHaveLength(1);
      expect(r.lines[0]).toMatchObject({ event, fields: { causeCode: '23514' } });
      const seen = [
        JSON.stringify(r.lines),
        JSON.stringify(error),
        inspect(error, { depth: 10 }),
        error.stack ?? '',
      ].join('\n');
      for (const secret of [CODE, MOBILE, 'Your OTP for mobile verification'])
        expect(seen).not.toContain(secret);
    }
  });
});
