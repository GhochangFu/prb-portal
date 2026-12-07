// The data of a notification job (design 16, 18). The payload holds the code and the recipient in
// clear. Thus the job data in Redis holds only the AES-256-GCM encryption of the payload, with the
// job ID as additional data: a changed job or a copy of a job under a new ID is refused.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { NotifyError } from './errors.js';
import { CHANNELS } from './recipient.js';
import type { Channel } from './recipient.js';

export const NOTIFICATION_QUEUE = 'notification';
export const NOTIFICATION_JOB = 'send';

export interface JobPayload {
  templateCode: string;
  channel: Channel;
  recipient: string; // normal form
  variables: Record<string, string>;
  purpose: string; // ^[a-z][a-z_]{0,39}$
  expiresAt: string | null; // ISO time; null for a message that does not expire
  queuedAt: string; // ISO time of the service clock
}

export interface EncryptedJobData {
  v: 1;
  enc: string;
}

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
export const PURPOSE_PATTERN = /^[a-z][a-z_]{0,39}$/;

const dataSchema = z.strictObject({
  v: z.literal(1),
  enc: z.string().regex(BASE64URL),
});

const payloadSchema = z.strictObject({
  templateCode: z.string(),
  channel: z.enum(CHANNELS),
  recipient: z.string(),
  variables: z.record(z.string(), z.string()),
  purpose: z.string().regex(PURPOSE_PATTERN),
  expiresAt: z.iso.datetime().nullable(),
  queuedAt: z.iso.datetime(),
});

function additionalData(jobId: string): Buffer {
  return Buffer.from(`notify-job:v1:${jobId}`);
}

// Encrypt the payload of a job. enc = base64url of the IV, the tag and the cipher text.
export function encryptJobPayload(
  key: Buffer,
  jobId: string,
  payload: JobPayload,
): EncryptedJobData {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(additionalData(jobId));
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return { v: 1, enc: Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url') };
}

// The clear text of enc, or null for each fault.
function decrypt(key: Buffer, jobId: string, enc: string): string | null {
  const bytes = Buffer.from(enc, 'base64url');
  if (bytes.length <= IV_BYTES + TAG_BYTES) return null;
  try {
    const decipher = createDecipheriv(ALGORITHM, key, bytes.subarray(0, IV_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(additionalData(jobId));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    const body = bytes.subarray(IV_BYTES + TAG_BYTES);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// Decrypt and check the data of a job. Each fault throws a new NotifyError('invalid_job_payload')
// with no cause and no detail.
export function decryptJobPayload(key: Buffer, jobId: string, data: unknown): JobPayload {
  const parsedData = dataSchema.safeParse(data);
  if (!parsedData.success) throw new NotifyError('invalid_job_payload');
  const text = decrypt(key, jobId, parsedData.data.enc);
  if (text === null) throw new NotifyError('invalid_job_payload');
  const payload = payloadSchema.safeParse(parseJson(text));
  if (!payload.success) throw new NotifyError('invalid_job_payload');
  return payload.data;
}
