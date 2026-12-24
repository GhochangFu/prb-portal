// The SMS of the worker through the relay adapter (R1-110, design 18) against a stub server on
// 127.0.0.1. No test calls the real relay. The settings are those of SMS_ADAPTER=relay, and the
// option smsAdapter is the adapter with the address of the stub: the settings permit only https:,
// and the stub uses http:. No row, log line, job error or Redis value holds the number, the code
// or a part of the relay answer.
import { createSmsRelayAdapter } from '@prb/notify';
import type { SmsAdapter } from '@prb/notify';
import type { Job } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IPA, T0, useNotifyWorld } from './notify-world.js';
import type { NotifyWorld } from './notify-world.js';
import { answerWith, dataOf, relayEcho, relayGood, startStub } from './sms-relay-stub.js';
import type { Stub, StubAnswer } from './sms-relay-stub.js';

const NUMBER = '9876500001';
const DLT_ID = '1207166005457296983';
const RELAY = { SMS_ADAPTER: 'relay', SMS_RELAY_URL: 'https://sms-relay.example.test' };

const world = useNotifyWorld();

let stub: Stub;

beforeEach(async () => {
  stub = await startStub(relayGood());
});

afterEach(async () => {
  await stub.close();
});

function adapter(): SmsAdapter {
  return createSmsRelayAdapter({ baseUrl: stub.url, timeoutMs: 2000 });
}

function configure(w: NotifyWorld, changes: Record<string, string> = {}): void {
  w.configure({ ...RELAY, ...changes });
}

function startW(w: NotifyWorld): Promise<void> {
  return w.startW({ smsAdapter: adapter() });
}

async function requestSms(w: NotifyWorld): Promise<void> {
  const result = await w.service.requestOtp({
    purpose: 'registration',
    channel: 'sms',
    recipient: NUMBER,
    ip: IPA,
  });
  expect(result).toMatchObject({ status: 'accepted' });
}

// The ID and the code of the 1 job of the queue.
async function otpJob(w: NotifyWorld): Promise<{ jobId: string; code: string }> {
  const payloads = [...(await w.payloads())];
  expect(payloads).toHaveLength(1);
  const [jobId, payload] = payloads[0] ?? [];
  const code = payload?.variables.code;
  if (jobId === undefined || code === undefined) throw new Error('no OTP job');
  return { jobId, code };
}

async function finishedJob(w: NotifyWorld, jobId: string): Promise<Job> {
  const job = (await w.queue.getJob(jobId)) as Job | undefined;
  if (job === undefined) throw new Error('no job');
  return job;
}

// Waits for the rows of the jobs, then for the end of the jobs.
async function jobEnd(w: NotifyWorld, rows = 1): Promise<void> {
  await w.until(async () => (await w.logRows()).length === rows);
  await w.idle();
}

function expectNoLeak(codes: string[], texts: string[]): void {
  const host = stub.url.slice('http://'.length);
  for (const text of texts) {
    for (const secret of [
      NUMBER,
      ...codes,
      'is your OTP',
      'Your OTP for mobile verification',
      'valid upto',
      'relay-echo',
      host,
    ]) {
      expect(text).not.toContain(secret);
    }
  }
}

// R1-113: the row has the text of the message and the full number, but nothing of the relay.
function expectSavedText(row: Record<string, unknown> | undefined, code: string): void {
  expect(row).toMatchObject({ subject: null, recipient: NUMBER });
  expect(String(row?.message_text).includes(` is ${code} valid upto `)).toBe(true);
  const text = JSON.stringify(row);
  expect(text).not.toContain('relay-echo');
  expect(text).not.toContain(stub.url.slice('http://'.length));
}

// The texts of a failed job, the log lines and the Redis. Not its row: the row has the text and
// the recipient (R1-113), see expectSavedText.
async function failedTexts(w: NotifyWorld, job: Job): Promise<string[]> {
  return [w.log.text, job.failedReason, (job.stacktrace ?? []).join('\n'), await w.dump()];
}

// An answer whose body repeats the number and the text.
function echo(status: number): StubAnswer {
  return (request, response, index) =>
    answerWith(status, relayEcho(request))(request, response, index);
}

