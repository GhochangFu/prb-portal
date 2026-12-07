// Owner decision O15: with the TLS rule of production, the worker does not send an email to a
// server without TLS (Mailpit). The job fails at once with the code smtp_tls_required, and its
// notification_log row has this code (lead change L11).
import { randomInt } from 'node:crypto';
import { startMailpit } from '@prb/testing';
import type { StartedMailpit } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAdapters } from '../src/index.js';
import { mailpitMessages } from './support/mailpit-api.js';
import { IPA, useWorkerWorld } from './support/worker-world.js';

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return { ...real, randomInt: vi.fn(real.randomInt) };
});

const world = useWorkerWorld();
let mailpit: StartedMailpit;

beforeAll(async () => {
  mailpit = await startMailpit();
});

afterAll(async () => {
  await mailpit.stop();
});

describe('TLS for the email connection', () => {
  it('TC-R1-05-72 a server without TLS gets no message, and the job fails once with smtp_tls_required', async () => {
    const w = world();
    w.configure({ EMAIL_ADAPTER: 'smtp', SMTP_URL: mailpit.smtpUrl });
    // The TLS rule of production.
    const adapters = createAdapters({ ...w.config, smtpRequireTls: true });
    try {
      vi.mocked(randomInt).mockReturnValueOnce(482913 as never);
      const result = await w.service.requestOtp({
        purpose: 'registration',
        channel: 'email',
        recipient: 'known@example.test',
        ip: IPA,
      });
      expect(result.status).toBe('accepted');
      const [job] = await w.queue.getJobs();
      if (job?.id === undefined) throw new Error('no job');
      await w.startW({ email: adapters.email });
      await w.idle();

      expect(await mailpitMessages(mailpit.apiUrl)).toHaveLength(0);
      const failed = await w.queue.getJob(job.id);
      expect(await failed?.getState()).toBe('failed');
      expect(failed?.attemptsMade).toBe(1);
      expect(failed?.failedReason).toBe('smtp_tls_required');
      const rows = (await w.logRows()).filter((row) => row.job_id === job.id);
      expect(rows).toMatchObject([
        { status: 'failed', error_code: 'smtp_tls_required', provider: 'smtp', attempts: 1 },
      ]);
      const url = new URL(mailpit.smtpUrl);
      const text = w.log.text();
      for (const value of [mailpit.smtpUrl, url.host, '482913', 'known@example.test']) {
        expect(text.includes(value), value).toBe(false);
      }
      expect(w.log.events('notification_failed')).toMatchObject([
        { fields: { errorCode: 'smtp_tls_required' } },
      ]);
    } finally {
      adapters.close();
    }
  });
});
