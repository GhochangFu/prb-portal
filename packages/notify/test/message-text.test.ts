// R1-113 (owner decision D1): the notification worker saves the text of each message in
// notification_log, with a real queue and a real database.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PermanentSendError, TransientSendError, encryptJobPayload } from '../src/index.js';
import type { JobPayload, SmsAdapter, SmsMessage } from '../src/index.js';
import { IPA, T0, useWorkerWorld } from './support/worker-world.js';
import type { LogRow, WorkerWorld } from './support/worker-world.js';

const world = useWorkerWorld();

const SECONDS = 1000;
const CODE = '482913';
const MOBILE = '9876500001';
const END = new Date(T0 + 600 * SECONDS);
const EMAIL_END =
  ' is your OTP for WBPRB registration. It is valid for 10 minutes. Do not share it with anyone.';
const SMS_TEXT = smsText(CODE);

// The approved text with the end time of the job in Indian time (R1-110).
function smsText(code: string): string {
  return `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is ${code} valid upto 07/12/2026 15:40:00. Please do not share it with anyone. WBPRBR`;
}

function smsJob(change: Partial<JobPayload> = {}): JobPayload {
  return {
    templateCode: 'otp_registration_sms',
    channel: 'sms',
    recipient: MOBILE,
    variables: { code: CODE },
    purpose: 'registration',
    expiresAt: END.toISOString(),
    queuedAt: new Date(T0).toISOString(),
    ...change,
  };
}

function emailJob(change: Partial<JobPayload> = {}): JobPayload {
  return smsJob({
    templateCode: 'otp_registration_email',
    channel: 'email',
    recipient: 'known@example.test',
    ...change,
  });
}

// Adds a job to the queue and gives its ID.
async function add(w: WorkerWorld, payload: JobPayload): Promise<string> {
  const jobId = randomUUID();
  await w.queue.add('send', encryptJobPayload(w.config.notifyJobKey, jobId, payload), {
    jobId,
    attempts: 4,
    backoff: { type: 'exponential', delay: 50 },
  });
  return jobId;
}

async function rowsOf(w: WorkerWorld, jobId: string): Promise<LogRow[]> {
  return (await w.logRows()).filter((row) => row.job_id === jobId);
}

// An SMS adapter that answers only after it has `count` messages.
function holdUntil(w: WorkerWorld, count: number): SmsAdapter & { sent: SmsMessage[] } {
  const sent: SmsMessage[] = [];
  return {
    provider: 'fake',
    sent,
    async send(message) {
      sent.push(message);
      await w.until(() => sent.length >= count);
      return { providerMessageId: `held-${String(sent.indexOf(message) + 1)}` };
    },
  };
}

