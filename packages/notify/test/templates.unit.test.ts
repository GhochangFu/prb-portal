import { notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import {
  EMAIL_TEMPLATES,
  NotifyError,
  PUBLIC_PURPOSES,
  PURPOSES,
  SMS_TEMPLATES,
  TEMPLATES,
  createFakeSmsAdapter,
  createTemplateRenderer,
  loadOtpConfig,
  templatesFor,
  validateTemplates,
} from '../src/index.js';
import type { SmsTemplate, TemplateRegistry } from '../src/index.js';

const ENTITY_ID = '1001000000000000001';
const VAR = '{#var#}';

// The error of a call that must throw.
function thrown(call: () => unknown): unknown {
  try {
    call();
  } catch (e) {
    return e;
  }
  throw new Error('the call did not throw');
}

// Expect a NotifyError with the code and, when given, the template code.
function expectNotifyError(call: () => unknown, code: string, template?: string): void {
  const error = thrown(call);
  expect(error).toBeInstanceOf(NotifyError);
  expect((error as NotifyError).code).toBe(code);
  if (template !== undefined) expect((error as NotifyError).template).toBe(template);
}

type Loose = Record<string, unknown>;

// A copy of the registry of the repository. The change applies to the SMS template of the code.
// The extra SMS templates come after the copies.
function registryWith(
  code: string,
  change: (template: Loose) => void,
  extra: Loose[] = [],
): TemplateRegistry {
  const sms = TEMPLATES.sms.map((template) => {
    const copy: Loose = { ...template };
    if (template.code === code) change(copy);
    return copy;
  });
  return {
    sms: [...sms, ...extra] as unknown as SmsTemplate[],
    email: TEMPLATES.email.map((template) => ({ ...template })),
  };
}

function smsTemplate(code: string): SmsTemplate {
  const template = TEMPLATES.sms.find((item) => item.code === code);
  if (template === undefined) throw new Error(`no SMS template ${code}`);
  return template;
}

// The values of the variables of a rendered SMS text, or null when the text does not match the
// pattern of the template: each fixed part in order, each {#var#} as 1 to 30 characters with no
// line break, no { and no }. Only string functions, no RegExp of a variable.
function variableValues(template: string, text: string): string[] | null {
  const parts = template.split(VAR);
  const first = parts[0] ?? '';
  const last = parts[parts.length - 1] ?? '';
  if (!text.startsWith(first) || !text.endsWith(last)) return null;
  const values: string[] = [];
  let position = first.length;
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i] ?? '';
    const end =
      i === parts.length - 1 ? text.length - part.length : text.indexOf(part, position + 1);
    if (end < position + 1) return null;
    values.push(text.slice(position, end));
    position = end + part.length;
  }
  if (position !== text.length) return null;
  const valid = values.every(
    (value) =>
      value.length <= 30 &&
      !value.includes('\n') &&
      !value.includes('\r') &&
      !value.includes('{') &&
      !value.includes('}'),
  );
  return valid ? values : null;
}

