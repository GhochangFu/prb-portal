// R1-22 (item plan P16 and P19): the OTP purpose application_edit (owner answer Q5 (b) of
// 2026-12-18: 1 SMS OTP to the mobile and 1 e-mail OTP to the e-mail of the account) and the 4
// notice templates of a saved edit. The notice has the application number
// only: no changed value, no name. The SMS texts are the approved texts (R1-110), and the _bn codes
// give the English text.
import { describe, expect, it } from 'vitest';
import {
  EMAIL_TEMPLATES,
  NotifyError,
  PUBLIC_PURPOSES,
  PURPOSES,
  SMS_TEMPLATES,
  TEMPLATES,
  createTemplateRenderer,
  validateTemplates,
} from '../src/index.js';

const OTP_SMS = 'otp_application_edit_sms';
const OTP_EMAIL = 'otp_application_edit_email';
const SMS_NOTICES = ['application_edited_sms_en', 'application_edited_sms_bn'] as const;
const EMAIL_NOTICES = ['application_edited_email_en', 'application_edited_email_bn'] as const;
const OTP_ID = '1207166005457296983';
const SUB_ID = '1207166005441553170';
const END = new Date('2026-12-07T10:10:00.000Z');
const BENGALI = /[\u0980-\u09FF]/;
const OTP_TEMPLATE_TEXT =
  'Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is {#var#} valid upto {#var#}. Please do not share it with anyone. WBPRBR';
const otpText = (code: string, end: string) =>
  `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is ${code} valid upto ${end}. Please do not share it with anyone. WBPRBR`;

function thrown(call: () => unknown): unknown {
  try {
    call();
  } catch (e) {
    return e;
  }
  throw new Error('the call did not throw');
}

function expectNotifyError(call: () => unknown, code: string): void {
  const error = thrown(call);
  expect(error).toBeInstanceOf(NotifyError);
  expect((error as NotifyError).code).toBe(code);
}

describe('R1-22 the OTP purpose application_edit', () => {
  it('R1-22 P16 a the purpose application_edit has an SMS OTP template with the code only', () => {
    expect(PURPOSES).toContain('application_edit');
    // An edit OTP is behind a login: it is not a purpose of the public routes.
    expect(PUBLIC_PURPOSES).not.toContain('application_edit');
    const template = SMS_TEMPLATES.find((t) => t.code === OTP_SMS);
    expect(template).toBeDefined();
    expect(template?.variables).toEqual(['code']);
    // R1-110: the 5 OTP codes have the same approved text and ID.
    expect(template?.dltTemplateId).toBe(OTP_ID);
    expect(SMS_TEMPLATES.filter((t) => t.dltTemplateId === template?.dltTemplateId)).toHaveLength(
      5,
    );
    expect(template?.text).toBe(OTP_TEMPLATE_TEXT);
    const renderer = createTemplateRenderer({ entityId: '1' });
    expect(renderer.renderSms(OTP_SMS, { code: '482913' }, END).text).toBe(
      otpText('482913', '07/12/2026 15:40:00'),
    );
    // The DLT limit of a variable is 30 characters.
    expect(() => renderer.renderSms(OTP_SMS, { code: '4'.repeat(30) }, END)).not.toThrow();
    expectNotifyError(
      () => renderer.renderSms(OTP_SMS, { code: '4'.repeat(31) }, END),
      'invalid_template_variable',
    );
  });

  it('R1-22 P16 c the purpose application_edit has an e-mail OTP template with the code only', () => {
    const template = EMAIL_TEMPLATES.find((t) => t.code === OTP_EMAIL);
    expect(template).toBeDefined();
    expect(template?.variables).toEqual(['code']);
    expect(template?.subject).toBe('WBPRB: your OTP for a change of your application');
    expect(template?.text).toBe(
      '{{code}} is your OTP for a change of your WBPRB application. It is valid for 10 minutes. Do not share it with anyone.',
    );
    const renderer = createTemplateRenderer({ entityId: '1' });
    const email = renderer.renderEmail(OTP_EMAIL, { code: '482913' });
    expect(email.text).toContain('482913');
    expect(email.subject).not.toContain('482913');
    expectNotifyError(
      () => renderer.renderEmail(OTP_EMAIL, { code: '482913', applicationNo: 'TE24000001' }),
      'unknown_template_variable',
    );
  });
});

describe('R1-22 the notice of a saved edit', () => {
  it('R1-22 P19 b the 4 notice templates have the variable applicationNo only', () => {
    expect(() => {
      validateTemplates(TEMPLATES);
    }).not.toThrow();
    for (const code of SMS_NOTICES) {
      const template = SMS_TEMPLATES.find((t) => t.code === code);
      expect(template, code).toBeDefined();
      expect(template?.variables, code).toEqual(['applicationNo']);
      expect(template?.header, code).toBe('WBPRBR');
      expect(template?.text, code).toMatch(/ WBPRB$/);
    }
    for (const code of EMAIL_NOTICES) {
      const template = EMAIL_TEMPLATES.find((t) => t.code === code);
      expect(template, code).toBeDefined();
      expect(template?.variables, code).toEqual(['applicationNo']);
    }
    const ids = SMS_NOTICES.map(
      (code) => SMS_TEMPLATES.find((t) => t.code === code)?.dltTemplateId,
    );
    expect(ids).toEqual([SUB_ID, SUB_ID]);
  });

  it('R1-22 P19 b the rendered texts hold the application number and no other number', () => {
    const renderer = createTemplateRenderer({ entityId: '1' });
    const variables = { applicationNo: 'TE24000001' };
    const texts = [
      ...SMS_NOTICES.map((code) => renderer.renderSms(code, variables).text),
      ...EMAIL_NOTICES.flatMap((code) => {
        const email = renderer.renderEmail(code, variables);
        return [email.subject, email.text];
      }),
    ];
    for (const text of texts) {
      expect(text).toContain('TE24000001');
      expect(text.replaceAll('TE24000001', '')).not.toMatch(/[0-9]{6,}/);
      expect(text).not.toContain('http');
    }
    expect(renderer.renderSms('application_edited_sms_en', variables)).toMatchObject({
      unicode: false,
    });
    expect(renderer.renderSms('application_edited_sms_bn', variables)).toMatchObject({
      unicode: false,
    });
    expectNotifyError(
      () =>
        renderer.renderSms('application_edited_sms_en', { ...variables, driveName: 'Test Drive' }),
      'unknown_template_variable',
    );
  });

  it('R1-22 P19 b each _bn e-mail text is the English text (R1-110)', () => {
    const [en, bn] = EMAIL_NOTICES.map((code) => EMAIL_TEMPLATES.find((t) => t.code === code));
    expect(bn).toBeDefined();
    expect([bn?.subject, bn?.text]).toEqual([en?.subject, en?.text]);
    for (const text of [bn?.subject, bn?.text]) expect(text).not.toMatch(BENGALI);
  });
});
