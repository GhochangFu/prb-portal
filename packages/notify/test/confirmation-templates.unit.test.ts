// R1-17 (lead decision L3): the 4 confirmation templates of a complete application. The SMS has
// the variable applicationNo only; the e-mail has applicationNo and the drive name.
import { describe, expect, it } from 'vitest';
import {
  EMAIL_TEMPLATES,
  NotifyError,
  SMS_TEMPLATES,
  TEMPLATES,
  createTemplateRenderer,
  validateTemplates,
} from '../src/index.js';

const SUB_ID = '1207166005441553170';
// The approved text WBPRB_APPLSUB (R1-110), copied letter by letter.
const SUB_TEXT =
  'Your Application form Sl.No - {#var#} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB';
const EMAIL_EN = {
  subject: 'WBPRB: application {{applicationNo}} is complete',
  text: 'Your application {{applicationNo}} for {{driveName}} is complete. Log in to the WBPRB portal to download the application form.',
};
const SMS_CODES = {
  application_complete_sms_en: { id: SUB_ID, text: SUB_TEXT, unicode: false },
  application_complete_sms_bn: { id: SUB_ID, text: SUB_TEXT, unicode: false },
} as const;
// The _bn code gives the English text (R1-110).
const EMAIL_CODES = {
  application_complete_email_en: EMAIL_EN,
  application_complete_email_bn: EMAIL_EN,
} as const;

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

describe('R1-17 the confirmation templates', () => {
  it('TC-R1-17-49 the registry with the 4 confirmation templates is valid', () => {
    expect(() => {
      validateTemplates(TEMPLATES);
    }).not.toThrow();
    for (const [code, expected] of Object.entries(SMS_CODES)) {
      const template = SMS_TEMPLATES.find((t) => t.code === code);
      expect(template, code).toEqual({
        code,
        channel: 'sms',
        approvedName: 'WBPRB_APPLSUB',
        dltTemplateId: expected.id,
        registered: true,
        header: 'WBPRBR',
        text: expected.text,
        places: [{ from: 'variable', name: 'applicationNo' }],
        variables: ['applicationNo'],
      });
      expect(template?.dltTemplateId).toMatch(/^[0-9]{19}$/);
      const others = SMS_TEMPLATES.filter((t) => t.dltTemplateId === expected.id);
      // The 2 codes of the confirmation and the 2 codes of the edit notice.
      expect(others, code).toHaveLength(4);
    }
    for (const [code, expected] of Object.entries(EMAIL_CODES)) {
      const template = EMAIL_TEMPLATES.find((t) => t.code === code);
      expect(template, code).toEqual({
        code,
        channel: 'email',
        subject: expected.subject,
        text: expected.text,
        variables: ['applicationNo', 'driveName'],
      });
      expect(template !== undefined && 'dltTemplateId' in template).toBe(false);
    }
  });

  it('TC-R1-17-49 the SMS texts keep the DLT limits', () => {
    const renderer = createTemplateRenderer({ entityId: '1' });
    for (const [code, expected] of Object.entries(SMS_CODES)) {
      for (const applicationNo of ['W', 'W'.repeat(30), 'ক'.repeat(30)]) {
        const message = renderer.renderSms(code, { applicationNo });
        const text = expected.text.replace('{#var#}', applicationNo);
        expect(message.text, code).toBe(text);
        expect(Buffer.from(message.text, 'utf8').equals(Buffer.from(text, 'utf8'))).toBe(true);
        expect(message.dltTemplateId).toBe(expected.id);
        expect(message.header).toBe('WBPRBR');
      }
      expect(renderer.renderSms(code, { applicationNo: 'WC24000001' }).unicode, code).toBe(
        expected.unicode,
      );
      for (const applicationNo of ['W'.repeat(31), 'WC24\n000001', 'WC{24}']) {
        expectNotifyError(
          () => renderer.renderSms(code, { applicationNo }),
          'invalid_template_variable',
        );
      }
      expectNotifyError(
        () => renderer.renderSms(code, { applicationNo: 'WC24000001', driveName: 'WBP' }),
        'unknown_template_variable',
      );
    }
  });

  it('TC-R1-17-49 the e-mail texts', () => {
    const renderer = createTemplateRenderer({ entityId: '1' });
    const variables = { applicationNo: 'WC24000001', driveName: 'WBP Constable 2024' };
    expect(renderer.renderEmail('application_complete_email_en', variables)).toEqual({
      subject: 'WBPRB: application WC24000001 is complete',
      text: 'Your application WC24000001 for WBP Constable 2024 is complete. Log in to the WBPRB portal to download the application form.',
    });
    expect(renderer.renderEmail('application_complete_email_bn', variables)).toEqual({
      subject: 'WBPRB: application WC24000001 is complete',
      text: 'Your application WC24000001 for WBP Constable 2024 is complete. Log in to the WBPRB portal to download the application form.',
    });
    const texts = [
      ...Object.values(SMS_CODES).map((t) => t.text),
      ...Object.values(EMAIL_CODES).flatMap((t) => [t.subject, t.text]),
    ];
    for (const text of texts) {
      expect(text).not.toContain('http');
      expect(text).not.toContain('{{candidateName}}');
      expect(text).not.toContain('{{name}}');
    }
  });
});
