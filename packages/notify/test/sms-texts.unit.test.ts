// The approved SMS texts of the Board (R1-110, design 18): the text, the DLT template ID, the
// header and the state of each SMS code, the end time of an OTP, the limits of a value and the
// checks of the registry. The texts of this file are own copies: no expected text comes from the
// product code.
import { randomUUID } from 'node:crypto';
import { notifyTestEnv } from '@prb/testing';
import { UnrecoverableError } from 'bullmq';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EMAIL_TEMPLATES,
  NOTIFICATION_JOB,
  NotifyError,
  SMS_TEMPLATES,
  TEMPLATES,
  checkTemplateUse,
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  createNotificationProcessor,
  createTemplateRenderer,
  encryptJobPayload,
  loadNotifyConfig,
  templatesFor,
  validateTemplates,
} from '../src/index.js';
import type {
  JobPayload,
  NotificationJob,
  NotificationLogRow,
  SmsPlace,
  SmsTemplate,
  TemplateRegistry,
} from '../src/index.js';

const ENTITY_ID = '1001000000000000001';
const OTP_ID = '1207166005457296983';
const ACC_ID = '1207166005430640863';
const SUB_ID = '1207166005441553170';
const PWD_ID = '1207166005406234130';
const ALERT_ID = '1007000000000000015';
const TEXTS: Record<string, string> = {
  WBPRB_OTP_VALIDATE:
    'Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is {#var#} valid upto {#var#}. Please do not share it with anyone. WBPRBR',
  WBPRB_ACC_:
    'Your account creation is successful. UID: {#var#}, PWD: {#var#} for West Bengal Police Recruitment Board. Thank you.',
  WBPRB_APPLSUB:
    'Your Application form Sl.No - {#var#} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB',
  WBPRB_newpwd:
    'Your new password for the UID : {#var#} is {#var#} for West Bengal Police Recruitment Board. Thank you.',
  WBPRB_ACC_ALERT:
    'A change of your {#var#} for West Bengal Police Recruitment Board was {#var#}. If it was not you, contact the WBPRB helpdesk at once. WBPRB',
};
const otpText = (code: string, end: string) =>
  `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is ${code} valid upto ${end}. Please do not share it with anyone. WBPRBR`;
const accText = (no: string) =>
  `Your account creation is successful. UID: ${no}, PWD: as chosen by you for West Bengal Police Recruitment Board. Thank you.`;
const subText = (no: string) =>
  `Your Application form Sl.No - ${no} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB`;
const pwdText = (no: string) =>
  `Your new password for the UID : ${no} is now active for West Bengal Police Recruitment Board. Thank you.`;
const ALERT_DONE =
  'A change of your contact details for West Bengal Police Recruitment Board was completed. If it was not you, contact the WBPRB helpdesk at once. WBPRB';
const ALERT_REQ =
  'A change of your contact details for West Bengal Police Recruitment Board was requested. If it was not you, contact the WBPRB helpdesk at once. WBPRB';

const PURPOSE_NAMES = [
  'registration',
  'password_reset',
  'contact_change',
  'application_edit',
  'contact_request',
];
const OTP_CODES = PURPOSE_NAMES.map((purpose) => `otp_${purpose}_sms`);
const SUB_CODES = [
  'application_complete_sms_en',
  'application_complete_sms_bn',
  'application_edited_sms_en',
  'application_edited_sms_bn',
];
const NUMBER_CODES = ['account_registered_sms', 'account_password_changed_sms'];
const DONE_CODES = ['account_security_notice_sms', 'contact_request_done_sms_en'];
const REQUEST_CODE = 'contact_request_warning_sms_en';
const ALERT_CODES = [...DONE_CODES, REQUEST_CODE];
const ALL_CODES = [...OTP_CODES, ...SUB_CODES, ...NUMBER_CODES, ...ALERT_CODES];

