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
  formatIndianTime,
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

const OTP_ID = '1207166005457296983';
const ACC_ID = '1207166005430640863';
const SUB_ID = '1207166005441553170';
const PWD_ID = '1207166005406234130';
const ALERT_ID = '1007000000000000015';
const END = new Date('2026-12-07T10:10:00.000Z');
const END_TEXT = '07/12/2026 15:40:00';
// The approved texts (R1-110), copied letter by letter.
const TEXTS = {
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
const SMS_TEXTS: Record<string, string> = {
  otp_registration_sms: TEXTS.WBPRB_OTP_VALIDATE,
  otp_password_reset_sms: TEXTS.WBPRB_OTP_VALIDATE,
  otp_contact_change_sms: TEXTS.WBPRB_OTP_VALIDATE,
  account_registered_sms: TEXTS.WBPRB_ACC_,
  account_password_changed_sms: TEXTS.WBPRB_newpwd,
  account_security_notice_sms: TEXTS.WBPRB_ACC_ALERT,
  // R1-17: the confirmation of a complete application.
  application_complete_sms_en: TEXTS.WBPRB_APPLSUB,
  application_complete_sms_bn: TEXTS.WBPRB_APPLSUB,
  // R1-22: the OTP before an edit and the notice of a saved edit.
  otp_application_edit_sms: TEXTS.WBPRB_OTP_VALIDATE,
  application_edited_sms_en: TEXTS.WBPRB_APPLSUB,
  application_edited_sms_bn: TEXTS.WBPRB_APPLSUB,
  // R1-105: the staff change of a lost mobile number or e-mail address.
  otp_contact_request_sms: TEXTS.WBPRB_OTP_VALIDATE,
  contact_request_warning_sms_en: TEXTS.WBPRB_ACC_ALERT,
  contact_request_done_sms_en: TEXTS.WBPRB_ACC_ALERT,
};
const SMS_IDS: Record<string, string> = {
  otp_registration_sms: OTP_ID,
  otp_password_reset_sms: OTP_ID,
  otp_contact_change_sms: OTP_ID,
  account_registered_sms: ACC_ID,
  account_password_changed_sms: PWD_ID,
  account_security_notice_sms: ALERT_ID,
  application_complete_sms_en: SUB_ID,
  application_complete_sms_bn: SUB_ID,
  otp_application_edit_sms: OTP_ID,
  application_edited_sms_en: SUB_ID,
  application_edited_sms_bn: SUB_ID,
  otp_contact_request_sms: OTP_ID,
  contact_request_warning_sms_en: ALERT_ID,
  contact_request_done_sms_en: ALERT_ID,
};
// The e-mail texts of the OTP and account templates that this test compares.
const EMAIL_TEXTS: Record<string, string> = {
  otp_registration_email:
    '{{code}} is your OTP for WBPRB registration. It is valid for 10 minutes. Do not share it with anyone.',
  otp_password_reset_email:
    '{{code}} is your OTP for WBPRB password reset. It is valid for 10 minutes. Do not share it with anyone.',
  otp_contact_change_email:
    '{{code}} is your OTP for a change of your WBPRB contact details. It is valid for 10 minutes. Do not share it with anyone.',
  otp_application_edit_email:
    '{{code}} is your OTP for a change of your WBPRB application. It is valid for 10 minutes. Do not share it with anyone.',
  otp_contact_request_email:
    '{{code}} is your OTP for a staff change of your WBPRB contact details. It is valid for 10 minutes. Do not share it with anyone.',
  account_registered_email:
    'Your WBPRB registration number is {{registrationNumber}}. Keep it for your login.',
  account_security_notice_email:
    'Your WBPRB password or contact details were changed. If you did not do this, contact the WBPRB helpdesk.',
};
const EMAIL_SUBJECTS: Record<string, string> = {
  otp_registration_email: 'WBPRB: your OTP for registration',
  otp_password_reset_email: 'WBPRB: your OTP for password reset',
  otp_contact_change_email: 'WBPRB: your OTP for a change of contact details',
  otp_application_edit_email: 'WBPRB: your OTP for a change of your application',
  account_registered_email: 'WBPRB: your registration number',
  account_security_notice_email: 'WBPRB: your account was changed',
  application_complete_email_en: 'WBPRB: application {{applicationNo}} is complete',
  application_complete_email_bn: 'WBPRB: application {{applicationNo}} is complete',
  application_edited_email_en: 'WBPRB: application {{applicationNo}} was changed',
  application_edited_email_bn: 'WBPRB: application {{applicationNo}} was changed',
  // R1-105: the staff change of contact details.
  otp_contact_request_email: 'WBPRB: your OTP for a staff change of contact details',
  contact_request_warning_email: 'WBPRB: a change of your contact details was requested',
  contact_request_message_email: 'WBPRB: confirm the change of your contact details',
  contact_request_message_wait_email: 'WBPRB: confirm the change of your contact details',
  contact_request_done_email: 'WBPRB: your contact details were changed',
  // R1-45: the staff password reset (its own test is TC-R1-45-01 below).
  otp_staff_password_reset_email: 'WBPRB Console: your code for password reset',
  // R1-108: the alerts to the super admins (their own test is TC-R1-108-119 below).
  staff_config_recorded_email: 'WBPRB: a configuration version was recorded',
  staff_config_published_email: 'WBPRB: a configuration version was published',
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
            { ...smsTemplate(code), dltTemplateId: '1207000000000000098' },
          ]),
        );
      },
      'duplicate_template',
      code,
    );

    // (k): 2 SMS templates with the same DLT ID and different texts.
    expectNotifyError(() => {
      validateTemplates(
        registryWith('account_registered_sms', (template) => {
          template.dltTemplateId = OTP_ID;
        }),
      );
    }, 'duplicate_dlt_template_id');

    // (l): a text with 3 {#var#} and 2 places.
    expectNotifyError(
      () => {
        validateTemplates(
          registryWith(code, (template) => {
            template.text = `${VAR} and ${VAR} and ${VAR} is your OTP.`;
          }),
        );
      },
      'template_variable_mismatch',
      code,
    );
  });

  it('TC-R1-05-40 renderSms fills only the variable', () => {
    const renderer = createTemplateRenderer({ entityId: ENTITY_ID });
    expect(renderer.renderSms('otp_registration_sms', { code: '482913' }, END)).toStrictEqual({
      text: otpText('482913', END_TEXT),
      dltTemplateId: OTP_ID,
      header: 'WBPRBR',
      entityId: '1001000000000000001',
      unicode: false,
      registered: true,
    });
  });

  it('TC-R1-05-43 a Bengali template keeps its bytes', async () => {
    const registry: TemplateRegistry = {
      sms: [
        ...TEMPLATES.sms,
        {
          code: 'test_bn_sms',
          channel: 'sms',
          approvedName: 'TEST_BN',
          dltTemplateId: '1007000000000000099',
          registered: false,
          header: 'WBPRBR',
          text: BN_TEXT,
          places: [{ from: 'variable', name: 'code' }],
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
      expect(template.header).toBe('WBPRBR');
      expect(template.text.split(VAR).length - 1).toBe(template.places.length);
      expect(template.text).toBe(SMS_TEXTS[template.code]);

      for (const value of ['7', 'a'.repeat(30)]) {
        const variables = Object.fromEntries(template.variables.map((name) => [name, value]));
        const message = renderer.renderSms(template.code, variables, END);
        const values = variableValues(template.text, message.text);
        expect(values, `${template.code} ${String(value.length)}`).toStrictEqual(
          template.places.map((place) => {
            if (place.from === 'variable') return value;
            return place.from === 'fixed' ? place.value : END_TEXT;
          }),
        );
        expect(message.dltTemplateId).toBe(template.dltTemplateId);
        expect(message.header).toBe('WBPRBR');
        expect(message.entityId).toBe(ENTITY_ID);
        // R1-110: each approved text is in English.
        expect(message.unicode).toBe(false);
      }
    }

    expect(EMAIL_TEMPLATES.map((template) => template.code).sort()).toStrictEqual(
      Object.keys(EMAIL_SUBJECTS).sort(),
    );
    const compared: string[] = [];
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
      // R1-105: the messages have their own text (contact-request-templates).
      if (template.code.startsWith('contact_request_')) continue;
      // R1-45: the staff reset e-mail has no SMS template of the same purpose (TC-R1-45-01).
      if (template.code === 'otp_staff_password_reset_email') continue;
      // R1-108: these 2 have 3 variables (TC-R1-108-119).
      if (template.code.startsWith('staff_config_')) continue;
      compared.push(template.code);
      const name = template.variables[0] ?? 'code';
      expect(template.text).toBe(EMAIL_TEXTS[template.code]);
      const values = Object.fromEntries(template.variables.map((variable) => [variable, '482913']));
      const rendered = renderer.renderEmail(template.code, values);
      expect(rendered).toStrictEqual({
        subject: template.subject,
        text: template.text.split(`{{${name}}}`).join('482913'),
      });
    }
    expect(compared.sort()).toStrictEqual(Object.keys(EMAIL_TEXTS).sort());
    expect(TEMPLATES).toStrictEqual({ sms: SMS_TEMPLATES, email: EMAIL_TEMPLATES });
  });

  it('TC-R1-06-01 (templates) each OTP e-mail text says the minutes of the default life', () => {
    const minutes = loadOtpConfig({ NODE_ENV: 'test', ...notifyTestEnv() }).otpTtlSeconds / 60;
    const otpTexts = EMAIL_TEMPLATES.filter((template) => template.code.startsWith('otp_'));
    // R1-22 adds the e-mail OTP of application_edit (owner answer Q5 (b)).
    // R1-45 adds the e-mail template otp_staff_password_reset_email.
    // R1-105 adds the e-mail OTP of contact_request.
    expect(otpTexts).toHaveLength(6);
    // R1-110: an OTP SMS has the end time of its job, not the minutes.
    const otpSms = SMS_TEMPLATES.filter((template) => template.code.startsWith('otp_'));
    expect(otpSms.map((template) => template.text)).toStrictEqual(
      Array.from({ length: 5 }, () => TEXTS.WBPRB_OTP_VALIDATE),
    );
    for (const template of otpTexts) {
      expect(template.text, template.code).toContain(`It is valid for ${String(minutes)} minutes.`);
      expect(template.text, template.code).not.toContain('5 minutes');
    }
    expect(() => {
      validateTemplates(TEMPLATES);
    }).not.toThrow();
    // R1-17 adds 2 SMS and 2 e-mail templates (the confirmation of a complete application).
    // R1-22 adds 3 SMS (the OTP and the edit notice) and 3 e-mail templates (the OTP and the edit
    // notice); R1-45 adds 1 e-mail template (the staff password reset). R1-105 adds 3 SMS and
    // 5 e-mail templates (the staff change of contact details). R1-110 adds 1 SMS template (the
    // password notice). R1-108 adds 2 e-mail templates (the alerts to the super admins).
    expect(SMS_TEMPLATES).toHaveLength(14);
    expect(EMAIL_TEMPLATES).toHaveLength(18);
    const ids = Object.fromEntries(SMS_TEMPLATES.map((t) => [t.code, t.dltTemplateId]));
    expect(ids.account_registered_sms).toBe(ACC_ID);
    expect(ids.account_security_notice_sms).toBe(ALERT_ID);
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
    // R1-110: the SMS templates are the same for each life of a code.
    expect(templatesFor(300).sms).toStrictEqual(TEMPLATES.sms);
  });
});