describe('the saved text of a message', () => {
  it('TC-R1-113-06 an SMS row and an e-mail row have the text, and no audit row is made', async () => {
    const w = world();
    const before = await w.auditCounts();
    const sms = await add(w, smsJob());
    const email = await add(w, emailJob());
    await w.startW();
    await w.idle();

    expect(await rowsOf(w, sms)).toMatchObject([
      {
        status: 'sent',
        subject: null,
        message_text: SMS_TEXT,
        recipient: MOBILE,
        expires_at: END,
      },
    ]);
    expect(await rowsOf(w, email)).toMatchObject([
      {
        status: 'sent',
        subject: 'WBPRB: your OTP for registration',
        message_text: `${CODE}${EMAIL_END}`,
        recipient: 'known@example.test',
        expires_at: END,
      },
    ]);
    expect(await w.auditCounts()).toStrictEqual({ ...before, log: before.log + 2 });
  });

  it('TC-R1-113-10 a retry sends the same text again and gives 1 row', async () => {
    const w = world();
    const texts: string[] = [];
    const sms: SmsAdapter = {
      provider: 'fake',
      send(message) {
        texts.push(message.text);
        if (texts.length === 1) return Promise.reject(new TransientSendError('timeout'));
        return Promise.resolve({ providerMessageId: 'fake-2' });
      },
    };
    const id = await add(w, smsJob());
    await w.startW({ sms });
    await w.idle();

    expect(texts).toEqual([SMS_TEXT, SMS_TEXT]);
    expect(await rowsOf(w, id)).toMatchObject([
      { status: 'sent', attempts: 2, message_text: SMS_TEXT },
    ]);
  });

  it('TC-R1-113-11 a Bengali value is saved code point for code point', async () => {
    const w = world();
    const start =
      '\u09A1\u09BC \u09DC \u0995\u09CD\u200D\u09B7 \' " \\ $1 {{applicationNo}} \u{1F600} ';
    const driveName = start + '\u0995'.repeat(200 - Array.from(start).length);
    const id = await add(
      w,
      emailJob({
        templateCode: 'application_complete_email_bn',
        variables: { applicationNo: '2600000001', driveName },
        purpose: 'application_complete',
        expiresAt: null,
      }),
    );
    await w.startW();
    await w.idle();

    const [sent] = w.fe.sent;
    const [row] = await rowsOf(w, id);
    expect(sent?.text.includes(driveName)).toBe(true);
    expect(row).toMatchObject({ status: 'sent', expires_at: null });
    expect(row?.message_text === sent?.text).toBe(true);
    expect(row?.subject === sent?.subject).toBe(true);
  });

  it('TC-R1-113-12 the recipient is saved in its normal form', async () => {
    const w = world();
    const request = (channel: 'sms' | 'email', recipient: string) =>
      w.service.requestOtp({ purpose: 'registration', channel, recipient, ip: IPA });
    const accepted = { status: 'accepted' };
    expect(await request('sms', '+91 98765 00012')).toMatchObject(accepted);
    expect(await request('email', 'Known.Row12@Example.TEST')).toMatchObject(accepted);
    w.at(61);
    expect(await request('sms', '09876500012')).toMatchObject(accepted);
    await w.startW();
    await w.idle();

    const rows = await w.logRows();
    const count = (recipient: string) => rows.filter((row) => row.recipient === recipient).length;
    expect(count('9876500012')).toBe(2);
    expect(count('known.row12@example.test')).toBe(1);
  });

  it('TC-R1-113-14 a text that cannot be rendered keeps its row, with no text', async () => {
    const w = world();
    const before = await w.auditCounts();
    const ids = [
      await add(w, emailJob({ variables: { code: '' } })),
      await add(w, smsJob({ variables: { code: '1'.repeat(31) } })),
    ];
    await w.startW();
    await w.idle();

    for (const [index, id] of ids.entries()) {
      expect(await rowsOf(w, id)).toMatchObject([
        {
          status: 'failed',
          attempts: 1,
          error_code: 'invalid_template_variable',
          subject: null,
          message_text: null,
          recipient: index === 0 ? 'known@example.test' : MOBILE,
          expires_at: END,
        },
      ]);
    }
    expect(w.fs.calls + w.fe.calls).toBe(0);
    expect(w.log.events('notification_retry')).toHaveLength(0);
    expect(w.log.text()).not.toContain('log_store_error');
    expect(await w.auditCounts()).toStrictEqual({ ...before, log: before.log + 2 });
  });

  it('TC-R1-113-15 a text with U+0000 is sent 1 time and its row has no text', async () => {
    const w = world();
    const job = smsJob({ variables: { code: '48\u00002913' } });
    const saved = { message_text: null, subject: null, recipient: MOBILE, expires_at: END };
    const run = async (id: string, now = new Date(T0)): Promise<unknown> =>
      w
        .processor({ now: () => now })({
          id,
          name: 'send',
          data: encryptJobPayload(w.config.notifyJobKey, id, job),
          attemptsMade: 0,
          opts: { attempts: 4 },
        })
        .catch((error: unknown) => (error as Error).message);

    const [sent, failed, expired] = [randomUUID(), randomUUID(), randomUUID()];
    expect(await run(sent)).toEqual({ status: 'sent' });
    expect(w.fs.calls).toBe(1);
    expect(w.fs.sent[0]?.text).toContain('48\u00002913');
    expect(await rowsOf(w, sent)).toMatchObject([{ status: 'sent', attempts: 1, ...saved }]);

    w.fs.failNext(1, () => new PermanentSendError('refused'));
    expect(await run(failed)).toBe('permanent_send_error');
    expect(w.fs.calls).toBe(2);
    expect(await rowsOf(w, failed)).toMatchObject([{ status: 'failed', ...saved }]);

    expect(await run(expired, END)).toEqual({ status: 'expired' });
    expect(w.fs.calls).toBe(2);
    expect(await rowsOf(w, expired)).toMatchObject([{ status: 'expired', ...saved }]);
    expect(w.log.text()).not.toContain('log_store_error');
  });

  it('TC-R1-113-28 (2) an SMS with an unknown template keeps its row', async () => {
    const w = world();
    const job = smsJob({ templateCode: 'otp_gone_sms' });
    const saved = {
      attempts: 1,
      dlt_template_id: null,
      message_text: null,
      recipient: MOBILE,
      expires_at: END,
    };
    const failed = await add(w, job);
    let clock = T0;
    await w.startW({ now: () => new Date(clock) });
    await w.idle();
    expect(await rowsOf(w, failed)).toMatchObject([
      { status: 'failed', error_code: 'unknown_template', ...saved },
    ]);

    clock = END.getTime();
    const expired = await add(w, job);
    await w.idle();
    expect(await rowsOf(w, expired)).toMatchObject([{ status: 'expired', ...saved, attempts: 0 }]);
    expect(w.fs.calls).toBe(0);
    expect(w.log.text()).not.toContain('log_store_error');
  });

  it('TC-R1-113-18 the same job again does not change the row', async () => {
    const w = world();
    const id = randomUUID();
    const job = {
      id,
      name: 'send',
      data: encryptJobPayload(w.config.notifyJobKey, id, smsJob()),
      attemptsMade: 0,
      opts: { attempts: 4 },
    };
    expect(await w.processor()(job)).toEqual({ status: 'sent' });
    const before = await rowsOf(w, id);
    expect(before).toMatchObject([{ message_text: SMS_TEXT }]);
    for (const seconds of [1, 600]) {
      const later = w.processor({ now: () => new Date(T0 + seconds * SECONDS) });
      expect(await later(job)).toEqual({ status: 'duplicate' });
    }
    expect(w.fs.calls).toBe(1);
    expect(await rowsOf(w, id)).toStrictEqual(before);
  });

  it('TC-R1-113-19 the same job 2 times at the same time gives 1 row', async () => {
    const w = world();
    const sms = holdUntil(w, 2);
    const id = randomUUID();
    const job = {
      id,
      name: 'send',
      data: encryptJobPayload(w.config.notifyJobKey, id, smsJob()),
      attemptsMade: 0,
      opts: { attempts: 4 },
    };
    const process = w.processor({ sms });
    const results = await Promise.all([process(job), process(job)]);
    expect(results.map((result) => result.status).sort()).toEqual(['duplicate', 'sent']);
    expect(await rowsOf(w, id)).toMatchObject([{ status: 'sent', message_text: SMS_TEXT }]);
  });

  it('TC-R1-113-20 2 messages at the same time keep their own text', async () => {
    const w = world();
    w.configure({ NOTIFY_CONCURRENCY: '2' });
    const first = await add(w, smsJob());
    const second = await add(w, smsJob({ recipient: '9876500002', variables: { code: '735164' } }));
    await w.startW({ sms: holdUntil(w, 2) });
    await w.idle();

    expect(await rowsOf(w, first)).toMatchObject([{ recipient: MOBILE, message_text: SMS_TEXT }]);
    expect(await rowsOf(w, second)).toMatchObject([
      { recipient: '9876500002', message_text: smsText('735164') },
    ]);
  });

  it('TC-R1-113-22 a job that fails leaves the text only in its row', async () => {
    const w = world();
    w.configure({ NOTIFY_ATTEMPTS: '4', NOTIFY_BACKOFF_MS: '100' });
    const before = await w.auditCounts();
    let text = '';
    const sms: SmsAdapter = {
      provider: 'fake',
      send(message) {
        text = message.text;
        return Promise.reject(new TransientSendError(`cannot send "${text}" to ${message.to}`));
      },
    };
    await w.service.requestOtp({
      purpose: 'registration',
      channel: 'sms',
      recipient: MOBILE,
      ip: IPA,
    });
    const dumps = [await w.dump()];
    await w.startW({ sms });
    await w.until(async () => (await w.queue.getFailedCount()) === 1);
    dumps.push(await w.dump());

    const code = / is ([0-9]{6}) valid upto /.exec(text)?.[1] ?? '';
    expect(code).toMatch(/^[0-9]{6}$/);
    const [job] = await w.queue.getFailed();
    if (job === undefined) throw new Error('no failed job');
    expect(await rowsOf(w, String(job.id))).toMatchObject([
      { status: 'failed', attempts: 4, message_text: text, recipient: MOBILE },
    ]);
    const places = [
      ...dumps,
      w.log.text(),
      JSON.stringify([job.data, job.failedReason, job.stacktrace]),
    ];
    for (const place of places) {
      // The code as a separate value: a time stamp can have the same 6 digits in it.
      expect(place.split(/[^0-9A-Za-z]+/).includes(code)).toBe(false);
      for (const secret of [MOBILE, 'Your OTP for mobile verification']) {
        expect(place.includes(secret)).toBe(false);
      }
    }
    expect(await w.auditCounts()).toStrictEqual({ ...before, log: before.log + 1 });
  });
});