// The code, the subject and the text of each e-mail template, as before the approved SMS texts. The 2
// _bn codes have the subject and the text of their _en code (lead decision X10).
const EMAIL_TABLE = [
  [
    'otp_registration_email',
    'WBPRB: your OTP for registration',
    '{{code}} is your OTP for WBPRB registration. It is valid for 10 minutes. Do not share it with anyone.',
  ],
  [
    'otp_password_reset_email',
    'WBPRB: your OTP for password reset',
    '{{code}} is your OTP for WBPRB password reset. It is valid for 10 minutes. Do not share it with anyone.',
  ],
  [
    'otp_contact_change_email',
    'WBPRB: your OTP for a change of contact details',
    '{{code}} is your OTP for a change of your WBPRB contact details. It is valid for 10 minutes. Do not share it with anyone.',
  ],
  [
    'otp_staff_password_reset_email',
    'WBPRB Console: your code for password reset',
    '{{code}} is your OTP for your WBPRB Console password reset. It is valid for 10 minutes. Do not share it with anyone.',
  ],
  [
    'otp_application_edit_email',
    'WBPRB: your OTP for a change of your application',
    '{{code}} is your OTP for a change of your WBPRB application. It is valid for 10 minutes. Do not share it with anyone.',
  ],
  [
    'otp_contact_request_email',
    'WBPRB: your OTP for a staff change of contact details',
    '{{code}} is your OTP for a staff change of your WBPRB contact details. It is valid for 10 minutes. Do not share it with anyone.',
  ],
  [
    'account_registered_email',
    'WBPRB: your registration number',
    'Your WBPRB registration number is {{registrationNumber}}. Keep it for your login.',
  ],
  [
    'account_security_notice_email',
    'WBPRB: your account was changed',
    'Your WBPRB password or contact details were changed. If you did not do this, contact the WBPRB helpdesk.',
  ],
  [
    'application_complete_email_en',
    'WBPRB: application {{applicationNo}} is complete',
    'Your application {{applicationNo}} for {{driveName}} is complete. Log in to the WBPRB portal to download the application form.',
  ],
  [
    'application_complete_email_bn',
    'WBPRB: application {{applicationNo}} is complete',
    'Your application {{applicationNo}} for {{driveName}} is complete. Log in to the WBPRB portal to download the application form.',
  ],
  [
    'application_edited_email_en',
    'WBPRB: application {{applicationNo}} was changed',
    'Your application {{applicationNo}} was changed. Log in to the WBPRB portal to download the new application form.',
  ],
  [
    'application_edited_email_bn',
    'WBPRB: application {{applicationNo}} was changed',
    'Your application {{applicationNo}} was changed. Log in to the WBPRB portal to download the new application form.',
  ],
  [
    'contact_request_warning_email',
    'WBPRB: a change of your contact details was requested',
    'A change of your WBPRB contact details was requested. If it was not you, log in and select "This was not me", or contact the WBPRB helpdesk.',
  ],
  [
    'contact_request_message_email',
    'WBPRB: confirm the change of your contact details',
    'To confirm the change of your WBPRB contact details, open {{portalAddress}} and select "I have a contact change request".',
  ],
  [
    'contact_request_message_wait_email',
    'WBPRB: confirm the change of your contact details',
    'To confirm the change of your WBPRB contact details, open {{portalAddress}} from {{completableFrom}} and select "I have a contact change request".',
  ],
  [
    'contact_request_done_email',
    'WBPRB: your contact details were changed',
    'Your WBPRB contact details were changed. If it was not you, contact the WBPRB helpdesk.',
  ],
  // R1-108: the alerts to the super admins.
  [
    'staff_config_recorded_email',
    'WBPRB: a configuration version was recorded',
    'Version {{version}} of the drive {{driveCode}} was recorded on {{time}}. You get this message because you are a super admin. If you do not know this change, open the version in the admin console and tell the technical team at once. Do not approve it.',
  ],
  [
    'staff_config_published_email',
    'WBPRB: a configuration version was published',
    'Version {{version}} of the drive {{driveCode}} was published on {{time}}. Candidates see it now. You get this message because you are a super admin. If you do not know this change, tell the technical team at once.',
  ],
];

const END = new Date('2026-12-07T10:10:00.000Z');
const END_TEXT = '07/12/2026 15:40:00';
const REGISTRATION_SMS = 'otp_registration_sms';

const renderer = createTemplateRenderer({ entityId: ENTITY_ID });

// The variables that the caller of a code gives.
function callerVariables(code: string): Record<string, string> {
  if (OTP_CODES.includes(code)) return { code: '482913' };
  if (SUB_CODES.includes(code)) return { applicationNo: 'WC24000001' };
  if (NUMBER_CODES.includes(code)) return { registrationNumber: 'WBPRB26R0000001' };
  return {};
}

function thrown(call: () => unknown): unknown {
  try {
    call();
  } catch (e) {
    return e;
  }
  throw new Error('the call did not throw');
}

function expectNotifyError(call: () => unknown, code: string, template?: string): void {
  const error = thrown(call);
  expect(error).toBeInstanceOf(NotifyError);
  expect((error as NotifyError).code).toBe(code);
  if (template !== undefined) expect((error as NotifyError).template).toBe(template);
}

