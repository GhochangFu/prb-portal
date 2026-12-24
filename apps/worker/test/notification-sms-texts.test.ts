// The approved SMS texts (R1-110, design 18) through the worker and the relay adapter, against a
// stub server on 127.0.0.1. No test calls the real relay. The worker uses the present registry: a
// text that waits for approval does not go to the relay, and a job of the queue from before the
// deploy gets the approved text. The texts of this file are own copies.
import { TEMPLATES, createSmsRelayAdapter } from '@prb/notify';
import type { SmsAdapter, TemplateRegistry } from '@prb/notify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IPA, T0, useNotifyWorld } from './notify-world.js';
import type { NotifyWorld } from './notify-world.js';
import { dataOf, relayGood, startStub } from './sms-relay-stub.js';
import type { Stub } from './sms-relay-stub.js';

const NUMBER = '9876500001';
const EMAIL = 'a1@example.test';
const OTP_ID = '1207166005457296983';
const SUB_ID = '1207166005441553170';
const ALERT_ID = '1007000000000000015';
const RELAY = { SMS_ADAPTER: 'relay', SMS_RELAY_URL: 'https://sms-relay.example.test' };
// The codes of WBPRB_ACC_ALERT, in the order of the registry.
const ALERT_CODES = [
  'account_security_notice_sms',
  'contact_request_warning_sms_en',
  'contact_request_done_sms_en',
];
// The registry with an ID for each text.
const ALL_REGISTERED: TemplateRegistry = {
  ...TEMPLATES,
  sms: TEMPLATES.sms.map((template) =>
    template.registered
      ? template
      : { ...template, registered: true, dltTemplateId: '1207000000000000015' },
  ),
};
const otpText = (code: string, end: string) =>
  `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is ${code} valid upto ${end}. Please do not share it with anyone. WBPRBR`;
const subText = (no: string) =>
  `Your Application form Sl.No - ${no} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB`;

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