const SMS_TEXTS: Record<string, string> = {
  otp_registration_sms:
    '{#var#} is your OTP for WBPRB registration. It is valid for 10 minutes. Do not share it with anyone. - WBPRB',
  otp_password_reset_sms:
    '{#var#} is your OTP for WBPRB password reset. It is valid for 10 minutes. Do not share it with anyone. - WBPRB',
  otp_contact_change_sms:
    '{#var#} is your OTP for a change of your WBPRB contact details. It is valid for 10 minutes. Do not share it with anyone. - WBPRB',
  account_registered_sms:
    'Your WBPRB registration number is {#var#}. Keep it for your login. - WBPRB',
  account_security_notice_sms:
    'Your WBPRB password or contact details were changed. If you did not do this, contact the WBPRB helpdesk. - WBPRB',
  // R1-17: the confirmation of a complete application.
  application_complete_sms_en:
    'Your application {#var#} is complete. Download the application form from the WBPRB portal. - WBPRB',
  application_complete_sms_bn:
    'আপনার আবেদন {#var#} সম্পূর্ণ হয়েছে। WBPRB পোর্টাল থেকে আবেদনপত্র ডাউনলোড করুন। - WBPRB',
  // R1-22: the OTP before an edit and the notice of a saved edit.
  otp_application_edit_sms:
    '{#var#} is your OTP for a change of your WBPRB application. It is valid for 10 minutes. Do not share it with anyone. - WBPRB',
  application_edited_sms_en:
    'Your application {#var#} was changed. Log in to the WBPRB portal to download the new application form. - WBPRB',
  application_edited_sms_bn:
    'আপনার আবেদন {#var#} পরিবর্তন করা হয়েছে। নতুন আবেদনপত্র ডাউনলোড করতে WBPRB পোর্টালে লগ ইন করুন। - WBPRB',
  // R1-105: the staff change of a lost mobile number or e-mail address.
  otp_contact_request_sms:
    '{#var#} is your OTP for a staff change of your WBPRB contact details. It is valid for 10 minutes. Do not share it with anyone. - WBPRB',
  contact_request_warning_sms_en:
    'A change of your WBPRB contact details was requested. If it was not you, log in and select "This was not me", or contact the WBPRB helpdesk. - WBPRB',
  contact_request_warning_sms_bn:
    'আপনার WBPRB যোগাযোগের তথ্য পরিবর্তনের অনুরোধ করা হয়েছে। আপনি এটি না করে থাকলে, লগ ইন করে "এটি আমি করিনি" (This was not me) নির্বাচন করুন, অথবা WBPRB হেল্পডেস্কে যোগাযোগ করুন। - WBPRB',
  contact_request_message_sms_en:
    'To confirm the change of your WBPRB contact details, open prb.wb.gov.in and select "I have a contact change request". - WBPRB',
  contact_request_message_sms_bn:
    'আপনার WBPRB যোগাযোগের তথ্য পরিবর্তন নিশ্চিত করতে prb.wb.gov.in খুলুন এবং "আমার যোগাযোগ পরিবর্তনের অনুরোধ আছে" (I have a contact change request) নির্বাচন করুন। - WBPRB',
  contact_request_message_wait_sms_en:
    'To confirm the change of your WBPRB contact details, open prb.wb.gov.in from {#var#} and select "I have a contact change request". - WBPRB',
  contact_request_message_wait_sms_bn:
    'আপনার WBPRB যোগাযোগের তথ্য পরিবর্তন নিশ্চিত করতে {#var#} থেকে prb.wb.gov.in খুলুন এবং "আমার যোগাযোগ পরিবর্তনের অনুরোধ আছে" (I have a contact change request) নির্বাচন করুন। - WBPRB',
  contact_request_done_sms_en:
    'Your WBPRB contact details were changed. If it was not you, contact the WBPRB helpdesk. - WBPRB',
  contact_request_done_sms_bn:
    'আপনার WBPRB যোগাযোগের তথ্য পরিবর্তন করা হয়েছে। আপনি এটি না করে থাকলে, WBPRB হেল্পডেস্কে যোগাযোগ করুন। - WBPRB',
};
const SMS_IDS: Record<string, string> = {
  otp_registration_sms: '1007000000000000011',
  otp_password_reset_sms: '1007000000000000012',
  otp_contact_change_sms: '1007000000000000013',
  account_registered_sms: '1007000000000000014',
  account_security_notice_sms: '1007000000000000015',
  application_complete_sms_en: '1007000000000000016',
  application_complete_sms_bn: '1007000000000000017',
  otp_application_edit_sms: '1007000000000000018',
  application_edited_sms_en: '1007000000000000019',
  application_edited_sms_bn: '1007000000000000020',
  otp_contact_request_sms: '1007000000000000021',
  contact_request_warning_sms_en: '1007000000000000022',
  contact_request_warning_sms_bn: '1007000000000000023',
  contact_request_message_sms_en: '1007000000000000024',
  contact_request_message_sms_bn: '1007000000000000025',
  contact_request_message_wait_sms_en: '1007000000000000026',
  contact_request_message_wait_sms_bn: '1007000000000000027',
  contact_request_done_sms_en: '1007000000000000028',
  contact_request_done_sms_bn: '1007000000000000029',
};
const EMAIL_SUBJECTS: Record<string, string> = {
  otp_registration_email: 'WBPRB: your OTP for registration',
  otp_password_reset_email: 'WBPRB: your OTP for password reset',
  otp_contact_change_email: 'WBPRB: your OTP for a change of contact details',
  otp_application_edit_email: 'WBPRB: your OTP for a change of your application',
  account_registered_email: 'WBPRB: your registration number',
  account_security_notice_email: 'WBPRB: your account was changed',
  application_complete_email_en: 'WBPRB: application {{applicationNo}} is complete',
  application_complete_email_bn: 'WBPRB: আবেদন {{applicationNo}} সম্পূর্ণ হয়েছে',
  application_edited_email_en: 'WBPRB: application {{applicationNo}} was changed',
  application_edited_email_bn: 'WBPRB: আবেদন {{applicationNo}} পরিবর্তন করা হয়েছে',
  // R1-105: the staff change of contact details.
  otp_contact_request_email: 'WBPRB: your OTP for a staff change of contact details',
  contact_request_warning_email:
    'WBPRB: a change of your contact details was requested / যোগাযোগের তথ্য পরিবর্তনের অনুরোধ',
  contact_request_message_email:
    'WBPRB: confirm the change of your contact details / যোগাযোগের তথ্য পরিবর্তন নিশ্চিত করুন',
  contact_request_message_wait_email:
    'WBPRB: confirm the change of your contact details / যোগাযোগের তথ্য পরিবর্তন নিশ্চিত করুন',
  contact_request_done_email:
    'WBPRB: your contact details were changed / যোগাযোগের তথ্য পরিবর্তন করা হয়েছে',
  // R1-45: the staff password reset (its own test is TC-R1-45-01 below).
  otp_staff_password_reset_email: 'WBPRB Console: your code for password reset',
};