function smsTemplate(code: string): SmsTemplate {
  const template = TEMPLATES.sms.find((item) => item.code === code);
  if (template === undefined) throw new Error(`no SMS template ${code}`);
  return template;
}

function registryOf(...sms: SmsTemplate[]): TemplateRegistry {
  return { sms, email: [] };
}

// A registry with 1 SMS template: otp_registration_sms with the change.
function one(change: Partial<SmsTemplate> = {}): TemplateRegistry {
  return registryOf({ ...smsTemplate(REGISTRATION_SMS), ...change });
}

function expectRefused(registry: TemplateRegistry, code: string, template: string): void {
  expectNotifyError(
    () => {
      validateTemplates(registry);
    },
    code,
    template,
  );
  expectNotifyError(
    () => createTemplateRenderer({ registry, entityId: ENTITY_ID }),
    code,
    template,
  );
}

function expectAccepted(registry: TemplateRegistry): void {
  expect(() => {
    validateTemplates(registry);
  }).not.toThrow();
  expect(() => createTemplateRenderer({ registry, entityId: ENTITY_ID })).not.toThrow();
}

const processTimeZone = process.env.TZ;

afterEach(() => {
  if (processTimeZone === undefined) delete process.env.TZ;
  else process.env.TZ = processTimeZone;
});