function relayWorld(): NotifyWorld {
  const w = world();
  w.configure({ ...RELAY, NOTIFY_ATTEMPTS: '4' });
  return w;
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

// Waits for the rows of the jobs, then for the end of the jobs.
async function jobEnd(w: NotifyWorld, rows: number): Promise<void> {
  await w.until(async () => (await w.logRows()).length === rows);
  await w.idle();
}

describe('the approved SMS texts in the worker', () => {
  it('TC-R1-110-88 a notice that is not registered fails with 1 row, the e-mail and the OTP go out', async () => {
    const w = relayWorld();
    const before = await w.auditCounts();
    await w.notifier.enqueue({
      templateCode: 'account_security_notice_sms',
      channel: 'sms',
      recipient: NUMBER,
      variables: {},
      purpose: 'account_security_notice',
    });
    await w.notifier.enqueue({
      templateCode: 'account_security_notice_email',
      channel: 'email',
      recipient: EMAIL,
      variables: {},
      purpose: 'account_security_notice',
    });
    await requestSms(w);
    const code = [...(await w.payloads()).values()].find((p) => p.variables.code !== undefined)
      ?.variables.code;
    if (code === undefined) throw new Error('no OTP job');
    await w.startW({ smsAdapter: adapter() });
    await jobEnd(w, 3);

    expect(stub.requests.map((request) => dataOf(request).senderId)).toEqual([
      `WBPRBR#${OTP_ID}#implicit`,
    ]);
    const rows = await w.logRows();
    const notices = rows.filter((row) => row.template_code === 'account_security_notice_sms');
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      status: 'failed',
      provider: 'relay',
      attempts: 1,
      error_code: 'sms_template_not_registered',
      dlt_template_id: ALERT_ID,
      provider_message_id: null,
    });
    expect(w.events('notification_retry')).toHaveLength(0);
    for (const template of ['account_security_notice_email', 'otp_registration_sms']) {
      const found = rows.filter((row) => row.template_code === template);
      expect(
        found.map((row) => row.status),
        template,
      ).toEqual(['sent']);
    }
    // Owner decision O5: a message gets no audit row.
    expect(await w.auditCounts()).toEqual(before);
    // R1-113 (owner decision D1): the rows have the texts and the recipients, the log has not.
    const host = stub.url.slice('http://'.length);
    expect(JSON.stringify(rows)).not.toContain(host);
    for (const secret of [
      NUMBER,
      EMAIL,
      code,
      'A change of your',
      'Your OTP for mobile verification',
      host,
    ]) {
      expect(w.log.text).not.toContain(secret);
    }
  });

  it('TC-R1-110-89 an OTP job of the form of today is sent with the end time of the job', async () => {
    const w = relayWorld();
    const enqueue = (expiresAt: number) =>
      w.notifier.enqueue({
        templateCode: 'otp_registration_sms',
        channel: 'sms',
        recipient: NUMBER,
        variables: { code: '482913' },
        purpose: 'registration',
        expiresAt: new Date(expiresAt),
      });
    await enqueue(T0 + 600_000);
    await w.startW({ smsAdapter: adapter() });
    await jobEnd(w, 1);
    expect(stub.requests).toHaveLength(1);
    const [request] = stub.requests;
    if (request === undefined) throw new Error('no request');
    expect(dataOf(request).senderId).toBe('WBPRBR#1207166005457296983#implicit');
    // T0 is 2026-12-07T10:00:00Z.
    expect(dataOf(request).message).toBe(otpText('482913', '07/12/2026 15:40:00'));
    expect((await w.logRows())[0]).toMatchObject({ status: 'sent', dlt_template_id: OTP_ID });

    await enqueue(T0 - 1000);
    await jobEnd(w, 2);
    expect(stub.requests).toHaveLength(1);
    expect((await w.logRows())[1]).toMatchObject({ status: 'expired' });
  });

  it('TC-R1-110-90 a _bn job of the queue gives the English text', async () => {
    const w = relayWorld();
    const applicationNo = 'WC24000001';
    const codes = ['application_complete', 'application_edited'];
    for (const code of codes) {
      await w.notifier.enqueue({
        templateCode: `${code}_sms_bn`,
        channel: 'sms',
        recipient: NUMBER,
        variables: { applicationNo },
        purpose: code,
      });
    }
    await w.notifier.enqueue({
      templateCode: 'application_complete_email_bn',
      channel: 'email',
      recipient: EMAIL,
      variables: { applicationNo, driveName: 'Test Drive' },
      purpose: 'application_complete',
    });
    await w.notifier.enqueue({
      templateCode: 'application_edited_email_bn',
      channel: 'email',
      recipient: EMAIL,
      variables: { applicationNo },
      purpose: 'application_edited',
    });
    await w.startW({ smsAdapter: adapter() });
    await jobEnd(w, 4);

    expect(stub.requests).toHaveLength(2);
    for (const request of stub.requests) {
      expect(dataOf(request).message).toBe(subText(applicationNo));
      expect(dataOf(request).senderId).toBe(`WBPRBR#${SUB_ID}#implicit`);
    }
    const mails = w.fe.sent
      .map(({ subject, text }) => ({ subject, text }))
      .sort((a, b) => a.subject.localeCompare(b.subject));
    expect(mails).toEqual([
      {
        subject: 'WBPRB: application WC24000001 is complete',
        text: 'Your application WC24000001 for Test Drive is complete. Log in to the WBPRB portal to download the application form.',
      },
      {
        subject: 'WBPRB: application WC24000001 was changed',
        text: 'Your application WC24000001 was changed. Log in to the WBPRB portal to download the new application form.',
      },
    ]);
    const rows = await w.logRows();
    expect(rows.map((row) => [row.template_code, row.status]).sort()).toEqual([
      ['application_complete_email_bn', 'sent'],
      ['application_complete_sms_bn', 'sent'],
      ['application_edited_email_bn', 'sent'],
      ['application_edited_sms_bn', 'sent'],
    ]);
  });

  it('TC-R1-110-95 (a) with the relay the worker warns 1 time about the templates that are not registered', async () => {
    const w = world();
    w.configure(RELAY);
    await w.startW({ smsAdapter: adapter() });
    const lines = w.events('sms_templates_not_registered');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 40,
      msg: 'sms_templates_not_registered',
      templateCodes: ALERT_CODES,
    });
    // The time of the line is a number of 13 digits.
    const text = JSON.stringify({ ...lines[0], time: undefined });
    expect(text).not.toContain('otp_');
    expect(text).not.toContain('@');
    expect(text).not.toMatch(/[0-9]{10}/);

    await requestSms(w);
    await jobEnd(w, 1);
    expect(stub.requests).toHaveLength(1);
    expect((await w.logRows()).map((row) => row.status)).toEqual(['sent']);
    expect(w.events('sms_templates_not_registered')).toHaveLength(1);
  });

  it('TC-R1-110-95 (b) with the fake adapter there is no warning', async () => {
    const w = world();
    w.configure({});
    await w.startW();
    await requestSms(w);
    await jobEnd(w, 1);
    expect(w.fs.sent).toHaveLength(1);
    expect(w.events('sms_templates_not_registered')).toEqual([]);
  });

  it('TC-R1-110-95 (c) with each template registered there is no warning', async () => {
    const w = world();
    w.configure(RELAY, ALL_REGISTERED);
    await w.startW({ smsAdapter: adapter(), templates: ALL_REGISTERED });
    await requestSms(w);
    await jobEnd(w, 1);
    expect(stub.requests).toHaveLength(1);
    expect(w.events('sms_templates_not_registered')).toEqual([]);
  });
});
