// The message templates and the DLT checks (design 18). Each SMS template has a DLT template ID
// of 19 digits and a header of 6 capital letters. A rendered text is the registered text with only
// the variables filled. All IDs and texts are fake until the DLT registration (open point O6). The
// OTP texts give the minutes of OTP_TTL_SECONDS, so the registered DLT text must give the same
// minutes as the setting.
import type { SmsMessage } from './adapters/types.js';
import { NotifyError } from './errors.js';
import type { Channel } from './recipient.js';

export interface SmsTemplate {
  code: string;
  channel: 'sms';
  dltTemplateId: string;
  header: string;
  // Each variable is {#var#}, in the order of `variables`.
  text: string;
  variables: readonly string[];
}

export interface EmailTemplate {
  code: string;
  channel: 'email';
  subject: string;
  // A variable is {{name}}.
  text: string;
  variables: readonly string[];
}

export interface TemplateRegistry {
  sms: readonly SmsTemplate[];
  email: readonly EmailTemplate[];
}

// R1-105 (planner decision P7): the address of the portal in a message. A DLT text is fixed, so the
// address is not a variable. The value is a placeholder until the DLT registration.
export const PORTAL_ADDRESS_TEXT = 'prb.wb.gov.in';

const SMS_VAR = '{#var#}';
const DLT_TEMPLATE_ID = /^[0-9]{19}$/;
const DLT_HEADER = /^[A-Z]{6}$/;
// A {{name}} place of an email template.
const EMAIL_VAR = /\{\{([^{}]*)\}\}/g;
const SMS_VALUE_MAX = 30;
const EMAIL_VALUE_MAX = 200;
// The characters that an SMS value must not have: the line breaks, { and }.
const SMS_FORBIDDEN = '\n\r\v\f\u0085\u2028\u2029{}';

// The default of OTP_TTL_SECONDS: the life of a code in the texts of TEMPLATES.
const DEFAULT_CODE_LIFE_SECONDS = 600;
const SECONDS_PER_MINUTE = 60;

// The sentences after the OTP text: the life of a code and the warning. The minutes are the whole
// minutes of OTP_TTL_SECONDS, at least 1, so a text never gives more time than the code has (owner
// review 2 M6). English is the only language of the OTP templates: "1 minute", else "<n> minutes".
function validText(otpTtlSeconds: number): string {
  const minutes = Math.max(1, Math.floor(otpTtlSeconds / SECONDS_PER_MINUTE));
  const unit = minutes === 1 ? 'minute' : 'minutes';
  return ` It is valid for ${String(minutes)} ${unit}. Do not share it with anyone.`;
}

function smsOtp(purpose: string, dltTemplateId: string, about: string, valid: string): SmsTemplate {
  return {
    code: `otp_${purpose}_sms`,
    channel: 'sms',
    dltTemplateId,
    header: 'WBPRBT',
    text: `${SMS_VAR} is your OTP for ${about}.${valid} - WBPRB`,
    variables: ['code'],
  };
}

function emailOtp(purpose: string, subject: string, about: string, valid: string): EmailTemplate {
  return {
    code: `otp_${purpose}_email`,
    channel: 'email',
    subject,
    text: `{{code}} is your OTP for ${about}.${valid}`,
    variables: ['code'],
  };
}

// R1-105: a message of a staff change of a lost mobile number or e-mail address. 2 SMS templates
// (English and Bengali) and 1 e-mail with the 2 texts. No text has a code, a request ID, a contact
// value or a link with data. The Bengali texts are drafts.
interface ContactRequestText {
  name: string;
  subject: string;
  en: (place: string) => string;
  bn: (place: string) => string;
  variables: readonly string[];
}

const CONFIRM_SUBJECT =
  'WBPRB: confirm the change of your contact details / যোগাযোগের তথ্য পরিবর্তন নিশ্চিত করুন';
const CONFIRM_SELECT_EN = 'select "I have a contact change request".';
const CONFIRM_SELECT_BN =
  '"আমার যোগাযোগ পরিবর্তনের অনুরোধ আছে" (I have a contact change request) নির্বাচন করুন।';

