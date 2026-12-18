// R1-22 (item plan P16 and P19): the OTP purpose application_edit (owner answer Q5 (b) of
// 2026-12-18: 1 SMS OTP to the mobile and 1 e-mail OTP to the e-mail of the account) and the 4
// notice templates of a saved edit. The notice has the application number
// only: no changed value, no name. The Bengali texts are drafts for the Bengali reader of the
// Board. The DLT template IDs are fake until the DLT registration.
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
// A Latin letter outside a variable place. WBPRB, the sender name of each text, is permitted.
const LATIN = /[A-Za-z]/;
const PLACES = /\{#var#\}|\{\{[^{}]*\}\}/g;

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

// The text without its variable places and without the sender name WBPRB.
function bare(text: string): string {
  return text.replace(PLACES, '').replaceAll('WBPRB', '');
}

describe('R1-22 the OTP purpose application_edit', () => {
  it('R1-22 P16 a the purpose application_edit has an SMS OTP template with the code only', () => {
    expect(PURPOSES).toContain('application_edit');
    // An edit OTP is behind a login: it is not a purpose of the public routes.
    expect(PUBLIC_PURPOSES).not.toContain('application_edit');
    const template = SMS_TEMPLATES.find((t) => t.code === OTP_SMS);
    expect(template).toBeDefined();
    expect(template?.variables).toEqual(['code']);
    expect(template?.dltTemplateId).toMatch(/^[0-9]{19}$/);
    expect(SMS_TEMPLATES.filter((t) => t.dltTemplateId === template?.dltTemplateId)).toHaveLength(
      1,
    );
    expect(template?.text).toContain('It is valid for 10 minutes. Do not share it with anyone.');
    const renderer = createTemplateRenderer({ entityId: '1' });
    expect(renderer.renderSms(OTP_SMS, { code: '482913' }).text).toContain('482913');
    // The DLT limit of a variable is 30 characters.
    expect(() => renderer.renderSms(OTP_SMS, { code: '4'.repeat(30) })).not.toThrow();
    expectNotifyError(
      () => renderer.renderSms(OTP_SMS, { code: '4'.repeat(31) }),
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
      expect(template?.header, code).toBe('WBPRBT');
      expect(template?.text, code).toMatch(/ - WBPRB$/);
    }
    for (const code of EMAIL_NOTICES) {
      const template = EMAIL_TEMPLATES.find((t) => t.code === code);
      expect(template, code).toBeDefined();
      expect(template?.variables, code).toEqual(['applicationNo']);
    }
    const ids = SMS_NOTICES.map(
      (code) => SMS_TEMPLATES.find((t) => t.code === code)?.dltTemplateId,
    );
    expect(new Set(ids).size).toBe(2);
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
      unicode: true,
    });
    expectNotifyError(
      () =>
        renderer.renderSms('application_edited_sms_en', { ...variables, driveName: 'Test Drive' }),
      'unknown_template_variable',
    );
  });

  it('R1-22 P19 b each Bengali text has no Latin letter outside a variable place and the sender name', () => {
    const bengali = [
      ...SMS_TEMPLATES.filter((t) => t.code === 'application_edited_sms_bn').map((t) => t.text),
      ...EMAIL_TEMPLATES.filter((t) => t.code === 'application_edited_email_bn').flatMap((t) => [
        t.subject,
        t.text,
      ]),
    ];
    expect(bengali).toHaveLength(3);
    for (const text of bengali) {
      expect(bare(text), text).not.toMatch(LATIN);
    }
  });
});