const BN_TEXT = 'আপনার পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ OTP হল {#var#}। এটি ৫ মিনিট বৈধ।';
const BN_RENDERED = 'আপনার পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ OTP হল 482913। এটি ৫ মিনিট বৈধ।';

describe('the template registry', () => {
  it('TC-R1-05-06 a template that does not meet the DLT rules is refused', () => {
    // (a) The registry of the repository.
    expect(() => {
      validateTemplates(TEMPLATES);
    }).not.toThrow();

    const code = 'otp_registration_sms';
    // (b), (c), (d): no DLT template ID.
    const noId: ((template: Loose) => void)[] = [
      (template) => {
        delete template.dltTemplateId;
      },
      (template) => {
        template.dltTemplateId = '';
      },
      (template) => {
        template.dltTemplateId = null;
      },
    ];
    for (const change of noId) {
      expectNotifyError(
        () => {
          validateTemplates(registryWith(code, change));
        },
        'template_without_dlt_id',
        code,
      );
    }

    // (e), (f), (g): not 19 digits.
    for (const id of ['100700000000000001', '10070000000000000011', '1007-00000000000001']) {
      expectNotifyError(
        () => {
          validateTemplates(
            registryWith(code, (template) => {
              template.dltTemplateId = id;
            }),
          );
        },
        'invalid_dlt_template_id',
        code,
      );
    }

    // (h), (i): the header is not 6 capital letters.
    for (const header of ['WBPRB', 'wbprbt']) {
      expectNotifyError(
        () => {
          validateTemplates(
            registryWith(code, (template) => {
              template.header = header;
            }),
          );
        },
        'invalid_dlt_header',
        code,
      );
    }

    // (j): a second template with the same code and another DLT ID.
    expectNotifyError(
      () => {
        validateTemplates(
          registryWith(code, () => undefined, [
            { ...smsTemplate(code), dltTemplateId: '1007000000000000098' },
          ]),
        );
      },
      'duplicate_template',
      code,
    );

    // (k): 2 SMS templates with the same DLT ID.
    expectNotifyError(() => {
      validateTemplates(
        registryWith('otp_password_reset_sms', (template) => {
          template.dltTemplateId = SMS_IDS[code];
        }),
      );
    }, 'duplicate_dlt_template_id');

    // (l): a text with 2 {#var#} and the variable list ['code'].
    expectNotifyError(
      () => {
        validateTemplates(
          registryWith(code, (template) => {
            template.text = `${VAR} and ${VAR} is your OTP. - WBPRB`;
          }),
        );
      },
      'template_variable_mismatch',
      code,
    );
  });

  it('TC-R1-05-40 renderSms fills only the variable', () => {
    const renderer = createTemplateRenderer({ entityId: ENTITY_ID });
    expect(renderer.renderSms('otp_registration_sms', { code: '482913' })).toStrictEqual({
      text: '482913 is your OTP for WBPRB registration. It is valid for 10 minutes. Do not share it with anyone. - WBPRB',
      dltTemplateId: '1007000000000000011',
      header: 'WBPRBT',
      entityId: '1001000000000000001',
      unicode: false,
    });
  });

  it('TC-R1-05-43 a Bengali template keeps its bytes', async () => {
    const registry: TemplateRegistry = {
      sms: [
        ...TEMPLATES.sms,
        {
          code: 'test_bn_sms',
          channel: 'sms',
          dltTemplateId: '1007000000000000099',
          header: 'WBPRBT',
          text: BN_TEXT,
          variables: ['code'],
        },
      ],
      email: TEMPLATES.email,
    };
    const renderer = createTemplateRenderer({ registry, entityId: ENTITY_ID });
    const message = renderer.renderSms('test_bn_sms', { code: '482913' });

    expect(message.text).toBe(BN_RENDERED);
    const expected = Buffer.from(BN_TEXT.split(VAR).join('482913'), 'utf8');
    expect(Buffer.from(message.text, 'utf8').equals(expected)).toBe(true);
    expect(message.text).not.toContain('?');
    expect(message.unicode).toBe(true);

    const fake = createFakeSmsAdapter();
    const result = await fake.send({ to: '+919876500001', ...message });
    expect(result).toStrictEqual({ providerMessageId: 'fake-sms-1' });
    expect(fake.sent).toHaveLength(1);
    expect(Buffer.from(fake.sent[0]?.text ?? '', 'utf8').equals(expected)).toBe(true);
  });

  it('TC-R1-05-44 each SMS template meets the DLT rules', () => {
    const renderer = createTemplateRenderer({ entityId: ENTITY_ID });
    expect(SMS_TEMPLATES.map((template) => template.code).sort()).toStrictEqual(
      Object.keys(SMS_TEXTS).sort(),
    );
    for (const template of SMS_TEMPLATES) {
      expect(/^[0-9]{19}$/.test(template.dltTemplateId), template.code).toBe(true);
      expect(template.dltTemplateId).toBe(SMS_IDS[template.code]);
      expect(template.header).toBe('WBPRBT');
      expect(template.text.split(VAR).length - 1).toBe(template.variables.length);
      expect(template.text).toBe(SMS_TEXTS[template.code]);

      for (const value of ['7', 'a'.repeat(30)]) {
        const variables = Object.fromEntries(template.variables.map((name) => [name, value]));
        const message = renderer.renderSms(template.code, variables);
        const values = variableValues(template.text, message.text);
        expect(values, `${template.code} ${String(value.length)}`).toStrictEqual(
          template.variables.map(() => value),
        );
        expect(message.dltTemplateId).toBe(template.dltTemplateId);
        expect(message.header).toBe('WBPRBT');
        expect(message.entityId).toBe(ENTITY_ID);
        // R1-17: only a Bengali text is a Unicode SMS.
        expect(message.unicode).toBe(template.code.endsWith('_bn'));
      }
    }

    expect(EMAIL_TEMPLATES.map((template) => template.code).sort()).toStrictEqual(
      Object.keys(EMAIL_SUBJECTS).sort(),
    );
    for (const template of EMAIL_TEMPLATES) {
      expect(Object.keys(template)).not.toContain('dltTemplateId');
      expect(Object.keys(template)).not.toContain('header');
      expect(Object.keys(template)).not.toContain('entityId');
      expect(template.subject).toBe(EMAIL_SUBJECTS[template.code]);
      // R1-17: the confirmation e-mail has its own text and the drive name (its test is
      // confirmation-templates.unit.test.ts). R1-22: the edit notice e-mail also has its own
      // text (application-edit.unit.test.ts).
      if (template.code.startsWith('application_complete_')) continue;
      if (template.code.startsWith('application_edited_')) continue;
      // R1-105: 1 e-mail holds the English and the Bengali text (contact-request-templates).
      if (template.code.startsWith('contact_request_')) continue;
      // R1-45: the staff reset e-mail has no SMS template of the same purpose (TC-R1-45-01).
      if (template.code === 'otp_staff_password_reset_email') continue;
      // The body is the SMS text of the same purpose, with {{name}} and without ' - WBPRB'.
      const smsCode = template.code.slice(0, -'_email'.length) + '_sms';
      const smsText = SMS_TEXTS[smsCode] ?? '';
      const name = template.variables[0] ?? 'code';
      expect(template.text).toBe(smsText.split(VAR).join(`{{${name}}}`).split(' - WBPRB').join(''));
      const values = Object.fromEntries(template.variables.map((variable) => [variable, '482913']));
      const rendered = renderer.renderEmail(template.code, values);
      expect(rendered).toStrictEqual({
        subject: template.subject,
        text: template.text.split(`{{${name}}}`).join('482913'),
      });
    }
    expect(TEMPLATES).toStrictEqual({ sms: SMS_TEMPLATES, email: EMAIL_TEMPLATES });
  });

  it('TC-R1-06-01 (templates) each OTP text says the minutes of the default life', () => {
    const minutes = loadOtpConfig({ NODE_ENV: 'test', ...notifyTestEnv() }).otpTtlSeconds / 60;
    const otpTexts = [
      ...SMS_TEMPLATES.filter((template) => template.code.startsWith('otp_')),
      ...EMAIL_TEMPLATES.filter((template) => template.code.startsWith('otp_')),
    ];
    // R1-22 adds the SMS OTP and the e-mail OTP of application_edit (owner answer Q5 (b)).
    // R1-45 adds the e-mail template otp_staff_password_reset_email.
    // R1-105 adds the SMS OTP and the e-mail OTP of contact_request.
    expect(otpTexts).toHaveLength(11);
    for (const template of otpTexts) {
      expect(template.text, template.code).toContain(`It is valid for ${String(minutes)} minutes.`);
      expect(template.text, template.code).not.toContain('5 minutes');
    }
    expect(() => {
      validateTemplates(TEMPLATES);
    }).not.toThrow();
    // R1-17 adds 2 SMS and 2 e-mail templates (the confirmation of a complete application).
    // R1-22 adds 3 SMS (the OTP and the edit notice) and 3 e-mail templates (the OTP and the edit
    // notice); R1-45 adds 1 e-mail template (the staff password reset). R1-105 adds 9 SMS and
    // 5 e-mail templates (the staff change of contact details).
    expect(SMS_TEMPLATES).toHaveLength(19);
    expect(EMAIL_TEMPLATES).toHaveLength(16);
    const ids = Object.fromEntries(SMS_TEMPLATES.map((t) => [t.code, t.dltTemplateId]));
    expect(ids.account_registered_sms).toBe('1007000000000000014');
    expect(ids.account_security_notice_sms).toBe('1007000000000000015');
  });

  it('TC-R1-06-123 (templates) each OTP text gives the minutes of OTP_TTL_SECONDS', () => {
    const all = (registry: TemplateRegistry) => [...registry.sms, ...registry.email];
    const otpOf = (registry: TemplateRegistry) =>
      all(registry).filter((template) => template.code.startsWith('otp_'));
    const othersOf = (registry: TemplateRegistry) =>
      all(registry).filter((template) => !template.code.startsWith('otp_'));
    const defaults = new Map(otpOf(TEMPLATES).map((template) => [template.code, template.text]));
    // English is the only language of the OTP templates. The minutes are the whole minutes of the
    // life of a code (at least 1), so a text never gives more time than the code has.
    for (const [ttl, valid] of [
      [300, 'It is valid for 5 minutes.'],
      [600, 'It is valid for 10 minutes.'],
      [60, 'It is valid for 1 minute.'],
      [119, 'It is valid for 1 minute.'],
      [900, 'It is valid for 15 minutes.'],
    ] as const) {
      const registry = templatesFor(ttl);
      expect(() => {
        validateTemplates(registry);
      }).not.toThrow();
      const otp = otpOf(registry);
      // R1-22 adds the SMS OTP and the e-mail OTP of application_edit; R1-45 adds the e-mail OTP of
      // the staff reset; R1-105 adds the 2 OTP templates of contact_request.
      expect(otp).toHaveLength(11);
      for (const template of otp) {
        const text = defaults.get(template.code) ?? '';
        expect(template.text, `${template.code} ${String(ttl)}`).toBe(
          text.replace('It is valid for 10 minutes.', valid),
        );
      }
      expect(othersOf(registry)).toStrictEqual(othersOf(TEMPLATES));
    }
    expect(templatesFor(600)).toStrictEqual(TEMPLATES);
  });
});

