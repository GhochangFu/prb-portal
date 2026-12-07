// The notification worker (design 14, 16, 18): the send from the queue through an adapter, the
// retries, the expiry, the permanent errors, the refused jobs and 1 audited log row for each
// message. No log line, job error, row or Redis value holds a code or a full recipient.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { UnrecoverableError, Worker } from 'bullmq';
import type { Job } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NOTIFICATION_QUEUE,
  PermanentSendError,
  TransientSendError,
  createNotificationProcessor,
  encryptJobPayload,
} from '../src/index.js';
import type { JobPayload, NotificationLogStore, OtpTarget } from '../src/index.js';
import { IPA, T0, useWorkerWorld } from './support/worker-world.js';
import type { LogRow } from './support/worker-world.js';

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return {
    ...real,
    randomInt: vi.fn(real.randomInt),
    timingSafeEqual: vi.fn(real.timingSafeEqual),
  };
});

const world = useWorkerWorld();

const ACCEPTED = { status: 'accepted', expiresInSeconds: 300, resendAfterSeconds: 60 };
const SECONDS = 1000;

// The next code of generateOtpCode.
function nextCode(code: number): void {
  vi.mocked(randomInt).mockReturnValueOnce(code as never);
}

function request(change: Partial<OtpTarget> = {}): Promise<unknown> {
  return world().service.requestOtp({
    purpose: 'registration',
    channel: 'sms',
    recipient: '9876500001',
    ip: IPA,
    ...change,
  });
}

// The 1 job of the queue.
async function onlyJob(): Promise<Job> {
  const jobs = await world().queue.getJobs();
  expect(jobs).toHaveLength(1);
  const job = jobs[0];
  if (job === undefined) throw new Error('no job');
  return job;
}

async function jobOf(id: string): Promise<Job> {
  const job = await world().queue.getJob(id);
  if (job === undefined) throw new Error('no job');
  return job;
}

async function rowsOf(jobId: string): Promise<LogRow[]> {
  return (await world().logRows()).filter((row) => row.job_id === jobId);
}

// 1 audit_event row notification.send of the job and 1 audit_change row INSERT of its
// notification_log row in the same transaction.
async function expectAudited(jobId: string): Promise<{ event: LogRow; change: LogRow }> {
  const { events, changes } = await world().auditOf(jobId);
  expect(events).toHaveLength(1);
  expect(changes).toHaveLength(1);
  const event = events[0] ?? {};
  const change = changes[0] ?? {};
  expect(event).toMatchObject({
    actor_id: 'notification-send',
    actor_role: 'system',
    action: 'notification.send',
    object_type: 'notification',
    object_id: jobId,
    ip: null,
  });
  expect(change).toMatchObject({
    table_name: 'notification_log',
    operation: 'INSERT',
    db_user: 'prb_app',
    txid: event.txid,
  });
  return { event, change };
}

// A payload as the notifier makes it.
function payload(change: Partial<JobPayload> = {}): JobPayload {
  return {
    templateCode: 'otp_registration_sms',
    channel: 'sms',
    recipient: '9876500001',
    variables: { code: '000000' },
    purpose: 'registration',
    expiresAt: new Date(T0 + 300 * SECONDS).toISOString(),
    queuedAt: new Date(T0).toISOString(),
    ...change,
  };
}

beforeEach(() => {
  vi.mocked(randomInt).mockClear();
});

