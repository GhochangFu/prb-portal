// The email of the worker through the ZeptoMail adapter (R1-110, design 18) against a stub server
// on 127.0.0.1. No test calls the real provider. The settings are those of EMAIL_ADAPTER=zeptomail,
// and the option emailAdapter is the adapter with the address of the stub: the settings permit only
// https:, and the stub uses http:. No row, log line, job error or Redis value holds the key, the
// address, the code or a part of the provider answer.
import { createZeptomailEmailAdapter } from '@prb/notify';
import { testPassword } from '@prb/testing';
import type { Job } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IPA, useNotifyWorld } from './notify-world.js';
import type { NotifyWorld } from './notify-world.js';
import { answerWith, apiError, bodyOf, good, startZeptomailStub } from './zeptomail-stub.js';
import type { StubAnswer, StubRequest, ZeptomailStub } from './zeptomail-stub.js';

const KEY = testPassword('zeptomail');
const TO = 'known@example.test';

const world = useNotifyWorld();

let stub: ZeptomailStub;

beforeEach(async () => {
  stub = await startZeptomailStub();
});

afterEach(async () => {
  await stub.close();
});

// The settings of the worker with the ZeptoMail adapter, then W with the adapter on the stub.
function configure(w: NotifyWorld, changes: Record<string, string> = {}): void {
  w.configure({
    EMAIL_ADAPTER: 'zeptomail',
    ZEPTOMAIL_API_KEY: KEY,
    ZEPTOMAIL_API_URL: 'https://zeptomail.example.test',
    ...changes,
  });
}

function startW(w: NotifyWorld): Promise<void> {
  const emailAdapter = createZeptomailEmailAdapter({
    baseUrl: stub.url,
    apiKey: KEY,
    timeoutMs: 2000,
  });
  return w.startW({ emailAdapter });
}