const CONTACT_REQUEST_TEXTS = {
  // To the old and the present contacts, when a member of the staff makes the request.
  warning: {
    name: 'warning',
    subject:
      'WBPRB: a change of your contact details was requested / যোগাযোগের তথ্য পরিবর্তনের অনুরোধ',
    en: () =>
      'A change of your WBPRB contact details was requested. If it was not you, log in and select "This was not me", or contact the WBPRB helpdesk.',
    bn: () =>
      'আপনার WBPRB যোগাযোগের তথ্য পরিবর্তনের অনুরোধ করা হয়েছে। আপনি এটি না করে থাকলে, লগ ইন করে "এটি আমি করিনি" (This was not me) নির্বাচন করুন, অথবা WBPRB হেল্পডেস্কে যোগাযোগ করুন।',
    variables: [],
  },
  // To the candidate: how to confirm the change.
  message: {
    name: 'message',
    subject: CONFIRM_SUBJECT,
    en: () =>
      `To confirm the change of your WBPRB contact details, open ${PORTAL_ADDRESS_TEXT} and ${CONFIRM_SELECT_EN}`,
    bn: () =>
      `আপনার WBPRB যোগাযোগের তথ্য পরিবর্তন নিশ্চিত করতে ${PORTAL_ADDRESS_TEXT} খুলুন এবং ${CONFIRM_SELECT_BN}`,
    variables: [],
  },
  // The same, for a request that waits 24 hours: with the time of the first possible change.
  messageWait: {
    name: 'message_wait',
    subject: CONFIRM_SUBJECT,
    en: (place) =>
      `To confirm the change of your WBPRB contact details, open ${PORTAL_ADDRESS_TEXT} from ${place} and ${CONFIRM_SELECT_EN}`,
    bn: (place) =>
      `আপনার WBPRB যোগাযোগের তথ্য পরিবর্তন নিশ্চিত করতে ${place} থেকে ${PORTAL_ADDRESS_TEXT} খুলুন এবং ${CONFIRM_SELECT_BN}`,
    variables: ['completableFrom'],
  },
  // To the old and the new contacts, after the change.
  done: {
    name: 'done',
    subject: 'WBPRB: your contact details were changed / যোগাযোগের তথ্য পরিবর্তন করা হয়েছে',
    en: () =>
      'Your WBPRB contact details were changed. If it was not you, contact the WBPRB helpdesk.',
    bn: () =>
      'আপনার WBPRB যোগাযোগের তথ্য পরিবর্তন করা হয়েছে। আপনি এটি না করে থাকলে, WBPRB হেল্পডেস্কে যোগাযোগ করুন।',
    variables: [],
  },
} satisfies Record<string, ContactRequestText>;

function contactRequestSms(
  text: ContactRequestText,
  enDltTemplateId: string,
  bnDltTemplateId: string,
): SmsTemplate[] {
  const template = (language: 'en' | 'bn', dltTemplateId: string): SmsTemplate => ({
    code: `contact_request_${text.name}_sms_${language}`,
    channel: 'sms',
    dltTemplateId,
    header: 'WBPRBT',
    text: `${text[language](SMS_VAR)} - WBPRB`,
    variables: text.variables,
  });
  return [template('en', enDltTemplateId), template('bn', bnDltTemplateId)];
}

function contactRequestEmail(text: ContactRequestText): EmailTemplate {
  const place = '{{completableFrom}}';
  return {
    code: `contact_request_${text.name}_email`,
    channel: 'email',
    subject: text.subject,
    text: `${text.en(place)}\n\n${text.bn(place)}`,
    variables: text.variables,
  };
}