// The 2 candidate reset templates: the approved SMS text (R1-110), and the e-mail of main before
// R1-45 (with the default life of 600 s).
const CANDIDATE_RESET_SMS = {
  code: 'otp_password_reset_sms',
  channel: 'sms',
  approvedName: 'WBPRB_OTP_VALIDATE',
  dltTemplateId: OTP_ID,
  registered: true,
  header: 'WBPRBR',
  text: TEXTS.WBPRB_OTP_VALIDATE,
  places: [{ from: 'variable', name: 'code' }, { from: 'expiry' }],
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

describe('the alerts to the super admins (R1-108)', () => {
  it('TC-R1-108-119 (template) and TC-R1-108-120 (template) the subject and the text of each alert', () => {
    const renderer = createTemplateRenderer({ entityId: ENTITY_ID });
    const time = `${formatIndianTime(END)} IST`;
    expect(time).toBe('07/12/2026 15:40:00 IST');
    const variables = { driveCode: 'kp_cons_2027', version: '1', time };
    expect(renderer.renderEmail('staff_config_recorded_email', variables)).toStrictEqual({
      subject: 'WBPRB: a configuration version was recorded',
      text: 'Version 1 of the drive kp_cons_2027 was recorded on 07/12/2026 15:40:00 IST. You get this message because you are a super admin. If you do not know this change, open the version in the admin console and tell the technical team at once. Do not approve it.',
    });
    expect(renderer.renderEmail('staff_config_published_email', variables)).toStrictEqual({
      subject: 'WBPRB: a configuration version was published',
      text: 'Version 1 of the drive kp_cons_2027 was published on 07/12/2026 15:40:00 IST. Candidates see it now. You get this message because you are a super admin. If you do not know this change, tell the technical team at once.',
    });
    // E-mail only: a staff account has no mobile number.
    expect(SMS_TEMPLATES.filter((item) => item.code.startsWith('staff_'))).toEqual([]);
  });
});
