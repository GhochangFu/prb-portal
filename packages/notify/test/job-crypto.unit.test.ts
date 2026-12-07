import { createCipheriv, randomBytes, randomUUID } from 'node:crypto';
import { notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { NotifyError, decryptJobPayload, encryptJobPayload, loadOtpConfig } from '../src/index.js';
import type { JobPayload } from '../src/index.js';

// A new job key of the test settings. Each call gives a new key.
function jobKey(): Buffer {
  return loadOtpConfig({ NODE_ENV: 'test', ...notifyTestEnv() }).notifyJobKey;
}

const J1 = jobKey();
const J2 = jobKey();

const PAYLOAD: JobPayload = {
  templateCode: 'otp_registration_sms',
  channel: 'sms',
  recipient: '9876500001',
  variables: { code: '482913' },
  purpose: 'registration',
  expiresAt: '2026-12-07T10:05:00.000Z',
  queuedAt: '2026-12-07T10:00:00.000Z',
};

// The parts of the payload that no error message may contain.
const SECRET_PARTS = ['482913', '000000', '9876500001', 'otp_registration_sms', 'registration'];

// The error of a call that must throw.
function thrown(call: () => unknown): unknown {
  try {
    call();
  } catch (e) {
    return e;
  }
  throw new Error('the call did not throw');
}

// Expect NotifyError invalid_job_payload with no part of the payload in its texts.
function expectRefused(call: () => unknown): void {
  const error = thrown(call);
  expect(error).toBeInstanceOf(NotifyError);
  const notifyError = error as NotifyError;
  expect(notifyError.code).toBe('invalid_job_payload');
  expect(notifyError.cause).toBeUndefined();
  const texts = [notifyError.message, String(notifyError), JSON.stringify(notifyError)];
  for (const text of texts) {
    for (const part of SECRET_PARTS) expect(text).not.toContain(part);
  }
}

// A right AES-256-GCM encryption of any value, with the additional data of the job ID.
function encryptValue(key: Buffer, jobId: string, value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`notify-job:v1:${jobId}`));
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

describe('job encryption', () => {
  it('TC-R1-05-45 (unit) the job data is { v, enc } and holds no clear value', () => {
    const jobId = randomUUID();
    const data = encryptJobPayload(J1, jobId, PAYLOAD);
    expect(Object.keys(data)).toEqual(['v', 'enc']);
    expect(data.v).toBe(1);
    const text = JSON.stringify(data);
    expect(text).not.toContain('482913');
    expect(text).not.toContain('9876500001');
    expect(text).not.toContain('otp_registration_sms');
    expect(decryptJobPayload(J1, jobId, data)).toEqual(PAYLOAD);
    // The data is JSON in Redis: a copy through JSON is also readable.
    expect(decryptJobPayload(J1, jobId, JSON.parse(text))).toEqual(PAYLOAD);
    const second = encryptJobPayload(J1, jobId, PAYLOAD);
    expect(second.enc).not.toBe(data.enc);
    expect(decryptJobPayload(J1, jobId, second)).toEqual(PAYLOAD);
  });

  it('TC-R1-05-46 (unit) a job that the API did not make is refused', () => {
    const jobId = randomUUID();
    const data = encryptJobPayload(J1, jobId, PAYLOAD);

    // (a) 1 byte of enc changed: each part (IV, tag, cipher text) is protected.
    const bytes = Buffer.from(data.enc, 'base64url');
    for (const index of [0, 12, 28, bytes.length - 1]) {
      const changed = Buffer.from(bytes);
      changed[index] = (changed[index] ?? 0) ^ 0x01;
      expectRefused(() =>
        decryptJobPayload(J1, jobId, { v: 1, enc: changed.toString('base64url') }),
      );
    }
    // (b) the payload encrypted with another key.
    expectRefused(() => decryptJobPayload(J1, jobId, encryptJobPayload(J2, jobId, PAYLOAD)));
    // (c) clear data.
    expectRefused(() =>
      decryptJobPayload(J1, jobId, {
        templateCode: 'otp_registration_sms',
        channel: 'sms',
        recipient: '9876500001',
        variables: { code: '000000' },
      }),
    );
    // Data that is not exactly { v: 1, enc }.
    expectRefused(() => decryptJobPayload(J1, jobId, { v: 2, enc: data.enc }));
    expectRefused(() => decryptJobPayload(J1, jobId, { v: 1, enc: data.enc, extra: 1 }));
    expectRefused(() => decryptJobPayload(J1, jobId, { v: 1 }));
    expectRefused(() => decryptJobPayload(J1, jobId, null));
    expectRefused(() => decryptJobPayload(J1, jobId, 'text'));
    // A bad text.
    expectRefused(() => decryptJobPayload(J1, jobId, { v: 1, enc: '' }));
    expectRefused(() => decryptJobPayload(J1, jobId, { v: 1, enc: 'AAAA' }));
    expectRefused(() => decryptJobPayload(J1, jobId, { v: 1, enc: `${data.enc}!` }));
    // The right data with another job ID (a copy of the job under a new ID).
    expectRefused(() => decryptJobPayload(J1, randomUUID(), data));
    // A right encryption of a payload that is not valid.
    const noQueuedAt: Partial<JobPayload> = { ...PAYLOAD };
    delete noQueuedAt.queuedAt;
    expectRefused(() =>
      decryptJobPayload(J1, jobId, { v: 1, enc: encryptValue(J1, jobId, noQueuedAt) }),
    );
    expectRefused(() =>
      decryptJobPayload(J1, jobId, {
        v: 1,
        enc: encryptValue(J1, jobId, { ...PAYLOAD, extra: 1 }),
      }),
    );
    expectRefused(() =>
      decryptJobPayload(J1, jobId, {
        v: 1,
        enc: encryptValue(J1, jobId, { ...PAYLOAD, variables: { code: 482913 } }),
      }),
    );
    expectRefused(() =>
      decryptJobPayload(J1, jobId, {
        v: 1,
        enc: encryptValue(J1, jobId, { ...PAYLOAD, channel: 'fax' }),
      }),
    );
    expectRefused(() =>
      decryptJobPayload(J1, jobId, {
        v: 1,
        enc: encryptValue(J1, jobId, { ...PAYLOAD, expiresAt: 'tomorrow' }),
      }),
    );
    // A right encryption of a text that is not JSON.
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', J1, iv);
    cipher.setAAD(Buffer.from(`notify-job:v1:${jobId}`));
    const body = Buffer.concat([cipher.update('not json', 'utf8'), cipher.final()]);
    const notJson = Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
    expectRefused(() => decryptJobPayload(J1, jobId, { v: 1, enc: notJson }));
    // The right data is still readable.
    expect(decryptJobPayload(J1, jobId, data)).toEqual(PAYLOAD);
  });
});