// The SMS templates that are not OTP templates. Their text does not depend on a setting.
const SMS_NOTICES: readonly SmsTemplate[] = [
  {
    code: 'account_registered_sms',
    channel: 'sms',
    dltTemplateId: '1007000000000000014',
    header: 'WBPRBT',
    text: `Your WBPRB registration number is ${SMS_VAR}. Keep it for your login. - WBPRB`,
    variables: ['registrationNumber'],
  },
  {
    code: 'account_security_notice_sms',
    channel: 'sms',
    dltTemplateId: '1007000000000000015',
    header: 'WBPRBT',
    text: 'Your WBPRB password or contact details were changed. If you did not do this, contact the WBPRB helpdesk. - WBPRB',
    variables: [],
  },
  // R1-17 (lead decision L3): the confirmation of a complete application. The only variable is
  // the application number (no drive name: the DLT limit of a variable is 30 characters).
  {
    code: 'application_complete_sms_en',
    channel: 'sms',
    dltTemplateId: '1007000000000000016',
    header: 'WBPRBT',
    text: `Your application ${SMS_VAR} is complete. Download the application form from the WBPRB portal. - WBPRB`,
    variables: ['applicationNo'],
  },
  {
    code: 'application_complete_sms_bn',
    channel: 'sms',
    dltTemplateId: '1007000000000000017',
    header: 'WBPRBT',
    text: `আপনার আবেদন ${SMS_VAR} সম্পূর্ণ হয়েছে। WBPRB পোর্টাল থেকে আবেদনপত্র ডাউনলোড করুন। - WBPRB`,
    variables: ['applicationNo'],
  },
  // R1-22 (item plan P19): the notice of a saved edit of an application. The only variable is the
  // application number: the text holds no changed value. The Bengali text is a draft.
  {
    code: 'application_edited_sms_en',
    channel: 'sms',
    dltTemplateId: '1007000000000000019',
    header: 'WBPRBT',
    text: `Your application ${SMS_VAR} was changed. Log in to the WBPRB portal to download the new application form. - WBPRB`,
    variables: ['applicationNo'],
  },
  {
    code: 'application_edited_sms_bn',
    channel: 'sms',
    dltTemplateId: '1007000000000000020',
    header: 'WBPRBT',
    text: `আপনার আবেদন ${SMS_VAR} পরিবর্তন করা হয়েছে। নতুন আবেদনপত্র ডাউনলোড করতে WBPRB পোর্টালে লগ ইন করুন। - WBPRB`,
    variables: ['applicationNo'],
  },
  ...contactRequestSms(CONTACT_REQUEST_TEXTS.warning, '1007000000000000022', '1007000000000000023'),
  ...contactRequestSms(CONTACT_REQUEST_TEXTS.message, '1007000000000000024', '1007000000000000025'),
  ...contactRequestSms(
    CONTACT_REQUEST_TEXTS.messageWait,
    '1007000000000000026',
    '1007000000000000027',
  ),
  ...contactRequestSms(CONTACT_REQUEST_TEXTS.done, '1007000000000000028', '1007000000000000029'),
];

// The e-mail templates that are not OTP templates.
const EMAIL_NOTICES: readonly EmailTemplate[] = [
  {
    code: 'account_registered_email',
    channel: 'email',
    subject: 'WBPRB: your registration number',
    text: 'Your WBPRB registration number is {{registrationNumber}}. Keep it for your login.',
    variables: ['registrationNumber'],
  },
  {
    code: 'account_security_notice_email',
    channel: 'email',
    subject: 'WBPRB: your account was changed',
    text: 'Your WBPRB password or contact details were changed. If you did not do this, contact the WBPRB helpdesk.',
    variables: [],
  },
  // R1-17 (lead decision L3): the confirmation of a complete application. No candidate name.
  {
    code: 'application_complete_email_en',
    channel: 'email',
    subject: 'WBPRB: application {{applicationNo}} is complete',
    text: 'Your application {{applicationNo}} for {{driveName}} is complete. Log in to the WBPRB portal to download the application form.',
    variables: ['applicationNo', 'driveName'],
  },
  {
    code: 'application_complete_email_bn',
    channel: 'email',
    subject: 'WBPRB: আবেদন {{applicationNo}} সম্পূর্ণ হয়েছে',
    text: '{{driveName}}-এর জন্য আপনার আবেদন {{applicationNo}} সম্পূর্ণ হয়েছে। আবেদনপত্র ডাউনলোড করতে WBPRB পোর্টালে লগ ইন করুন।',
    variables: ['applicationNo', 'driveName'],
  },
  // R1-22 (item plan P19): the notice of a saved edit. The Bengali text is a draft.
  {
    code: 'application_edited_email_en',
    channel: 'email',
    subject: 'WBPRB: application {{applicationNo}} was changed',
    text: 'Your application {{applicationNo}} was changed. Log in to the WBPRB portal to download the new application form.',
    variables: ['applicationNo'],
  },
  {
    code: 'application_edited_email_bn',
    channel: 'email',
    subject: 'WBPRB: আবেদন {{applicationNo}} পরিবর্তন করা হয়েছে',
    text: 'আপনার আবেদন {{applicationNo}} পরিবর্তন করা হয়েছে। নতুন আবেদনপত্র ডাউনলোড করতে WBPRB পোর্টালে লগ ইন করুন।',
    variables: ['applicationNo'],
  },
  ...Object.values(CONTACT_REQUEST_TEXTS).map(contactRequestEmail),
];