// The 2 candidate reset templates of main before R1-45 (with the default life of 600 s).
const CANDIDATE_RESET_SMS = {
  code: 'otp_password_reset_sms',
  channel: 'sms',
  dltTemplateId: '1007000000000000012',
  header: 'WBPRBT',
  text: '{#var#} is your OTP for WBPRB password reset. It is valid for 10 minutes. Do not share it with anyone. - WBPRB',
  variables: ['code'],
};
const CANDIDATE_RESET_EMAIL = {
  code: 'otp_password_reset_email',
  channel: 'email',
  subject: 'WBPRB: your OTP for password reset',
  text: '{{code}} is your OTP for WBPRB password reset. It is valid for 10 minutes. Do not share it with anyone.',
  variables: ['code'],
};

describe('the staff password reset (R1-45)', () => {
  it('TC-R1-45-01 PURPOSES has staff_password_reset and PUBLIC_PURPOSES does not', () => {
    expect(PURPOSES).toContain('staff_password_reset');
    expect(PUBLIC_PURPOSES).not.toContain('staff_password_reset');
    expect([...PUBLIC_PURPOSES]).toStrictEqual(['registration', 'password_reset']);
  });

  it('TC-R1-45-01 the template otp_staff_password_reset_email', () => {
    for (const [ttl, valid] of [
      [600, 'It is valid for 10 minutes.'],
      [60, 'It is valid for 1 minute.'],
      [659, 'It is valid for 10 minutes.'],
    ] as const) {
      const registry = templatesFor(ttl);
      expect(() => {
        validateTemplates(registry);
      }).not.toThrow();
      const template = registry.email.find(
        (item) => item.code === 'otp_staff_password_reset_email',
      );
      expect(template, String(ttl)).toBeDefined();
      expect(template?.channel).toBe('email');
      expect(template?.variables).toStrictEqual(['code']);
      expect(template?.subject).toBe('WBPRB Console: your code for password reset');
      expect(template?.text).toContain('{{code}}');
      expect(template?.text).toContain(valid);
      expect(template?.text).not.toMatch(/https?:|www\./);
      expect(registry.sms.some((item) => item.code.includes('staff'))).toBe(false);
    }
    const sms = TEMPLATES.sms.find((item) => item.code === 'otp_password_reset_sms');
    const email = TEMPLATES.email.find((item) => item.code === 'otp_password_reset_email');
    expect(sms).toStrictEqual(CANDIDATE_RESET_SMS);
    expect(email).toStrictEqual(CANDIDATE_RESET_EMAIL);
  });
});