describe('the notification worker', () => {
  it('TC-R1-05-10 Redis holds no code, recipient or key before and after the send and the verify', async () => {
    const w = world();
    nextCode(482913);
    expect(await request({ recipient: '+91 98765 00001' })).toEqual(ACCEPTED);
    const dumps = [await w.dump()];

    await w.startW();
    await w.until(() => w.fs.sent.length === 1);
    dumps.push(await w.dump());

    const verified = await w.service.verifyOtp({
      purpose: 'registration',
      channel: 'sms',
      recipient: '9876500001',
      code: '482913',
      ip: IPA,
    });
    if (!('verified' in verified) || !verified.verified) throw new Error('the verify is not right');
    dumps.push(await w.dump());

    const secrets = ['482913', '9876500001', '919876500001', w.env.OTP_HMAC_KEY];
    secrets.push(w.env.NOTIFY_JOB_KEY);
    for (const dump of dumps) {
      for (const secret of secrets) expect(dump.includes(secret)).toBe(false);
    }
    const last = dumps[2] ?? '';
    expect(last.includes(verified.verificationToken)).toBe(false);
    expect(last.split('\n').some((line) => line.startsWith('otp:state:'))).toBe(false);
    expect((await w.redis.keys('otp:state:*')).length).toBe(0);
  });

  it('TC-R1-05-18 (delivery) only the known recipient of a password reset gets a message', async () => {
    const w = world();
    expect(await request({ recipient: '9876500001' })).toEqual(ACCEPTED);
    expect(await request({ recipient: '9876500002' })).toEqual(ACCEPTED);
    expect(await request({ purpose: 'password_reset', recipient: '9876500003' })).toEqual(ACCEPTED);
    expect(
      await request({
        purpose: 'password_reset',
        channel: 'email',
        recipient: 'known@example.test',
      }),
    ).toEqual(ACCEPTED);
    expect(await request({ purpose: 'contact_change', recipient: '9876500004' })).toEqual(ACCEPTED);

    await w.startW();
    await w.idle();

    const sms = w.fs.sent
      .map((message) => [message.to, message.dltTemplateId])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(sms).toEqual([
      ['+919876500001', '1007000000000000011'],
      ['+919876500002', '1007000000000000011'],
      ['+919876500004', '1007000000000000013'],
    ]);
    expect(w.fe.sent.map((message) => [message.to, message.subject])).toEqual([
      ['known@example.test', 'WBPRB: your OTP for password reset'],
    ]);
    expect(w.fs.sent.some((message) => message.to === '+919876500003')).toBe(false);
    expect(w.fs.calls).toBe(3);
    expect(w.fe.calls).toBe(1);
  });

  it('TC-R1-05-60 (worker) the log row of a sent SMS', async () => {
    const w = world();
    nextCode(482913);
    const before = await w.auditCounts();
    await request();
    const job = await onlyJob();
    await w.startW();
    await w.idle();

    const rows = await rowsOf(String(job.id));
    expect(rows).toStrictEqual([
      {
        id: expect.any(String) as unknown,
        job_id: job.id,
        purpose: 'registration',
        channel: 'sms',
        template_code: 'otp_registration_sms',
        dlt_template_id: '1007000000000000011',
        recipient_masked: '98******01',
        status: 'sent',
        provider: 'fake',
        provider_message_id: 'fake-sms-1',
        attempts: 1,
        error_code: null,
        queued_at: new Date(T0),
        finished_at: expect.any(Date) as unknown,
      },
    ]);
    expect((await w.auditCounts()).log).toBe(before.log + 1);
    const text = JSON.stringify(rows);
    expect(text.includes('482913')).toBe(false);
    expect(text.includes('9876500001')).toBe(false);
    expect(await job.getState()).toBe('completed');
    expect((await jobOf(String(job.id))).returnvalue).toStrictEqual({ status: 'sent' });
    const sent = w.log.events('notification_sent');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.fields).toStrictEqual({
      event: 'notification_sent',
      jobId: job.id,
      attempt: 1,
      channel: 'sms',
      templateCode: 'otp_registration_sms',
      purpose: 'registration',
      provider: 'fake',
    });
  });

  it('TC-R1-05-61 (worker) the insert is audited', async () => {
    const w = world();
    nextCode(482913);
    const before = await w.auditCounts();
    await request();
    const job = await onlyJob();
    await w.startW();
    await w.idle();

    const { event, change } = await expectAudited(String(job.id));
    expect(event.new_value).toStrictEqual({
      status: 'sent',
      channel: 'sms',
      templateCode: 'otp_registration_sms',
      attempts: 1,
    });
    const after = await w.auditCounts();
    expect(after.event).toBe(before.event + 1);
    expect(after.change).toBe(before.change + 1);
    const text = JSON.stringify([event, change]);
    expect(text.includes('482913')).toBe(false);
    expect(text.includes('9876500001')).toBe(false);
  });

  it('TC-R1-05-46 a hand-made job is refused with no send and no row', async () => {
    const w = world();
    const before = await w.auditCounts();
    await w.startW();

    const ids = [randomUUID(), randomUUID(), randomUUID()] as const;
    const changed = encryptJobPayload(w.config.notifyJobKey, ids[0], payload());
    const bytes = Buffer.from(changed.enc, 'base64url');
    const last = bytes.length - 1;
    bytes.writeUInt8(bytes.readUInt8(last) ^ 1, last);
    const otherKey = encryptJobPayload(randomBytes(32), ids[1], payload());
    const clear = {
      templateCode: 'otp_registration_sms',
      channel: 'sms',
      recipient: '9876500001',
      variables: { code: '000000' },
    };
    const data = [{ v: 1, enc: bytes.toString('base64url') }, otherKey, clear];
    for (const [index, id] of ids.entries()) {
      await w.queue.add('send', data[index], { jobId: id, attempts: 4 });
    }
    await w.idle();

    expect(w.fs.calls).toBe(0);
    for (const id of ids) {
      const job = await jobOf(id);
      expect(await job.getState()).toBe('failed');
      expect(job.attemptsMade).toBe(1);
      expect(job.failedReason).toBe('invalid_job_payload');
    }
    const failed = w.log.events('notification_failed');
    expect(failed).toHaveLength(3);
    for (const line of failed) expect(line.fields.errorCode).toBe('invalid_job_payload');
    expect(w.log.text().includes('9876500001')).toBe(false);
    expect(w.log.text().includes('000000')).toBe(false);
    expect(await w.auditCounts()).toStrictEqual(before);
  });

  it('TC-R1-05-46 (processor) a job with another name or a bad job ID is refused', async () => {
    const w = world();
    const process = w.processor();
    const id = randomUUID();
    const data = encryptJobPayload(w.config.notifyJobKey, id, payload());
    const jobs = [
      { id, name: 'other', data, attemptsMade: 0, opts: { attempts: 4 } },
      { id: '9876500001', name: 'send', data, attemptsMade: 0, opts: { attempts: 4 } },
      { name: 'send', data, attemptsMade: 0, opts: {} },
    ];
    for (const job of jobs) {
      const error: unknown = await process(job).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(UnrecoverableError);
      expect((error as Error).message).toBe('invalid_job_payload');
    }
    expect(w.fs.calls).toBe(0);
    const failed = w.log.events('notification_failed');
    expect(failed.map((line) => line.fields)).toStrictEqual([
      { event: 'notification_failed', jobId: id, attempt: 1, errorCode: 'invalid_job_payload' },
      { event: 'notification_failed', attempt: 1, errorCode: 'invalid_job_payload' },
      { event: 'notification_failed', attempt: 1, errorCode: 'invalid_job_payload' },
    ]);
    expect(w.log.text().includes('9876500001')).toBe(false);
  });

  it('TC-R1-05-48 a failed send keeps no message text', async () => {
    const w = world();
    w.configure({ NOTIFY_BACKOFF_MS: '100' });
    nextCode(482913);
    w.fs.failNext(
      Infinity,
      () => new TransientSendError('provider said: 482913 is your OTP for +919876500001'),
    );
    await request();
    const job = await onlyJob();
    await w.startW();
    await w.until(async () => (await w.queue.getFailedCount()) === 1);

    expect(w.fs.calls).toBe(4);
    const rows = await rowsOf(String(job.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'failed',
      attempts: 4,
      error_code: 'transient_send_error',
      provider_message_id: null,
    });
    const failed = await jobOf(String(job.id));
    expect(failed.failedReason).toBe('transient_send_error');
    expect((failed.stacktrace ?? []).join('\n').includes('provider said')).toBe(false);
    expect(w.log.events('notification_retry')).toHaveLength(3);
    expect(w.log.events('notification_failed')).toHaveLength(1);
    const dump = await w.dump();
    for (const secret of ['482913', '9876500001']) {
      expect(dump.includes(secret)).toBe(false);
      expect(w.log.text().includes(secret)).toBe(false);
    }
  });

  it('TC-R1-05-48 (store) a failure of the log store gives a clean job error', async () => {
    const w = world();
    const broken = new Error('connect ECONNREFUSED for 9876500001');
    const store: NotificationLogStore = {
      exists: () => Promise.reject(Object.assign(broken, { code: 'ECONNREFUSED' })),
      insert: () => Promise.reject(broken),
    };
    const process = createNotificationProcessor({
      store,
      config: w.config,
      logger: w.log,
      sms: w.fs,
      email: w.fe,
    });
    const id = randomUUID();
    const data = encryptJobPayload(w.config.notifyJobKey, id, payload());
    for (const attemptsMade of [0, 3]) {
      const error: unknown = await process({
        id,
        name: 'send',
        data,
        attemptsMade,
        opts: { attempts: 4 },
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(UnrecoverableError);
      expect((error as Error).message).toBe('log_store_error');
    }
    expect(w.fs.calls).toBe(0);
    const fields = {
      jobId: id,
      channel: 'sms',
      templateCode: 'otp_registration_sms',
      purpose: 'registration',
      provider: 'fake',
      errorCode: 'log_store_error',
      errorName: 'Error',
      causeCode: 'ECONNREFUSED',
    };
    expect(w.log.lines.map((line) => [line.level, line.fields])).toStrictEqual([
      ['warn', { event: 'notification_retry', attempt: 1, ...fields }],
      ['error', { event: 'notification_failed', attempt: 4, ...fields }],
    ]);
    expect(w.log.text().includes('9876500001')).toBe(false);
  });

  it('TC-R1-05-49 a permanent error gives no retry', async () => {
    const w = world();
    w.fs.failNext(1, () => new PermanentSendError('refused'));
    await request();
    const job = await onlyJob();
    await w.startW();
    await w.idle();

    expect(w.fs.calls).toBe(1);
    const failed = await jobOf(String(job.id));
    expect(await failed.getState()).toBe('failed');
    expect(failed.attemptsMade).toBe(1);
    expect(failed.failedReason).toBe('permanent_send_error');
    const rows = await rowsOf(String(job.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'failed',
      attempts: 1,
      error_code: 'permanent_send_error',
      provider_message_id: null,
    });
    expect(w.log.events('notification_failed')).toHaveLength(1);
    expect(w.log.events('notification_retry')).toHaveLength(0);
  });

  it('TC-R1-05-49 (store down after a permanent error) the job is not retried and the adapter is called once', async () => {
    const w = world();
    w.configure({ NOTIFY_BACKOFF_MS: '100' });
    w.fs.failNext(1, () => new PermanentSendError('refused'));
    const broken = Object.assign(new Error('connect ECONNREFUSED for 9876500001'), {
      code: 'ECONNREFUSED',
    });
    const store: NotificationLogStore = {
      exists: () => Promise.resolve(false),
      insert: () => Promise.reject(broken),
    };
    const process = createNotificationProcessor({
      store,
      config: w.config,
      logger: w.log,
      sms: w.fs,
      email: w.fe,
      now: () => new Date(T0),
    });
    await request();
    const job = await onlyJob();
    const worker = new Worker(NOTIFICATION_QUEUE, (next) => process(next), {
      connection: w.queue.opts.connection,
      ...(w.queue.opts.prefix === undefined ? {} : { prefix: w.queue.opts.prefix }),
    });
    try {
      await w.idle();
    } finally {
      await worker.close();
    }

    expect(w.fs.calls).toBe(1);
    const failed = await jobOf(String(job.id));
    expect(await failed.getState()).toBe('failed');
    expect(failed.attemptsMade).toBe(1);
    expect(failed.failedReason).toBe('permanent_send_error');
    expect(w.log.lines.map((line) => [line.level, line.fields])).toStrictEqual([
      [
        'error',
        {
          event: 'notification_failed',
          jobId: String(job.id),
          attempt: 1,
          channel: 'sms',
          templateCode: 'otp_registration_sms',
          purpose: 'registration',
          provider: 'fake',
          errorCode: 'permanent_send_error',
          storeError: 'log_store_error',
          errorName: 'Error',
          causeCode: 'ECONNREFUSED',
        },
      ],
    ]);
    expect(w.log.text().includes('9876500001')).toBe(false);
  });

  it('TC-R1-05-50 (a) an expired code is not sent', async () => {
    const w = world();
    await request();
    const job = await onlyJob();
    await w.startW({ now: () => new Date(T0 + 300 * SECONDS) });
    await w.idle();

    expect(w.fs.calls).toBe(0);
    const rows = await rowsOf(String(job.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'expired', error_code: 'otp_expired', attempts: 0 });
    const done = await jobOf(String(job.id));
    expect(await done.getState()).toBe('completed');
    expect(done.returnvalue).toStrictEqual({ status: 'expired' });
    const expired = w.log.events('notification_expired');
    expect(expired).toHaveLength(1);
    expect(expired[0]?.level).toBe('warn');
  });

  it('TC-R1-05-50 (b) a retry after the expiry is not sent', async () => {
    const w = world();
    w.configure({ NOTIFY_BACKOFF_MS: '100' });
    w.fs.failNext(1, () => new TransientSendError('timeout'));
    await request();
    const job = await onlyJob();
    await w.startW({ now: () => new Date(T0 + (w.fs.calls === 0 ? 299 : 300) * SECONDS) });
    await w.idle();

    expect(w.fs.calls).toBe(1);
    const rows = await rowsOf(String(job.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'expired', error_code: 'otp_expired', attempts: 1 });
    const done = await jobOf(String(job.id));
    expect(await done.getState()).toBe('completed');
    expect(done.returnvalue).toStrictEqual({ status: 'expired' });
    expect(w.log.events('notification_retry')).toHaveLength(1);
    expect(w.log.events('notification_expired')).toHaveLength(1);
  });

  it('TC-R1-05-51 a job that runs 2 times sends 1 message', async () => {
    const w = world();
    await request();
    const j = await onlyJob();
    const process = w.processor();
    const job = { id: j.id, name: j.name, data: j.data as unknown, attemptsMade: 0 };
    const run = () => process({ ...job, opts: { attempts: 4 } });

    expect(await run()).toStrictEqual({ status: 'sent' });
    const before = await w.auditCounts();
    expect(await run()).toStrictEqual({ status: 'duplicate' });

    expect(w.fs.calls).toBe(1);
    expect(await rowsOf(String(j.id))).toHaveLength(1);
    expect(w.log.events('notification_duplicate')).toHaveLength(1);
    expect((await w.auditCounts()).event).toBe(before.event);
  });

  it('TC-R1-05-51 (store) a second insert with the same job ID gives false and no audit row', async () => {
    const w = world();
    const store = w.store();
    const jobId = randomUUID();
    const row = {
      jobId,
      purpose: 'registration',
      channel: 'sms' as const,
      templateCode: 'otp_registration_sms',
      dltTemplateId: '1007000000000000011',
      recipientMasked: '98******01',
      status: 'sent' as const,
      provider: 'fake',
      providerMessageId: 'fake-sms-1',
      attempts: 1,
      errorCode: null,
      queuedAt: new Date(T0),
      finishedAt: new Date(T0 + SECONDS),
    };
    expect(await store.exists(jobId)).toBe(false);
    expect(await store.insert(row)).toBe(true);
    expect(await store.exists(jobId)).toBe(true);
    const before = await w.auditCounts();

    expect(await store.insert({ ...row, status: 'failed', providerMessageId: null })).toBe(false);
    expect(await w.auditCounts()).toStrictEqual(before);
    expect(await rowsOf(jobId)).toMatchObject([{ status: 'sent' }]);
    // Another error of the database is not a duplicate.
    await expect(
      store.insert({ ...row, jobId: randomUUID(), status: 'lost' as 'sent' }),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('TC-R1-05-62 (a) a failed send is audited', async () => {
    const w = world();
    // The steps of TC-R1-05-49.
    w.fs.failNext(1, () => new PermanentSendError('refused'));
    const before = await w.auditCounts();
    await request();
    const job = await onlyJob();
    await w.startW();
    await w.idle();

    await expectAudited(String(job.id));
    const after = await w.auditCounts();
    expect([after.event, after.change]).toEqual([before.event + 1, before.change + 1]);
    expect((await rowsOf(String(job.id)))[0]).toMatchObject({
      status: 'failed',
      error_code: 'permanent_send_error',
      attempts: 1,
    });
  });

  it('TC-R1-05-62 (b) an expired send is audited', async () => {
    const w = world();
    // The steps of TC-R1-05-50 (a).
    const before = await w.auditCounts();
    await request();
    const job = await onlyJob();
    await w.startW({ now: () => new Date(T0 + 300 * SECONDS) });
    await w.idle();

    await expectAudited(String(job.id));
    const after = await w.auditCounts();
    expect([after.event, after.change]).toEqual([before.event + 1, before.change + 1]);
    expect((await rowsOf(String(job.id)))[0]).toMatchObject({
      status: 'expired',
      error_code: 'otp_expired',
      attempts: 0,
    });
  });
});
