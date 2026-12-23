// R1-105 (planner decision P7): the messages of a staff change of a lost mobile number or e-mail
// address: the warning, the message to the candidate (with and without the wait), the final notice
// and the 2 code templates. Only a code template has a code, and no template has a link with data.
import { describe, expect, it } from 'vitest';
import {
  EMAIL_TEMPLATES,
  PORTAL_ADDRESS_TEXT,
  PUBLIC_PURPOSES,
  PURPOSES,
  SMS_TEMPLATES,
  TEMPLATES,
  createTemplateRenderer,
  validateTemplates,
} from '../src/index.js';

const WAIT_TIME = '29 Dec 2026, 12:00 IST';
const BENGALI = /[\u0980-\u09FF]/;
const CODE_TEMPLATES = ['otp_contact_request_sms', 'otp_contact_request_email'];
// The messages that have 1 SMS and 1 e-mail, in English only (owner decision of 2026-12-23).
const MESSAGES = [
  'contact_request_warning',
  'contact_request_message',
  'contact_request_message_wait',
  'contact_request_done',
];
// A code, a query string, a request ID, a mobile number and an e-mail address.
const FORBIDDEN = [
  /[0-9]{6}/,
  /[?&=]/,
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  /[6-9][0-9]{9}/,
  /@/,
];

const renderer = createTemplateRenderer({ entityId: '1001000000000000001' });

function variablesOf(message: string): Record<string, string> {
  return message.endsWith('_wait') ? { completableFrom: WAIT_TIME } : {};
}

// The 2 rendered texts of a message.
function rendered(message: string): { sms: string; email: string } {
  const variables = variablesOf(message);
  const email = renderer.renderEmail(`${message}_email`, variables);
  return {
    sms: renderer.renderSms(`${message}_sms_en`, variables).text,
    email: `${email.subject}\n${email.text}`,
  };
}

describe('R1-105 the templates of a contact change request', () => {
  it('TC-R1-105-05 the registry is valid and each new SMS has its own DLT ID', () => {
    expect(() => {
      validateTemplates(TEMPLATES);
    }).not.toThrow();
    const codes = ['otp_contact_request_sms', ...MESSAGES.map((message) => `${message}_sms_en`)];
    for (const code of codes) {
      const template = SMS_TEMPLATES.find((t) => t.code === code);
      expect(template, code).toBeDefined();
      expect(template?.header, code).toBe('WBPRBT');
      expect(template?.dltTemplateId, code).toMatch(/^[0-9]{19}$/);
      const same = SMS_TEMPLATES.filter((t) => t.dltTemplateId === template?.dltTemplateId);
      expect(same, code).toHaveLength(1);
    }
    // No other template of this item: each one is in the lists of this test.
    const known = [...codes, ...CODE_TEMPLATES, ...MESSAGES.map((message) => `${message}_email`)];
    for (const template of [...SMS_TEMPLATES, ...EMAIL_TEMPLATES]) {
      if (template.code.includes('contact_request')) expect(known).toContain(template.code);
    }
    expect(PURPOSES).toContain('contact_request');
    expect(PUBLIC_PURPOSES).not.toContain('contact_request');
  });

  it('TC-R1-105-05 the 2 code templates say what the code is for', () => {
    const about = 'is your OTP for a staff change of your WBPRB contact details.';
    const sms = renderer.renderSms('otp_contact_request_sms', { code: '482913' });
    expect(sms.text).toContain(`482913 ${about}`);
    const email = renderer.renderEmail('otp_contact_request_email', { code: '482913' });
    expect(email.text).toContain(`482913 ${about}`);
    expect(email.subject).not.toContain('482913');
  });

  it('TC-R1-105-05 each message is in English only and has no secret', () => {
    for (const message of MESSAGES) {
      for (const text of Object.values(rendered(message))) {
        expect(text, message).not.toMatch(BENGALI);
        expect(text, message).toMatch(/contact details/);
        for (const pattern of FORBIDDEN) expect(text, message).not.toMatch(pattern);
      }
    }
  });

  it('TC-R1-105-05 the warning says what to do', () => {
    for (const text of Object.values(rendered('contact_request_warning'))) {
      expect(text).toContain('select "This was not me"');
      expect(text).toContain('contact the WBPRB helpdesk');
    }
  });

  it('TC-R1-105-05 the message has the portal address, and the wait form has the time', () => {
    for (const message of ['contact_request_message', 'contact_request_message_wait']) {
      for (const text of Object.values(rendered(message))) {
        expect(text).toContain(PORTAL_ADDRESS_TEXT);
        expect(text).toContain('I have a contact change request');
        expect(text.includes(WAIT_TIME)).toBe(message.endsWith('_wait'));
      }
    }
  });
});
