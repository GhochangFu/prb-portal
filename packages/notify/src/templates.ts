// The message templates and the DLT checks (design 18). Each SMS template points to 1 of the
// approved texts of the Board: its text, its DLT template ID and its header. The texts are the
// approved texts: never change a character. A rendered text is the approved text with only the places
// filled. A text that waits for approval has `registered` false and a placeholder ID.
import type { SmsMessage } from './adapters/types.js';
import { NotifyError } from './errors.js';
import type { Channel } from './recipient.js';

export interface ApprovedSmsText {
  name: string; // the name of the approved text, for example 'WBPRB_OTP_VALIDATE'
  dltTemplateId: string; // 19 digits. Prefix '1007': a placeholder, only with registered false
  registered: boolean;
  header: string;
  text: string; // each place is {#var#}
}

// 1 place of an SMS text, in the order of the {#var#} places.
export type SmsPlace =
  | { from: 'variable'; name: string } // a variable of the caller
  | { from: 'fixed'; value: string } // a fixed value of the template: 1 to 30 characters
  | { from: 'expiry' }; // the end time of the job

export interface SmsTemplate {
  code: string;
  channel: 'sms';
  approvedName: string;
  dltTemplateId: string;
  registered: boolean;
  header: string;
  text: string;
  places: readonly SmsPlace[];
  // The list of the caller: the names of the 'variable' places.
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

const SMS_VAR = '{#var#}';
const DLT_TEMPLATE_ID = /^[0-9]{19}$/;
const DLT_HEADER = /^[A-Z]{6}$/;
// The prefix of an ID that is not from the DLT registration.
const PLACEHOLDER_PREFIX = '1007';
// A {{name}} place of an email template.
const EMAIL_VAR = /\{\{([^{}]*)\}\}/g;
const SMS_VALUE_MAX = 30;
const EMAIL_VALUE_MAX = 200;
// The characters that an SMS value must not have: the line breaks, { and }.
const SMS_FORBIDDEN = '\n\r\v\f\u0085\u2028\u2029{}';

// The default of OTP_TTL_SECONDS: the life of a code in the texts of TEMPLATES.
const DEFAULT_CODE_LIFE_SECONDS = 600;
const SECONDS_PER_MINUTE = 60;
// Indian time is UTC + 05:30, with no summer time.
const INDIAN_OFFSET_MS = 330 * SECONDS_PER_MINUTE * 1000;

// The sentences after the text of an OTP e-mail: the life of a code and the warning. The minutes
// are the whole minutes of OTP_TTL_SECONDS, at least 1, so a text never gives more time than the
// code has (owner review 2 M6). English is the only language of the OTP templates: "1 minute", else
// "<n> minutes".
function validText(otpTtlSeconds: number): string {
  const minutes = Math.max(1, Math.floor(otpTtlSeconds / SECONDS_PER_MINUTE));
  const unit = minutes === 1 ? 'minute' : 'minutes';
  return ` It is valid for ${String(minutes)} ${unit}. Do not share it with anyone.`;
}

const APPROVED_HEADER = 'WBPRBR';

// The approved texts, letter by letter. Not exported from index.ts.
export const APPROVED_SMS_TEXTS = {
  otpValidate: {
    name: 'WBPRB_OTP_VALIDATE',
    dltTemplateId: '1207166005457296983',
    registered: true,
    header: APPROVED_HEADER,
    text: 'Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is {#var#} valid upto {#var#}. Please do not share it with anyone. WBPRBR',
  },
  accountCreated: {
    name: 'WBPRB_ACC_',
    dltTemplateId: '1207166005430640863',
    registered: true,
    header: APPROVED_HEADER,
    text: 'Your account creation is successful. UID: {#var#}, PWD: {#var#} for West Bengal Police Recruitment Board. Thank you.',
  },
  applicationSubmitted: {
    name: 'WBPRB_APPLSUB',
    dltTemplateId: '1207166005441553170',
    registered: true,
    header: APPROVED_HEADER,
    text: 'Your Application form Sl.No - {#var#} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB',
  },
  newPassword: {
    name: 'WBPRB_newpwd',
    dltTemplateId: '1207166005406234130',
    registered: true,
    header: APPROVED_HEADER,
    text: 'Your new password for the UID : {#var#} is {#var#} for West Bengal Police Recruitment Board. Thank you.',
  },
  // It waits for approval: the ID is a placeholder.
  accountAlert: {
    name: 'WBPRB_ACC_ALERT',
    dltTemplateId: '1007000000000000015',
    registered: false,
    header: APPROVED_HEADER,
    text: 'A change of your {#var#} for West Bengal Police Recruitment Board was {#var#}. If it was not you, contact the WBPRB helpdesk at once. WBPRB',
  },
} satisfies Record<string, ApprovedSmsText>;

function variable(name: string): SmsPlace {
  return { from: 'variable', name };
}

function fixed(value: string): SmsPlace {
  return { from: 'fixed', value };
}

function smsTemplate(
  code: string,
  approved: ApprovedSmsText,
  places: readonly SmsPlace[],
): SmsTemplate {
  return {
    code,
    channel: 'sms',
    approvedName: approved.name,
    dltTemplateId: approved.dltTemplateId,
    registered: approved.registered,
    header: approved.header,
    text: approved.text,
    places,
    variables: variableNames(places),
  };
}

// The SMS templates. No text depends on a setting: an OTP has the end time of its job.
const SMS: readonly SmsTemplate[] = Object.freeze([
  // R1-22 (item plan P16, owner answer Q5 (b)): application_edit has 1 SMS OTP and 1 e-mail OTP,
  // both necessary. R1-105: contact_request has the 2 codes of a staff change of contact details.
  ...[
    'registration',
    'password_reset',
    'contact_change',
    'application_edit',
    'contact_request',
  ].map((purpose) =>
    smsTemplate(`otp_${purpose}_sms`, APPROVED_SMS_TEXTS.otpValidate, [
      variable('code'),
      { from: 'expiry' },
    ]),
  ),
  // No message has a password: the place of the password has a fixed value.
  smsTemplate('account_registered_sms', APPROVED_SMS_TEXTS.accountCreated, [
    variable('registrationNumber'),
    fixed('as chosen by you'),
  ]),
  smsTemplate('account_password_changed_sms', APPROVED_SMS_TEXTS.newPassword, [
    variable('registrationNumber'),
    fixed('now active'),
  ]),
  smsTemplate('account_security_notice_sms', APPROVED_SMS_TEXTS.accountAlert, [
    fixed('contact details'),
    fixed('completed'),
  ]),
  // R1-17 (lead decision L3) and R1-22 (item plan P19): the confirmation of a complete application
  // and the notice of a saved edit. The _bn codes give the English text (R1-110): they stay only
  // for the jobs of the queue.
  ...[
    'application_complete_sms_en',
    'application_complete_sms_bn',
    'application_edited_sms_en',
    'application_edited_sms_bn',
  ].map((code) =>
    smsTemplate(code, APPROVED_SMS_TEXTS.applicationSubmitted, [variable('applicationNo')]),
  ),
  // R1-105: the warning and the final notice of a staff change of contact details.
  smsTemplate('contact_request_warning_sms_en', APPROVED_SMS_TEXTS.accountAlert, [
    fixed('contact details'),
    fixed('requested'),
  ]),
  smsTemplate('contact_request_done_sms_en', APPROVED_SMS_TEXTS.accountAlert, [
    fixed('contact details'),
    fixed('completed'),
  ]),
]);

function emailOtp(purpose: string, subject: string, about: string, valid: string): EmailTemplate {
  return {
    code: `otp_${purpose}_email`,
    channel: 'email',
    subject,
    text: `{{code}} is your OTP for ${about}.${valid}`,
    variables: ['code'],
  };
}

// R1-105: a message of a staff change of a lost mobile number or e-mail address, in English only
// (owner decision of 2026-12-23). No text has a code, a request ID, a contact value or a link with
// data. The warning and the final notice go also by SMS, with an approved text. The message to the
// candidate has the address of the portal, so it goes only by e-mail (owner answer Q13).
interface ContactRequestText {
  name: string;
  subject: string;
  text: string; // a variable is {{name}}
  variables: readonly string[];
}

const CONFIRM_SUBJECT = 'WBPRB: confirm the change of your contact details';
const CONFIRM_SELECT = 'select "I have a contact change request".';

const CONTACT_REQUEST_TEXTS = {
  // To the old and the present contacts, when a member of the staff makes the request.
  warning: {
    name: 'warning',
    subject: 'WBPRB: a change of your contact details was requested',
    text: 'A change of your WBPRB contact details was requested. If it was not you, log in and select "This was not me", or contact the WBPRB helpdesk.',
    variables: [],
  },
  // To the candidate: how to confirm the change.
  message: {
    name: 'message',
    subject: CONFIRM_SUBJECT,
    text: `To confirm the change of your WBPRB contact details, open {{portalAddress}} and ${CONFIRM_SELECT}`,
    variables: ['portalAddress'],
  },
  // The same, for a request that waits 24 hours: with the time of the first possible change.
  messageWait: {
    name: 'message_wait',
    subject: CONFIRM_SUBJECT,
    text: `To confirm the change of your WBPRB contact details, open {{portalAddress}} from {{completableFrom}} and ${CONFIRM_SELECT}`,
    variables: ['portalAddress', 'completableFrom'],
  },
  // To the old and the new contacts, after the change.
  done: {
    name: 'done',
    subject: 'WBPRB: your contact details were changed',
    text: 'Your WBPRB contact details were changed. If it was not you, contact the WBPRB helpdesk.',
    variables: [],
  },
} satisfies Record<string, ContactRequestText>;

function contactRequestEmail(text: ContactRequestText): EmailTemplate {
  return {
    code: `contact_request_${text.name}_email`,
    channel: 'email',
    subject: text.subject,
    text: text.text,
    variables: text.variables,
  };
}

// The 2 e-mails of an application. The _bn codes have the same English text (R1-110): they stay
// only for the jobs of the queue.
const APPLICATION_COMPLETE_EMAIL = {
  channel: 'email',
  subject: 'WBPRB: application {{applicationNo}} is complete',
  text: 'Your application {{applicationNo}} for {{driveName}} is complete. Log in to the WBPRB portal to download the application form.',
  variables: ['applicationNo', 'driveName'],
} as const;
const APPLICATION_EDITED_EMAIL = {
  channel: 'email',
  subject: 'WBPRB: application {{applicationNo}} was changed',
  text: 'Your application {{applicationNo}} was changed. Log in to the WBPRB portal to download the new application form.',
  variables: ['applicationNo'],
} as const;

// The same parts of the 2 alerts to the super admins (R1-108).
const CONFIG_VERSION = 'Version {{version}} of the drive {{driveCode}}';
const CONFIG_ALERT_REASON =
  'You get this message because you are a super admin. If you do not know this change';
const CONFIG_ALERT_VARIABLES = ['driveCode', 'version', 'time'] as const;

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
  { code: 'application_complete_email_en', ...APPLICATION_COMPLETE_EMAIL },
  { code: 'application_complete_email_bn', ...APPLICATION_COMPLETE_EMAIL },
  // R1-22 (item plan P19): the notice of a saved edit.
  { code: 'application_edited_email_en', ...APPLICATION_EDITED_EMAIL },
  { code: 'application_edited_email_bn', ...APPLICATION_EDITED_EMAIL },
  ...Object.values(CONTACT_REQUEST_TEXTS).map(contactRequestEmail),
  // R1-108 (owner answer Q8): the alerts to the super admins. No name, no reason and no link.
  {
    code: 'staff_config_recorded_email',
    channel: 'email',
    subject: 'WBPRB: a configuration version was recorded',
    text: `${CONFIG_VERSION} was recorded on {{time}}. ${CONFIG_ALERT_REASON}, open the version in the admin console and tell the technical team at once. Do not approve it.`,
    variables: CONFIG_ALERT_VARIABLES,
  },
  {
    code: 'staff_config_published_email',
    channel: 'email',
    subject: 'WBPRB: a configuration version was published',
    text: `${CONFIG_VERSION} was published on {{time}}. Candidates see it now. ${CONFIG_ALERT_REASON}, tell the technical team at once.`,
    variables: CONFIG_ALERT_VARIABLES,
  },
];

