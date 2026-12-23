// The request route of the OTP service: the start checks of the templates, the strict body, and
// the job that the OTP service adds to the queue (R1-05, owner decisions O1 and O2).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NotifyError, TEMPLATES } from '@prb/notify';
import type { SmsTemplate, TemplateRegistry } from '@prb/notify';
import { describe, expect, it } from 'vitest';
import { UUID_V4 } from './helpers.js';
import { ACC, REQUEST, expectAccepted, expectError, useOtpApiWorld } from './otp-world.js';

const world = useOtpApiWorld({ postgres: true });

// Registry (b) of TC-R1-05-06: otp_registration_sms without dltTemplateId.
function registryWithoutDltId(): TemplateRegistry {
  return {
    sms: TEMPLATES.sms.map((template) =>
      template.code === 'otp_registration_sms'
        ? (Object.fromEntries(
            Object.entries(template).filter(([key]) => key !== 'dltTemplateId'),
          ) as unknown as SmsTemplate)
        : template,
    ),
    email: TEMPLATES.email,
  };
}

const SMS = { purpose: 'registration', channel: 'sms' };
const EMAIL = { purpose: 'registration', channel: 'email' };
const VALID = { ...SMS, recipient: '9876500001' };
// 64 + 1 + 63 + 1 + 63 + 1 + d + 5 characters.
const address = (d: number) =>
  `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(d)}.test`;

const BAD_BODIES: [string, unknown][] = [
  ['purpose missing', { channel: 'sms', recipient: '9876500001' }],
  ['purpose empty', { ...VALID, purpose: '' }],
  ['purpose login', { ...VALID, purpose: 'login' }],
  ['purpose contact_change', { ...VALID, purpose: 'contact_change' }],
  ['purpose contact_request', { ...VALID, purpose: 'contact_request' }],
  ['channel whatsapp', { ...VALID, channel: 'whatsapp' }],
  ['recipient missing', SMS],
  ['recipient empty', { ...SMS, recipient: '' }],
  ['9 digits', { ...SMS, recipient: '987650000' }],
  ['11 digits', { ...SMS, recipient: '98765000011' }],
  ['first digit 5', { ...SMS, recipient: '5876500001' }],
  ['a JSON number', { ...SMS, recipient: 9876500001 }],
  ['Bengali digits', { ...SMS, recipient: '৯৮৭৬৫০০০০১' }],
  ['full-width digits', { ...SMS, recipient: '９８７６５００００１' }],
  ['a mobile input of 21 characters', { ...SMS, recipient: `+91 98765 00001${' '.repeat(6)}` }],
  ['email known@', { ...EMAIL, recipient: 'known@' }],
  ['email with a header', { ...EMAIL, recipient: 'known@example.test\r\nBcc: x@example.test' }],
  ['email with a Cyrillic o', { ...EMAIL, recipient: 'knоwn@example.test' }],
  ['email of 255 characters', { ...EMAIL, recipient: address(57) }],
  ['email local part of 65 characters', { ...EMAIL, recipient: `${'a'.repeat(65)}@example.test` }],
  ['email channel with a mobile number', { ...EMAIL, recipient: '9876500001' }],
  ['sms channel with an email address', { ...SMS, recipient: 'known@example.test' }],
  ['the extra key code', { ...VALID, code: '000000' }],
  ['the extra key ip', { ...VALID, ip: '198.51.100.1' }],
  // R1-06: the key botCheck must be an object. The adapter checks its form (428, not 400).
  ['botCheck a string', { ...VALID, botCheck: 'x.y' }],
  ['botCheck a number', { ...VALID, botCheck: 1 }],
  ['botCheck a list', { ...VALID, botCheck: [{ challenge: 'x.y', nonce: '1' }] }],
  // S2 of the R1-06 pre-flight: a bad recipient with a botCheck gives 400 before the bot check.
  ['botCheck with a bad recipient', { ...SMS, recipient: '987650000', botCheck: {} }],
];