// The registry with the OTP texts for the life of a code OTP_TTL_SECONDS (owner review 2 M6). The
// notification worker makes its registry with the OTP_TTL_SECONDS of its settings.
export function templatesFor(otpTtlSeconds: number): TemplateRegistry {
  const valid = validText(otpTtlSeconds);
  return Object.freeze({
    sms: Object.freeze([
      smsOtp('registration', '1007000000000000011', 'WBPRB registration', valid),
      smsOtp('password_reset', '1007000000000000012', 'WBPRB password reset', valid),
      smsOtp(
        'contact_change',
        '1007000000000000013',
        'a change of your WBPRB contact details',
        valid,
      ),
      // R1-22 (item plan P16, owner answer Q5 (b)): 1 SMS OTP and 1 e-mail OTP, both necessary.
      smsOtp(
        'application_edit',
        '1007000000000000018',
        'a change of your WBPRB application',
        valid,
      ),
      // R1-105: the 2 codes of a staff change of contact details, both necessary.
      smsOtp(
        'contact_request',
        '1007000000000000021',
        'a staff change of your WBPRB contact details',
        valid,
      ),
      ...SMS_NOTICES,
    ]),
    email: Object.freeze([
      emailOtp('registration', 'WBPRB: your OTP for registration', 'WBPRB registration', valid),
      emailOtp(
        'password_reset',
        'WBPRB: your OTP for password reset',
        'WBPRB password reset',
        valid,
      ),
      emailOtp(
        'contact_change',
        'WBPRB: your OTP for a change of contact details',
        'a change of your WBPRB contact details',
        valid,
      ),
      // R1-45: the staff password reset of the admin console. E-mail only, no SMS template.
      emailOtp(
        'staff_password_reset',
        'WBPRB Console: your code for password reset',
        'your WBPRB Console password reset',
        valid,
      ),
      emailOtp(
        'application_edit',
        'WBPRB: your OTP for a change of your application',
        'a change of your WBPRB application',
        valid,
      ),
      emailOtp(
        'contact_request',
        'WBPRB: your OTP for a staff change of contact details',
        'a staff change of your WBPRB contact details',
        valid,
      ),
      ...EMAIL_NOTICES,
    ]),
  });
}

// The registry with the default OTP_TTL_SECONDS (the texts say 10 minutes).
export const TEMPLATES: TemplateRegistry = templatesFor(DEFAULT_CODE_LIFE_SECONDS);
export const SMS_TEMPLATES: readonly SmsTemplate[] = TEMPLATES.sms;
export const EMAIL_TEMPLATES: readonly EmailTemplate[] = TEMPLATES.email;

function hasDuplicate(names: readonly string[]): boolean {
  return new Set(names).size !== names.length;
}

// The names of the {{name}} places of an email text, in order.
function emailPlaces(text: string): string[] {
  return Array.from(text.matchAll(EMAIL_VAR), (match) => match[1] ?? '');
}

function validateSmsTemplate(template: SmsTemplate): void {
  const id: unknown = template.dltTemplateId;
  if (typeof id !== 'string' || id === '') {
    throw new NotifyError('template_without_dlt_id', template.code);
  }
  if (!DLT_TEMPLATE_ID.test(id)) throw new NotifyError('invalid_dlt_template_id', template.code);
  const header: unknown = template.header;
  if (typeof header !== 'string' || !DLT_HEADER.test(header)) {
    throw new NotifyError('invalid_dlt_header', template.code);
  }
  const places = template.text.split(SMS_VAR).length - 1;
  if (places !== template.variables.length || hasDuplicate(template.variables)) {
    throw new NotifyError('template_variable_mismatch', template.code);
  }
}

function validateEmailTemplate(template: EmailTemplate): void {
  const places = new Set([...emailPlaces(template.subject), ...emailPlaces(template.text)]);
  const variables = new Set(template.variables);
  const match =
    !hasDuplicate(template.variables) &&
    template.variables.every((name) => places.has(name)) &&
    [...places].every((name) => variables.has(name));
  if (!match) throw new NotifyError('template_variable_mismatch', template.code);
}

