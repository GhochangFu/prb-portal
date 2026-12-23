// The reference of an e-mail message (R1-110, design 18): the processor gives the job ID to the
// e-mail adapter. An SMS message has no reference.
import { randomUUID } from 'node:crypto';
import { notifyTestEnv } from '@prb/testing';
import { expect, it } from 'vitest';
import {
  NOTIFICATION_JOB,
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  createNotificationProcessor,
  encryptJobPayload,
  loadNotifyConfig,
} from '../src/index.js';
import type { JobPayload, NotificationJob } from '../src/index.js';

const config = loadNotifyConfig({ NODE_ENV: 'test', ...notifyTestEnv() });

function otpJob(
  message: Pick<JobPayload, 'templateCode' | 'channel' | 'recipient'>,
  expiresAt: string | null = null,
): NotificationJob & { id: string } {
  const id = randomUUID();
  const payload: JobPayload = {
    ...message,
    variables: { code: '482913' },
    purpose: 'registration',
    expiresAt,
    queuedAt: '2026-12-07T10:00:00.000Z',
  };
  return {
    id,
    name: NOTIFICATION_JOB,
    data: encryptJobPayload(config.notifyJobKey, id, payload),
    attemptsMade: 0,
    opts: { attempts: 1 },
  };
}

it('TC-R1-110-25 the e-mail message has the job ID as reference, the SMS message has none', async () => {
  const fs = createFakeSmsAdapter();
  const fe = createMemoryEmailAdapter();
  const process = createNotificationProcessor({
    store: { exists: () => Promise.resolve(false), insert: () => Promise.resolve(true) },
    config,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    sms: fs,
    email: fe,
    now: () => new Date('2026-12-07T10:00:00.000Z'),
  });
  const email = otpJob({
    templateCode: 'otp_registration_email',
    channel: 'email',
    recipient: 'known@example.test',
  });
  const sms = otpJob(
    { templateCode: 'otp_registration_sms', channel: 'sms', recipient: '9876500001' },
    '2026-12-07T10:10:00.000Z',
  );

  expect(await process(email)).toEqual({ status: 'sent' });
  expect(await process(sms)).toEqual({ status: 'sent' });
  expect(fe.sent).toHaveLength(1);
  expect(fe.sent[0]?.reference).toBe(email.id);
  expect(fs.sent).toHaveLength(1);
  expect(Object.keys(fs.sent[0] ?? {})).not.toContain('reference');
});
