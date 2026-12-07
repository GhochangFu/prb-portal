// The queue `notification` of the worker (design 18): the start checks the templates, a transient
// adapter error gives a retry with backoff, and 2 workers on 1 queue send each job 1 time. The
// notification code is tested in packages/notify/test; these tests run it through startWorker.
import { NotifyError, TEMPLATES, TransientSendError, generateOtpCode } from '@prb/notify';
import type { SmsTemplate, TemplateRegistry } from '@prb/notify';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import { QUEUES } from '../src/queues.js';
import { startWorker } from '../src/worker.js';
import { IPA, T0, useNotifyWorld } from './notify-world.js';

const world = useNotifyWorld();

// The registry of the repository without the DLT template ID of otp_registration_sms
// (registry (b) of TC-R1-05-06).
function registryWithoutDltId(): TemplateRegistry {
  return {
    ...TEMPLATES,
    sms: TEMPLATES.sms.map((template) =>
      template.code === 'otp_registration_sms'
        ? (Object.fromEntries(
            Object.entries(template).filter(([name]) => name !== 'dltTemplateId'),
          ) as unknown as SmsTemplate)
        : template,
    ),
  };
}

describe('the queue notification', () => {
  it('TC-R1-05-06 (worker) the worker does not start with a template without a DLT ID', async () => {
    const w = world();
    expect(QUEUES.notification).toBe('notification');
    const start = startWorker(w.config, w.workerOptions({ templates: registryWithoutDltId() }));
    await expect(start).rejects.toBeInstanceOf(NotifyError);
    await expect(start).rejects.toMatchObject({
      code: 'template_without_dlt_id',
      template: 'otp_registration_sms',
    });

    // No worker runs: a system.ping job stays in the waiting list for 2 s.
    const connection = new Redis(w.config.redisUrl, { maxRetriesPerRequest: null });
    const queue = new Queue(QUEUES.system, { connection, prefix: w.prefix });
    try {
      const job = await queue.add('system.ping', {});
      await new Promise((resolve) => setTimeout(resolve, 2000));
      expect(await job.getState()).toBe('waiting');
    } finally {
      await queue.close();
      await connection.quit();
    }
  });

  it('TC-R1-05-47 a transient error gives a retry with backoff', async () => {
    const w = world();
    w.configure({ NOTIFY_BACKOFF_MS: '100' });
    w.fs.failNext(2, () => new TransientSendError('x'));
    await w.startW();
    const result = await w.service.requestOtp({
      purpose: 'registration',
      channel: 'sms',
      recipient: '9876500001',
      ip: IPA,
    });
    expect(result.status).toBe('accepted');
    await w.idle();

    expect(w.fs.calls).toBe(3);
    const [first = 0, second = 0, third = 0] = w.fs.callTimes;
    expect(second - first).toBeGreaterThanOrEqual(100);
    expect(third - second).toBeGreaterThanOrEqual(200);
    expect(w.fs.sent).toHaveLength(1);
    const rows = await w.logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'sent',
      attempts: 3,
      provider_message_id: 'fake-sms-1',
    });
    expect(w.events('notification_retry')).toHaveLength(2);
    expect(w.events('notification_sent')).toHaveLength(1);
  });

  it('TC-R1-05-52 2 workers send each job 1 time', async () => {
    const w = world();
    await w.startW();
    await w.startW();
    const numbers = Array.from({ length: 50 }, (_, i) => String(9876540000 + i));
    await Promise.all(
      numbers.map((recipient) =>
        w.notifier.enqueue({
          templateCode: 'otp_registration_sms',
          channel: 'sms',
          recipient,
          variables: { code: generateOtpCode() },
          purpose: 'registration',
          expiresAt: new Date(T0 + 300_000),
        }),
      ),
    );
    await w.idle();

    expect(w.fs.sent).toHaveLength(50);
    expect(new Set(w.fs.sent.map((message) => message.to))).toEqual(
      new Set(numbers.map((number) => `+91${number}`)),
    );
    const rows = await w.logRows();
    expect(rows).toHaveLength(50);
    expect(new Set(rows.map((row) => row.job_id)).size).toBe(50);
    expect(rows.every((row) => row.status === 'sent')).toBe(true);
    expect((await w.queue.getJobCounts('failed')).failed).toBe(0);
  });
  it('TC-R1-05-47 (no notification worker) a worker without adapter settings starts no notification worker, and the other workers run', async () => {
    const w = world();
    // No adapter setting (the empty text is "not set"): lead change L6.
    const config = loadWorkerConfig({ ...w.env, SMS_ADAPTER: '', EMAIL_ADAPTER: '' });
    expect(config.notify).toBeNull();
    const worker = await startWorker(config, w.workerOptions());
    const connection = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
    const system = new Queue(QUEUES.system, { connection, prefix: w.prefix });
    const events = new QueueEvents(QUEUES.system, {
      connection: { url: config.redisUrl },
      prefix: w.prefix,
    });
    try {
      // 1 warn line at the start (pino level 40).
      const disabled = w.events('notification_worker_disabled');
      expect(disabled).toHaveLength(1);
      expect(disabled[0]).toMatchObject({ level: 40, event: 'notification_worker_disabled' });

      // A job of the queue `notification` (added by the service of the API) stays waiting. An OTP
      // job has a priority, so BullMQ keeps it in the waiting list `prioritized`.
      const result = await w.service.requestOtp({
        purpose: 'registration',
        channel: 'sms',
        recipient: '9876500001',
        ip: IPA,
      });
      expect(result.status).toBe('accepted');
      const [job] = await w.queue.getJobs(['prioritized']);
      expect(job).toBeDefined();

      // A job of the queue `system` runs.
      await events.waitUntilReady();
      const ping = await system.add('system.ping', {});
      expect(await ping.waitUntilFinished(events, 10_000)).toEqual({ pong: true });

      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(await job?.getState()).toBe('prioritized');
      expect(
        await w.queue.getJobCounts('wait', 'prioritized', 'active', 'completed', 'failed'),
      ).toEqual({
        wait: 0,
        prioritized: 1,
        active: 0,
        completed: 0,
        failed: 0,
      });
      expect(w.fs.calls).toBe(0);
      expect(await w.logRows()).toHaveLength(0);
      expect(w.events('notification_worker_disabled')).toHaveLength(1);
    } finally {
      await worker.close();
      await events.close();
      await system.close();
      await connection.quit();
    }
  });
});