// The registry with the OTP e-mail texts for the life of a code OTP_TTL_SECONDS (owner review 2
// M6). The SMS templates are the same for each life. The notification worker makes its registry
// with the OTP_TTL_SECONDS of its settings.
export function templatesFor(otpTtlSeconds: number): TemplateRegistry {
  const valid = validText(otpTtlSeconds);
  return Object.freeze({
    sms: SMS,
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

// The registry with the default OTP_TTL_SECONDS (the e-mail texts say 10 minutes).
export const TEMPLATES: TemplateRegistry = templatesFor(DEFAULT_CODE_LIFE_SECONDS);
export const SMS_TEMPLATES: readonly SmsTemplate[] = TEMPLATES.sms;
export const EMAIL_TEMPLATES: readonly EmailTemplate[] = TEMPLATES.email;

// The codes of the SMS templates with registered false, in the order of the registry.
export function unregisteredSmsCodes(registry: TemplateRegistry): string[] {
  return registry.sms.filter((template) => !template.registered).map((template) => template.code);
}

// The names of the 'variable' places, in order.
function variableNames(places: readonly SmsPlace[]): string[] {
  return places.flatMap((place) => (place.from === 'variable' ? [place.name] : []));
}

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
  const registered: unknown = template.registered;
  if (typeof registered !== 'boolean' || registered === id.startsWith(PLACEHOLDER_PREFIX)) {
    throw new NotifyError('dlt_registration_mismatch', template.code);
  }
  const count = template.text.split(SMS_VAR).length - 1;
  const names = variableNames(template.places);
  if (
    count !== template.places.length ||
    names.length !== template.variables.length ||
    names.some((name) => !template.variables.includes(name)) ||
    hasDuplicate(names)
  ) {
    throw new NotifyError('template_variable_mismatch', template.code);
  }
  for (const place of template.places) {
    if (place.from === 'fixed' && !validValue('sms', place.value)) {
      throw new NotifyError('invalid_template_fixed_value', template.code);
    }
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
  // More than 1 code can have the same DLT template ID, but only for the same registered text.
  const first = new Map<string, SmsTemplate>();
  for (const template of registry.sms) {
    const other = first.get(template.dltTemplateId);
    if (other === undefined) {
      first.set(template.dltTemplateId, template);
    } else if (
      other.header !== template.header ||
      other.text !== template.text ||
      other.registered !== template.registered
    ) {
      throw new NotifyError('duplicate_dlt_template_id', template.code);
    }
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

// 'dd/MM/yyyy HH:mm:ss' in Indian time, with the part of a second cut off. It uses only UTC fields,
// so the time zone of the process has no effect.
export function formatIndianTime(date: Date): string {
  const local = new Date(date.getTime() + INDIAN_OFFSET_MS);
  const two = (value: number): string => String(value).padStart(2, '0');
  const day = [two(local.getUTCDate()), two(local.getUTCMonth() + 1), local.getUTCFullYear()];
  const time = [local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds()].map(two);
  return `${day.join('/')} ${time.join(':')}`;
}

export interface TemplateRenderer {
  // expiresAt: the end time of the job. A template with the place 'expiry' needs it.
  renderSms(
    templateCode: string,
    variables: Record<string, string>,
    expiresAt?: Date | null,
  ): Omit<SmsMessage, 'to'>;
  renderEmail(
    templateCode: string,
    variables: Record<string, string>,
  ): { subject: string; text: string };
}

// The value of 1 place of an SMS text.
function placeValue(
  templateCode: string,
  place: SmsPlace,
  variables: Record<string, string>,
  expiresAt: Date | null | undefined,
): string {
  switch (place.from) {
    case 'variable':
      return variables[place.name] ?? '';
    case 'fixed':
      return place.value;
    case 'expiry':
      if (expiresAt === undefined || expiresAt === null) {
        throw new NotifyError('missing_expiry_time', templateCode);
      }
      return formatIndianTime(expiresAt);
  }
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
    renderSms(templateCode, variables, expiresAt) {
      checkTemplateUse(registry, templateCode, 'sms', variables);
      const template = sms.get(templateCode);
      if (template === undefined) throw new NotifyError('unknown_template');
      const parts = template.text.split(SMS_VAR);
      let text = parts[0] ?? '';
      template.places.forEach((place, i) => {
        text += `${placeValue(template.code, place, variables, expiresAt)}${parts[i + 1] ?? ''}`;
      });
      return {
        text,
        dltTemplateId: template.dltTemplateId,
        header: template.header,
        entityId: options.entityId,
        unicode: isUnicode(text),
        registered: template.registered,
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