async function requestEmail(w: NotifyWorld): Promise<void> {
  const result = await w.service.requestOtp({
    purpose: 'registration',
    channel: 'email',
    recipient: TO,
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

// Waits for the row of the job, then for the end of the job.
async function jobEnd(w: NotifyWorld): Promise<void> {
  await w.until(async () => (await w.logRows()).length === 1);
  await w.idle();
}

function expectNoLeak(code: string, texts: string[]): void {
  for (const text of texts) {
    for (const secret of [KEY, TO, code, 'is your OTP', 'TM_3004', 'Invalid request']) {
      expect(text).not.toContain(secret);
    }
  }
}

// R1-113: the row has the subject, the text and the full address, but nothing of ZeptoMail.
function expectSavedText(row: Record<string, unknown> | undefined, code: string): void {
  expect(row).toMatchObject({ subject: 'WBPRB: your OTP for registration', recipient: TO });
  expect(String(row?.message_text).startsWith(`${code} is your OTP for `)).toBe(true);
  const text = JSON.stringify(row);
  for (const secret of [KEY, 'TM_3004', 'Invalid request']) expect(text).not.toContain(secret);
}

// The texts of a failed job, the log lines and the Redis. Not its row: the row has the text and
// the recipient (R1-113), see expectSavedText.
async function failedTexts(w: NotifyWorld, job: Job): Promise<string[]> {
  return [w.log.text, job.failedReason, (job.stacktrace ?? []).join('\n'), await w.dump()];
}

function addressOf(request: StubRequest): string | undefined {
  const to = bodyOf(request).to as { email_address: { address: string } }[];
  return to[0]?.email_address.address;
}

// An API error whose body repeats the key, the address and the text.
function errorAnswer(status: number): StubAnswer {
  return (request, response, index) =>
    answerWith(status, apiError(request))(request, response, index);
}

describe('the queue notification with the ZeptoMail adapter', () => {
  it('TC-R1-110-27 the worker sends an OTP with the job ID as reference and writes 1 row', async () => {
    const w = world();
    configure(w);
    const before = await w.auditCounts();
    await requestEmail(w);
    const { jobId, code } = await otpJob(w);
    await startW(w);
    await w.idle();

    expect(stub.requests).toHaveLength(1);
    const [request] = stub.requests;
    if (request === undefined) throw new Error('no request');
    expect(bodyOf(request).client_reference).toBe(jobId);
    expect(bodyOf(request).textbody).toContain(code);
    expect(addressOf(request)).toBe(TO);

    const rows = await w.logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      job_id: jobId,
      status: 'sent',
      provider: 'zeptomail',
      provider_message_id: 'req-1.A_b',
      attempts: 1,
      error_code: null,
      recipient_masked: 'kn***@example.test',
    });
    // Owner decision O5: a message gets no audit row.
    expect(await w.auditCounts()).toEqual(before);
    expect(w.events('notification_sent')).toHaveLength(1);
    const job = await finishedJob(w, jobId);
    expectSavedText(rows[0], code);
    expectNoLeak(code, [
      w.log.text,
      JSON.stringify([job.returnvalue, job.failedReason, job.stacktrace]),
    ]);
  });

  it('TC-R1-110-28 a retry after a timeout sends the same reference and text', async () => {
    const w = world();
    configure(w, { NOTIFY_BACKOFF_MS: '100' });
    stub.answer((request, response, index) =>
      index === 0 ? undefined : good()(request, response, index),
    );
    await requestEmail(w);
    const { jobId } = await otpJob(w);
    await startW(w);
    await w.idle();

    expect(stub.requests).toHaveLength(2);
    const bodies = stub.requests.map(bodyOf);
    expect(bodies.map((body) => body.client_reference)).toEqual([jobId, jobId]);
    expect(bodies[1]?.textbody).toBe(bodies[0]?.textbody);
    const retries = w.events('notification_retry');
    expect(retries).toHaveLength(1);
    expect(retries[0]).toMatchObject({ errorCode: 'transient_send_error' });
    const rows = await w.logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'sent', attempts: 2 });
  });

  it.each<[string, StubAnswer, string]>([
    ['(a) 401', errorAnswer(401), 'zeptomail_key_refused'],
    ['(b) 400', errorAnswer(400), 'permanent_send_error'],
    ['(c) 201 with {}', answerWith(201, '{}'), 'zeptomail_unexpected_answer'],
  ])('TC-R1-110-29 %s stops the job with no retry', async (_name, answer, errorCode) => {
    const w = world();
    configure(w, { NOTIFY_ATTEMPTS: '4' });
    stub.answer(answer);
    await requestEmail(w);
    const { jobId, code } = await otpJob(w);
    await startW(w);
    await jobEnd(w);

    expect(stub.requests).toHaveLength(1);
    expect(await w.logRows()).toMatchObject([
      { status: 'failed', attempts: 1, provider_message_id: null, error_code: errorCode },
    ]);
    const job = await finishedJob(w, jobId);
    expect(job.failedReason).toBe(errorCode);
    expectSavedText((await w.logRows())[0], code);
    expectNoLeak(code, await failedTexts(w, job));
  });

  it('TC-R1-110-30 a provider that stays down gives 4 attempts and 1 failed row', async () => {
    const w = world();
    configure(w, { NOTIFY_ATTEMPTS: '4', NOTIFY_BACKOFF_MS: '100' });
    stub.answer(errorAnswer(503));
    await requestEmail(w);
    const { jobId, code } = await otpJob(w);
    await startW(w);
    await jobEnd(w);

    expect(stub.requests).toHaveLength(4);
    expect(w.events('notification_retry')).toHaveLength(3);
    expect(w.events('notification_failed')).toHaveLength(1);
    expect(await w.logRows()).toMatchObject([
      { status: 'failed', attempts: 4, error_code: 'transient_send_error' },
    ]);
    const job = await finishedJob(w, jobId);
    expectSavedText((await w.logRows())[0], code);
    expectNoLeak(code, await failedTexts(w, job));
  });

  it('TC-R1-110-31 2 messages at the same time keep their own reference and message ID', async () => {
    const w = world();
    configure(w, { NOTIFY_CONCURRENCY: '2' });
    stub.answer(async (request, response, index) => {
      await w.until(() => stub.requests.length >= 2);
      await good(`r-${String(bodyOf(request).client_reference)}`)(request, response, index);
    });
    for (const recipient of ['a1@example.test', 'b1@example.test']) {
      await w.notifier.enqueue({
        templateCode: 'otp_staff_password_reset_email',
        channel: 'email',
        recipient,
        variables: { code: '123456' },
        purpose: 'staff_password_reset',
      });
    }
    const payloads = await w.payloads();
    await startW(w);
    await w.idle();

    const rows = await w.logRows();
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({
        status: 'sent',
        provider_message_id: `r-${String(row.job_id)}`,
      });
    }
    expect(new Set(rows.map((row) => row.job_id))).toEqual(new Set(payloads.keys()));
    for (const request of stub.requests) {
      const recipient = payloads.get(String(bodyOf(request).client_reference))?.recipient;
      expect(recipient).toBeDefined();
      expect(addressOf(request)).toBe(recipient);
    }
  });
});