describe('POST /candidate/v1/otp/request', () => {
  it('TC-R1-05-06 (OTP service) the OTP service does not start with a template without a DLT ID', async () => {
    const w = world();
    const rejected = await w.candidate({ templates: registryWithoutDltId() }).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(rejected).toBeInstanceOf(NotifyError);
    expect((rejected as NotifyError).code).toBe('template_without_dlt_id');
    expect((rejected as NotifyError).template).toBe('otp_registration_sms');
  });

  it.each(BAD_BODIES)('TC-R1-05-14 a bad body changes nothing: %s', async (_label, body) => {
    const w = world();
    const app = await w.candidate();
    const before = await w.dump();
    const res = await app.post(REQUEST, body);
    expectError(res, 400, 'bad_request');
    expect(await w.dump()).toBe(before);
    expect(await w.jobs()).toHaveLength(0);
    // A bad body does not count against the bot check (R1-06 planner decision P10).
    expect(await w.keys('bot:*')).toEqual([]);
  });

  it('TC-R1-05-14 the body can have the key botCheck, an object', async () => {
    const w = world();
    const app = await w.candidate();
    // Below the free limits, the gate does not check the solution.
    expectAccepted(
      await app.post(REQUEST, { ...VALID, botCheck: { challenge: 'x.y', nonce: '1' } }),
    );
    expectAccepted(
      await app.post(REQUEST, { ...EMAIL, recipient: 'known@example.test', botCheck: {} }),
    );
    expect(await w.jobs()).toHaveLength(2);
  });

  it('TC-R1-05-14 a body of 2 MB gives 413 and changes nothing', async () => {
    const w = world();
    const app = await w.candidate();
    const before = await w.dump();
    const res = await app.post(REQUEST, { ...VALID, recipient: '9'.repeat(2 * 1024 * 1024) });
    expectError(res, 413, 'payload_too_large');
    expect(await w.dump()).toBe(before);
  });

  it('TC-R1-05-14 the limits of the input: 254 characters of email, 20 characters of mobile', async () => {
    const w = world();
    const app = await w.candidate();
    expect(address(56)).toHaveLength(254);
    expectAccepted(await app.post(REQUEST, { ...EMAIL, recipient: address(56) }));
    const twenty = `+91 98765 00001${' '.repeat(5)}`;
    expect(twenty).toHaveLength(20);
    expectAccepted(await app.post(REQUEST, { ...SMS, recipient: twenty }));
  });

  it('TC-R1-05-45 the OTP service only adds an encrypted job', async () => {
    const w = world();
    const app = await w.candidate();
    const before = await w.auditCounts();
    const res = await app.post(REQUEST, VALID);
    expect(res.status).toBe(202);
    expect(res.text).toBe(ACC);
    expect(w.fs.calls).toBe(0);
    expect(w.fe.calls).toBe(0);

    const jobs = await w.jobs();
    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    if (job === undefined) throw new Error('no job');
    expect(job.queueName).toBe('notification');
    expect(job.name).toBe('send');
    expect(String(job.id)).toMatch(UUID_V4);
    // A job with a priority waits in the list `prioritized` of BullMQ.
    expect(await job.getState()).toBe('prioritized');
    const data = job.data as Record<string, unknown>;
    expect(Object.keys(data)).toEqual(['v', 'enc']);
    expect(data.v).toBe(1);
    expect(job.opts).toMatchObject({
      attempts: 4,
      backoff: { type: 'exponential', delay: 2000 },
      priority: 1,
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
    });
    expect(await w.auditCounts()).toEqual(before);

    const payload = w.payloadOf(job);
    expect(payload).toStrictEqual({
      templateCode: 'otp_registration_sms',
      channel: 'sms',
      recipient: '9876500001',
      variables: { code: expect.stringMatching(/^[0-9]{6}$/) as unknown },
      purpose: 'registration',
      expiresAt: '2026-12-07T10:10:00.000Z',
      queuedAt: '2026-12-07T10:00:00.000Z',
    });

    // The OTP service has no adapter and no worker (owner decision O2).
    const src = fileURLToPath(new URL('../src/', import.meta.url));
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.ts'),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(`${src}${file}`, 'utf8');
      for (const name of [
        'createFakeSmsAdapter',
        'createMemoryEmailAdapter',
        'createSmtpEmailAdapter',
        'createAdapters',
        'startNotificationWorker',
      ]) {
        expect(text.includes(name), `${file} contains ${name}`).toBe(false);
      }
    }
  });
});