// Check the registry. Throws NotifyError with the code of the first template that is not valid.
export function validateTemplates(registry: TemplateRegistry): void {
  for (const template of registry.sms) validateSmsTemplate(template);
  for (const template of registry.email) validateEmailTemplate(template);
  const codes = new Set<string>();
  for (const template of [...registry.sms, ...registry.email]) {
    if (codes.has(template.code)) throw new NotifyError('duplicate_template', template.code);
    codes.add(template.code);
  }
  const ids = new Set<string>();
  for (const template of registry.sms) {
    if (ids.has(template.dltTemplateId)) {
      throw new NotifyError('duplicate_dlt_template_id', template.code);
    }
    ids.add(template.dltTemplateId);
  }
}

function findTemplate(
  registry: TemplateRegistry,
  templateCode: string,
): SmsTemplate | EmailTemplate | undefined {
  return (
    registry.sms.find((template) => template.code === templateCode) ??
    registry.email.find((template) => template.code === templateCode)
  );
}

// The count of code points of a text.
function codePoints(value: string): number {
  return Array.from(value).length;
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit < 0x20 || (unit >= 0x7f && unit <= 0x9f)) return true;
  }
  return false;
}

// The rule of a variable value. SMS: 1 to 30 characters, no line break, no { and no }. Email: 1
// to 200 characters with no control character.
function validValue(channel: Channel, value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const length = codePoints(value);
  if (channel === 'sms') {
    let forbidden = false;
    for (const character of SMS_FORBIDDEN) forbidden ||= value.includes(character);
    return length >= 1 && length <= SMS_VALUE_MAX && !forbidden;
  }
  return length >= 1 && length <= EMAIL_VALUE_MAX && !hasControlCharacter(value);
}

// Check that a template of the registry can send these variables on this channel. Throws
// NotifyError. The error never holds a value of the caller.
export function checkTemplateUse(
  registry: TemplateRegistry,
  templateCode: string,
  channel: Channel,
  variables: Record<string, unknown>,
): void {
  const template = findTemplate(registry, templateCode);
  if (template === undefined) throw new NotifyError('unknown_template');
  if (template.channel !== channel) {
    throw new NotifyError('template_channel_mismatch', template.code);
  }
  for (const name of template.variables) {
    if (!Object.hasOwn(variables, name)) {
      throw new NotifyError('missing_template_variable', template.code);
    }
  }
  for (const [name, value] of Object.entries(variables)) {
    if (!template.variables.includes(name)) {
      throw new NotifyError('unknown_template_variable', template.code);
    }
    if (!validValue(channel, value)) {
      throw new NotifyError('invalid_template_variable', template.code);
    }
  }
}

// True when the text has a code point above U+007F.
function isUnicode(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 0x7f) return true;
  }
  return false;
}

export interface TemplateRenderer {
  renderSms(templateCode: string, variables: Record<string, string>): Omit<SmsMessage, 'to'>;
  renderEmail(
    templateCode: string,
    variables: Record<string, string>,
  ): { subject: string; text: string };
}

// The renderer of a registry. It checks the registry at the start. It replaces only the variable
// places and does not normalize the text.
export function createTemplateRenderer(options: {
  registry?: TemplateRegistry;
  entityId: string;
}): TemplateRenderer {
  const registry = options.registry ?? TEMPLATES;
  validateTemplates(registry);
  const sms = new Map(registry.sms.map((template) => [template.code, template]));
  const email = new Map(registry.email.map((template) => [template.code, template]));
  // 1 pass over the text: a value that has the form of a place stays as it is.
  const fillEmail = (text: string, variables: Record<string, string>): string =>
    text.replace(EMAIL_VAR, (_place, name: string) => variables[name] ?? '');

  return {
    renderSms(templateCode, variables) {
      checkTemplateUse(registry, templateCode, 'sms', variables);
      const template = sms.get(templateCode);
      if (template === undefined) throw new NotifyError('unknown_template');
      const parts = template.text.split(SMS_VAR);
      let text = parts[0] ?? '';
      template.variables.forEach((name, i) => {
        text += `${variables[name] ?? ''}${parts[i + 1] ?? ''}`;
      });
      return {
        text,
        dltTemplateId: template.dltTemplateId,
        header: template.header,
        entityId: options.entityId,
        unicode: isUnicode(text),
      };
    },
    renderEmail(templateCode, variables) {
      checkTemplateUse(registry, templateCode, 'email', variables);
      const template = email.get(templateCode);
      if (template === undefined) throw new NotifyError('unknown_template');
      return {
        subject: fillEmail(template.subject, variables),
        text: fillEmail(template.text, variables),
      };
    },
  };
}
