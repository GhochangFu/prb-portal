// The email of the worker through the SMTP adapter (design 18): the worker uses the email adapter
// of the settings (EMAIL_ADAPTER=smtp, SMTP_URL = Mailpit), sends Bengali text, and sends a message
// again at a retry when the mail server comes back. No log line holds a code, a password or a
// message text.
import { TEMPLATES } from '@prb/notify';
import type { TemplateRegistry } from '@prb/notify';
import { startMailpit, testPassword } from '@prb/testing';
import type { StartedMailpit } from '@prb/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IPA, clearMailpit, mailpitMessages, useNotifyWorld } from './notify-world.js';
import type { NotifyWorld } from './notify-world.js';

const BN_SUBJECT = 'পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ: আপনার OTP';
const BN_TEXT = 'আপনার OTP হল 482913।';
const FROM = 'no-reply@prb.example.test';
const TO = 'known@example.test';

// The registry of the repository plus the email template test_bn_email.
const REGISTRY: TemplateRegistry = {
  ...TEMPLATES,
  email: [
    ...TEMPLATES.email,
    {
      code: 'test_bn_email',
      channel: 'email',
      subject: BN_SUBJECT,
      text: 'আপনার OTP হল {{code}}।',
      variables: ['code'],
    },
  ],
};

let mailpit: StartedMailpit;

beforeAll(async () => {
  mailpit = await startMailpit();
});

afterAll(async () => {
  await mailpit.stop();
});

beforeEach(async () => {
  await clearMailpit(mailpit.apiUrl);
});

const world = useNotifyWorld();

function requestEmail(w: NotifyWorld): Promise<unknown> {
  return w.service.requestOtp({
    purpose: 'registration',
    channel: 'email',
    recipient: TO,
    ip: IPA,
  });
}

// The code of the 1 OTP job of the queue.
async function otpCode(w: NotifyWorld): Promise<string> {
  const otp = [...(await w.payloads()).values()].filter((p) => p.templateCode.startsWith('otp_'));
  expect(otp).toHaveLength(1);
  const code = otp[0]?.variables.code;
  if (code === undefined) throw new Error('no code');
  return code;
}

describe('the queue notification with the SMTP adapter', () => {
  it('TC-R1-05-53 email goes through the SMTP adapter to Mailpit', async () => {
    const w = world();
    w.configure({ EMAIL_ADAPTER: 'smtp', SMTP_URL: mailpit.smtpUrl }, REGISTRY);
    expect(await requestEmail(w)).toMatchObject({ status: 'accepted' });
    await w.notifier.enqueue({
      templateCode: 'test_bn_email',
      channel: 'email',
      recipient: TO,
      variables: { code: '482913' },
      purpose: 'test',
    });
    const code = await otpCode(w);
    await w.startW({ memoryEmail: false, templates: REGISTRY });
    await w.idle();

    expect(w.fe.calls).toBe(0);
    const messages = await mailpitMessages(mailpit.apiUrl);
    expect(messages).toHaveLength(2);
    for (const message of messages) {
      expect(message.To.map((to) => to.Address)).toEqual([TO]);
      expect(message.From.Address).toBe(FROM);
    }
    const otp = messages.find((m) => m.Subject === 'WBPRB: your OTP for registration');
    expect(otp?.Text).toContain(code);
    const bengali = messages.find((m) => m.Subject === BN_SUBJECT);
    expect(bengali?.Text.trim()).toBe(BN_TEXT);

    const rows = await w.logRows();
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toMatchObject({ status: 'sent', provider: 'smtp' });
  });

  it('TC-R1-45-01 (worker) the worker sends otp_staff_password_reset_email', async () => {
    const w = world();
    w.configure({ EMAIL_ADAPTER: 'smtp', SMTP_URL: mailpit.smtpUrl });
    await w.notifier.enqueue({
      templateCode: 'otp_staff_password_reset_email',
      channel: 'email',
      recipient: 'pa1@prb.example.test',
      variables: { code: '123456' },
      purpose: 'staff_password_reset',
    });
    await w.startW({ memoryEmail: false });
    await w.idle();

    const messages = await mailpitMessages(mailpit.apiUrl);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.To.map((to) => to.Address)).toEqual(['pa1@prb.example.test']);
    expect(messages[0]?.Subject).toBe('WBPRB Console: your code for password reset');
    expect(messages[0]?.Text).toContain('123456');
    const rows = await w.logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'sent', provider: 'smtp' });
    expect(w.log.text).not.toContain('123456');
    expect(w.log.text).not.toContain('pa1@prb.example.test');
  });

  it('TC-R1-05-54 a mail server that comes back gets the message at a retry', async () => {
    const w = world();
    const password = testPassword('smtp');
    const host = new URL(mailpit.smtpUrl).host;
    w.configure({
      EMAIL_ADAPTER: 'smtp',
      SMTP_URL: `smtp://user:${password}@${host}`,
      NOTIFY_BACKOFF_MS: '100',
      NOTIFY_ATTEMPTS: '10',
    });
    await mailpit.stopServer();
    try {
      await w.startW({ memoryEmail: false });
      expect(await requestEmail(w)).toMatchObject({ status: 'accepted' });
      await w.until(() => w.events('notification_retry').length >= 1);
    } finally {
      await mailpit.startServer();
    }
    const code = await otpCode(w);
    await w.idle();

    expect(w.events('notification_retry')[0]).toMatchObject({
      errorCode: 'transient_send_error',
    });
    const messages = await mailpitMessages(mailpit.apiUrl);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.Text).toContain(code);
    const rows = await w.logRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'sent', provider: 'smtp' });
    expect(Number(rows[0]?.attempts)).toBeGreaterThanOrEqual(2);

    const text = w.log.text;
    expect(text).not.toContain(code);
    expect(text).not.toContain(password);
    expect(text).not.toContain('is your OTP for WBPRB registration');
    expect(text).not.toContain(TO);
  });
});