describe('the queue notification with the SMS relay adapter', () => {
  it('TC-R1-110-61 the worker sends an OTP and writes 1 row', async () => {
    const w = world();
    configure(w);
    const before = await w.auditCounts();
    await requestSms(w);
    const { jobId, code } = await otpJob(w);
    await startW(w);
    await w.idle();

    expect(stub.requests).toHaveLength(1);
    const [request] = stub.requests;
    if (request === undefined) throw new Error('no request');
    expect(dataOf(request).mobileNumbers).toBe(NUMBER);
    expect(dataOf(request).message).toContain(code);
    expect(dataOf(request).senderId).toBe(`WBPRBR#${DLT_ID}#implicit`);

    const rows = await w.logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      job_id: jobId,
      channel: 'sms',
      status: 'sent',
      provider: 'relay',
      provider_message_id: 'msg-1.A_b',
      dlt_template_id: DLT_ID,
      attempts: 1,
      error_code: null,
      recipient_masked: '98******01',
    });
    // Owner decision O5: a message gets no audit row.
    expect(await w.auditCounts()).toEqual(before);
    const job = await finishedJob(w, jobId);
    expectSavedText(rows[0], code);
    expectNoLeak(
      [code],
      [w.log.text, JSON.stringify([job.returnvalue, job.failedReason, job.stacktrace])],
    );
  });

  it('TC-R1-110-62 TC-R1-113-31 a template that is not registered: the SMS fails with 1 row, the email goes out', async () => {
    const w = world();
    w.configure({ ...RELAY, NOTIFY_ATTEMPTS: '4' });
    await w.notifier.enqueue({
      templateCode: 'account_security_notice_sms',
      channel: 'sms',
      recipient: NUMBER,
      variables: {},
      purpose: 'account_security_notice',
    });
    const email = await w.service.requestOtp({
      purpose: 'registration',
      channel: 'email',
      recipient: 'known@example.test',
      ip: IPA,
    });
    expect(email).toMatchObject({ status: 'accepted' });
    const codes = [...(await w.payloads()).values()].flatMap((p) => p.variables.code ?? []);
    expect(codes).toHaveLength(1);
    await w.startW({ smsAdapter: adapter() });
    await jobEnd(w, 2);

    expect(stub.requests).toHaveLength(0);
    const rows = await w.logRows();
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.channel === 'sms')).toMatchObject({
      status: 'failed',
      provider: 'relay',
      attempts: 1,
      error_code: 'sms_template_not_registered',
      provider_message_id: null,
      // R1-113: the text that the relay did not get, and the full number.
      message_text:
        'A change of your contact details for West Bengal Police Recruitment Board was completed. If it was not you, contact the WBPRB helpdesk at once. WBPRB',
      recipient: NUMBER,
      expires_at: null,
    });
    expect(rows.find((row) => row.channel === 'email')).toMatchObject({ status: 'sent' });
    expect(w.events('notification_retry')).toHaveLength(0);
    expect(w.fe.sent).toHaveLength(1);
    expectNoLeak(codes, [w.log.text]);
  });

  it.each<[string, StubAnswer, string]>([
    ['(a) 403', echo(403), 'sms_relay_ip_refused'],
    ['(b) 400', echo(400), 'permanent_send_error'],
    ['(c) 200 with FAILED', answerWith(200, '{"status":"FAILED"}'), 'sms_relay_not_accepted'],
    [
      '(e) 200 with OK and a failed number',
      answerWith(
        200,
        '{"status":"OK","msgid":"msg-1.A_b","data":[{"mobile":"+919876500001","status":"FAILED"}]}',
      ),
      'sms_relay_number_failed',
    ],
  ])('TC-R1-110-63 %s stops the job with no retry', async (_name, answer, errorCode) => {
    const w = world();
    configure(w, { NOTIFY_ATTEMPTS: '4', NOTIFY_BACKOFF_MS: '100' });
    stub.answer(answer);
    await requestSms(w);
    const { jobId, code } = await otpJob(w);
    await startW(w);
    await jobEnd(w);

    expect(stub.requests).toHaveLength(1);
    const rows = await w.logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'failed',
      attempts: 1,
      provider_message_id: null,
      error_code: errorCode,
    });
    const job = await finishedJob(w, jobId);
    expect(job.failedReason).toBe(errorCode);
    expectSavedText(rows[0], code);
    expectNoLeak([code], await failedTexts(w, job));
  });

  it('TC-R1-110-63 (d) a relay that stays down gives 4 attempts and 1 failed row', async () => {
    const w = world();
    configure(w, { NOTIFY_ATTEMPTS: '4', NOTIFY_BACKOFF_MS: '100' });
    stub.answer(echo(503));
    await requestSms(w);
    const { jobId, code } = await otpJob(w);
    await startW(w);
    await jobEnd(w);

    expect(stub.requests).toHaveLength(4);
    expect(w.events('notification_retry')).toHaveLength(3);
    expect(w.events('notification_failed')).toHaveLength(1);
    const rows = await w.logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'failed',
      attempts: 4,
      error_code: 'transient_send_error',
    });
    const job = await finishedJob(w, jobId);
    expectSavedText(rows[0], code);
    expectNoLeak([code], await failedTexts(w, job));
  });

  it('TC-R1-113-26 the answer of the relay is not in the row, and the text is only in the row', async () => {
    const w = world();
    configure(w, { NOTIFY_ATTEMPTS: '4', NOTIFY_BACKOFF_MS: '100' });
    stub.answer(echo(400));
    await requestSms(w);
    const { jobId, code } = await otpJob(w);
    await startW(w);
    await jobEnd(w);

    const [request] = stub.requests;
    if (request === undefined) throw new Error('no request');
    const rows = await w.logRows();
    expect(rows).toMatchObject([
      {
        job_id: jobId,
        status: 'failed',
        message_text: dataOf(request).message,
        expires_at: expect.any(Date) as unknown,
      },
    ]);
    expectSavedText(rows[0], code);
    expectNoLeak([code], await failedTexts(w, await finishedJob(w, jobId)));
  });

  it('TC-R1-113-32 the row of a password change has the exact text of the relay, with no password', async () => {
    const w = world();
    configure(w);
    await w.notifier.enqueue({
      templateCode: 'account_password_changed_sms',
      channel: 'sms',
      recipient: NUMBER,
      variables: { registrationNumber: 'WBPRB26R0000001' },
      purpose: 'account_security_notice',
    });
    await startW(w);
    await jobEnd(w);

    const [request] = stub.requests;
    if (request === undefined) throw new Error('no request');
    const text =
      'Your new password for the UID : WBPRB26R0000001 is now active for West Bengal Police Recruitment Board. Thank you.';
    expect(dataOf(request).message).toBe(text);
    expect(await w.logRows()).toMatchObject([
      {
        status: 'sent',
        template_code: 'account_password_changed_sms',
        message_text: text,
        recipient: NUMBER,
        expires_at: null,
      },
    ]);
  });

  it('TC-R1-110-64 a retry after a timeout sends the same message again', async () => {
    const w = world();
    configure(w, { NOTIFY_BACKOFF_MS: '100' });
    stub.answer((request, response, index) =>
      index === 0 ? undefined : relayGood()(request, response, index),
    );
    await requestSms(w);
    await startW(w);
    await w.idle();

    expect(stub.requests).toHaveLength(2);
    expect(stub.requests[1]?.body).toBe(stub.requests[0]?.body);
    const retries = w.events('notification_retry');
    expect(retries).toHaveLength(1);
    expect(retries[0]).toMatchObject({ errorCode: 'transient_send_error' });
    const rows = await w.logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'sent', attempts: 2 });
  });

  it('TC-R1-110-65 2 messages at the same time keep their own number, code and ID', async () => {
    const w = world();
    configure(w, { NOTIFY_CONCURRENCY: '2' });
    stub.answer(async (request, response, index) => {
      await w.until(() => stub.requests.length >= 2);
      const id = `m-${String(dataOf(request).mobileNumbers).slice(-2)}`;
      await relayGood(id)(request, response, index);
    });
    const codes = new Map([
      ['9876500001', '111111'],
      ['9876500002', '222222'],
    ]);
    for (const [recipient, code] of codes) {
      await w.notifier.enqueue({
        templateCode: 'otp_registration_sms',
        channel: 'sms',
        recipient,
        variables: { code },
        purpose: 'registration',
        expiresAt: new Date(T0 + 600_000),
      });
    }
    await startW(w);
    await w.idle();

    const rows = await w.logRows();
    expect(rows).toHaveLength(2);
    for (const end of ['01', '02']) {
      expect(rows.find((row) => row.recipient_masked === `98******${end}`)).toMatchObject({
        status: 'sent',
        provider_message_id: `m-${end}`,
      });
    }
    expect(stub.requests).toHaveLength(2);
    for (const [recipient, code] of codes) {
      const request = stub.requests.find((r) => dataOf(r).mobileNumbers === recipient);
      if (request === undefined) throw new Error('no request');
      const text = String(dataOf(request).message);
      for (const other of codes.values()) {
        expect(text.includes(other)).toBe(other === code);
      }
    }
  });
});