describe('the approved SMS texts', () => {
  it('TC-R1-110-77 each SMS code gives its approved text, ID and header', () => {
    const expected: Record<string, { text: string; id: string; registered: boolean }> = {};
    for (const code of OTP_CODES) {
      expected[code] = { text: otpText('482913', END_TEXT), id: OTP_ID, registered: true };
    }
    for (const code of SUB_CODES) {
      expected[code] = { text: subText('WC24000001'), id: SUB_ID, registered: true };
    }
    expected.account_registered_sms = {
      text: accText('WBPRB26R0000001'),
      id: ACC_ID,
      registered: true,
    };
    expected.account_password_changed_sms = {
      text: pwdText('WBPRB26R0000001'),
      id: PWD_ID,
      registered: true,
    };
    for (const code of DONE_CODES) {
      expected[code] = { text: ALERT_DONE, id: ALERT_ID, registered: false };
    }
    expected[REQUEST_CODE] = { text: ALERT_REQ, id: ALERT_ID, registered: false };

    expect(Object.keys(expected)).toHaveLength(14);
    expect(SMS_TEMPLATES.map((t) => t.code).sort()).toEqual([...ALL_CODES].sort());
    for (const [code, { text, id, registered }] of Object.entries(expected)) {
      expect(renderer.renderSms(code, callerVariables(code), END), code).toStrictEqual({
        text,
        dltTemplateId: id,
        header: 'WBPRBR',
        entityId: ENTITY_ID,
        unicode: false,
        registered,
      });
    }
    for (const template of SMS_TEMPLATES) {
      expect(TEXTS[template.approvedName], template.code).toBeDefined();
      expect(template.text, template.code).toBe(TEXTS[template.approvedName]);
    }
  });

  it.each(['UTC', 'America/New_York'])(
    'TC-R1-110-78 the end time is Indian time in the process time zone %s',
    (zone) => {
      process.env.TZ = zone;
      for (const [expiresAt, end] of [
        ['2026-12-07T18:29:59.000Z', '07/12/2026 23:59:59'],
        ['2026-12-07T18:30:00.000Z', '08/12/2026 00:00:00'],
        ['2026-12-31T18:30:05.000Z', '01/01/2027 00:00:05'],
        ['2026-12-07T10:10:09.999Z', '07/12/2026 15:40:09'],
        ['2028-02-28T18:30:00.000Z', '29/02/2028 00:00:00'],
      ] as const) {
        const { text } = renderer.renderSms(
          REGISTRATION_SMS,
          { code: '482913' },
          new Date(expiresAt),
        );
        expect(text, expiresAt).toContain(`valid upto ${end}.`);
        expect(text).not.toContain('24:00:00');
      }
    },
  );

  it('TC-R1-110-79 an OTP SMS with no end time is a permanent error with no send', async () => {
    const config = loadNotifyConfig({ NODE_ENV: 'test', ...notifyTestEnv() });
    const rows: NotificationLogRow[] = [];
    const lines: object[] = [];
    const keep = (fields: object, message: string): void => {
      lines.push({ ...fields, message });
    };
    const fs = createFakeSmsAdapter();
    const process = createNotificationProcessor({
      store: {
        exists: () => Promise.resolve(false),
        insert: (row) => {
          rows.push(row);
          return Promise.resolve(true);
        },
      },
      config,
      logger: { info: keep, warn: keep, error: keep },
      sms: fs,
      email: createMemoryEmailAdapter(),
      now: () => new Date('2026-12-07T10:00:00.000Z'),
    });
    const job = (
      message: Pick<JobPayload, 'templateCode' | 'channel' | 'recipient'>,
    ): NotificationJob => {
      const id = randomUUID();
      const payload: JobPayload = {
        ...message,
        variables: { code: '482913' },
        purpose: 'registration',
        expiresAt: null,
        queuedAt: '2026-12-07T10:00:00.000Z',
      };
      return {
        id,
        name: NOTIFICATION_JOB,
        data: encryptJobPayload(config.notifyJobKey, id, payload),
        attemptsMade: 0,
        opts: { attempts: 4 },
      };
    };

    const error: unknown = await process(
      job({ templateCode: REGISTRATION_SMS, channel: 'sms', recipient: '9876500001' }),
    ).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(UnrecoverableError);
    expect((error as Error).message).toBe('missing_expiry_time');
    expect(fs.calls).toBe(0);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'failed',
      attempts: 1,
      errorCode: 'missing_expiry_time',
      dltTemplateId: OTP_ID,
    });
    expect(lines).not.toHaveLength(0);
    const all = JSON.stringify([
      { message: (error as Error).message, stack: (error as Error).stack },
      error,
      // R1-113 (owner decision D1): the row has the full recipient, and no text.
      rows.map((row) => ({ ...row, recipient: undefined })),
      lines,
    ]);
    for (const value of ['notification_retry', '482913', '9876500001']) {
      expect(all).not.toContain(value);
    }

    expect(
      await process(
        job({
          templateCode: 'otp_registration_email',
          channel: 'email',
          recipient: 'known@example.test',
        }),
      ),
    ).toEqual({ status: 'sent' });

    expectNotifyError(
      () => renderer.renderSms(REGISTRATION_SMS, { code: '482913' }),
      'missing_expiry_time',
      REGISTRATION_SMS,
    );
    expectNotifyError(
      () => renderer.renderSms(REGISTRATION_SMS, { code: '482913' }, null),
      'missing_expiry_time',
      REGISTRATION_SMS,
    );
  });

  it('TC-R1-110-80 each value has 1 to 30 characters', () => {
    for (const code of SUB_CODES) {
      for (const applicationNo of ['W', 'W'.repeat(30)]) {
        expect(renderer.renderSms(code, { applicationNo }).text, code).toBe(subText(applicationNo));
      }
      for (const applicationNo of ['W'.repeat(31), '', 'WC24\n']) {
        expectNotifyError(
          () => renderer.renderSms(code, { applicationNo }),
          'invalid_template_variable',
          code,
        );
      }
      expectNotifyError(() => renderer.renderSms(code, {}), 'missing_template_variable', code);
    }
    for (const [code, text] of [
      ['account_registered_sms', accText],
      ['account_password_changed_sms', pwdText],
    ] as const) {
      const longest = 'W'.repeat(30);
      expect(renderer.renderSms(code, { registrationNumber: longest }).text).toBe(text(longest));
      expectNotifyError(
        () => renderer.renderSms(code, { registrationNumber: 'W'.repeat(31) }),
        'invalid_template_variable',
        code,
      );
    }
  });

  it('TC-R1-110-81 variables is the list of the caller, and a fixed value has 1 to 30 characters', () => {
    // (a)
    for (const code of ALL_CODES) {
      expect(smsTemplate(code).variables, code).toEqual(Object.keys(callerVariables(code)));
    }
    // (b), (c), (d)
    const check = (code: string, variables: Record<string, string>) => () => {
      checkTemplateUse(TEMPLATES, code, 'sms', variables);
    };
    const notice = 'account_security_notice_sms';
    expect(check(notice, {})).not.toThrow();
    expectNotifyError(check(notice, { field: 'x' }), 'unknown_template_variable', notice);
    expectNotifyError(
      check(REGISTRATION_SMS, { code: '482913', expiresAt: END_TEXT }),
      'unknown_template_variable',
      REGISTRATION_SMS,
    );
    // (e)
    const withFixed = (value: string): TemplateRegistry => {
      const places: SmsPlace[] = [
        { from: 'fixed', value },
        { from: 'fixed', value: 'completed' },
      ];
      return registryOf({ ...smsTemplate(notice), places });
    };
    expectAccepted(withFixed('a'.repeat(30)));
    for (const value of ['a'.repeat(31), '']) {
      expectRefused(withFixed(value), 'invalid_template_fixed_value', notice);
    }
  });

  it('TC-R1-110-82 English only, no password variable, and the e-mail texts do not change', () => {
    for (const code of ALL_CODES) {
      const { text } = renderer.renderSms(code, callerVariables(code), END);
      expect(text, code).not.toMatch(/[\u0980-\u09FF]/);
      expect(text, code).not.toMatch(/https?:|www\./);
    }
    const names = [
      ...TEMPLATES.sms.flatMap((t) => [
        ...t.variables,
        ...t.places.flatMap((place) => (place.from === 'variable' ? [place.name] : [])),
      ]),
      ...TEMPLATES.email.flatMap((t) => t.variables),
    ];
    for (const name of names) expect(name).not.toMatch(/pass|pwd/i);
    expect(EMAIL_TEMPLATES.map((t) => [t.code, t.subject, t.text])).toEqual(EMAIL_TABLE);
  });

  it('TC-R1-110-83 the TTL changes the e-mail texts only', () => {
    expect(templatesFor(300).sms).toStrictEqual(templatesFor(600).sms);
    const [five, ten] = [300, 600].map((ttl) =>
      createTemplateRenderer({ registry: templatesFor(ttl), entityId: ENTITY_ID }),
    );
    if (five === undefined || ten === undefined) throw new Error('no renderer');
    for (const purpose of PURPOSE_NAMES) {
      const variables = { code: '482913' };
      expect(five.renderSms(`otp_${purpose}_sms`, variables, END).text).toBe(
        ten.renderSms(`otp_${purpose}_sms`, variables, END).text,
      );
      const email = `otp_${purpose}_email`;
      expect(five.renderEmail(email, variables).text).toContain('It is valid for 5 minutes.');
      expect(ten.renderEmail(email, variables).text).toContain('It is valid for 10 minutes.');
    }
  });
});

describe('the registry check of the approved SMS texts', () => {
  const PLACEHOLDER = '1007000000000000099';

  it('TC-R1-110-84 registered and the ID prefix must agree', () => {
    for (const change of [
      { registered: true, dltTemplateId: PLACEHOLDER },
      { registered: false },
    ]) {
      expectRefused(one(change), 'dlt_registration_mismatch', REGISTRATION_SMS);
    }
    expectAccepted(one());
    expectAccepted(one({ registered: false, dltTemplateId: PLACEHOLDER }));
    expectRefused(
      one({ dltTemplateId: '120716600545729698' }),
      'invalid_dlt_template_id',
      REGISTRATION_SMS,
    );
  });

  it('TC-R1-110-85 2 codes share an ID only with the same header, text and registered', () => {
    const pair = (code: string, change: Partial<SmsTemplate> = {}): TemplateRegistry =>
      registryOf(
        { ...smsTemplate(code), code: 'a_sms' },
        { ...smsTemplate(code), code: 'b_sms', ...change },
      );
    const { text } = smsTemplate(REGISTRATION_SMS);
    // (a)
    expectAccepted(pair(REGISTRATION_SMS));
    // (b)
    const otherText = text.replace('valid upto', 'valid up to');
    expect(otherText).not.toBe(text);
    expectRefused(
      pair(REGISTRATION_SMS, { text: otherText }),
      'duplicate_dlt_template_id',
      'b_sms',
    );
    // (c)
    expectRefused(
      pair(REGISTRATION_SMS, { header: 'WBPRBX' }),
      'duplicate_dlt_template_id',
      'b_sms',
    );
    // (d)
    const places: SmsPlace[] = [
      { from: 'fixed', value: 'mobile number' },
      { from: 'fixed', value: 'requested' },
    ];
    expectAccepted(pair('account_security_notice_sms', { places }));
    // (e)
    expectRefused(
      pair('account_security_notice_sms', { registered: true }),
      'dlt_registration_mismatch',
      'b_sms',
    );

    expect(() => {
      validateTemplates(TEMPLATES);
    }).not.toThrow();
    const count = (id: string) => SMS_TEMPLATES.filter((t) => t.dltTemplateId === id).length;
    expect([OTP_ID, SUB_ID, ALERT_ID].map(count)).toEqual([5, 4, 3]);
  });
});
