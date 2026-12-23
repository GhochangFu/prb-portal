import { testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import {
  CHANNELS,
  NotifyError,
  PUBLIC_PURPOSES,
  PURPOSES,
  maskRecipient,
  normalizeRecipient,
  recipientHash,
  smsAddress,
} from '../src/index.js';
import type { Channel } from '../src/index.js';

// The error of a call that must throw.
function thrown(call: () => unknown): unknown {
  try {
    call();
  } catch (e) {
    return e;
  }
  throw new Error('the call did not throw');
}

const LONG_EMAIL = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(56)}.test`;

describe('the recipient rules', () => {
  it('TC-R1-05-15 (unit) all forms of a mobile number give 1 normal form', () => {
    const key = testPassword('otp-hmac');
    const forms = [
      '+91 98765 00001',
      '9876500001',
      '09876500001',
      '919876500001',
      '+919876500001',
      '98765-00001',
    ];
    for (const form of forms) expect(normalizeRecipient('sms', form), form).toBe('9876500001');
    expect(normalizeRecipient('email', 'Known@Example.TEST')).toBe('known@example.test');
    expect(normalizeRecipient('email', 'known@example.test')).toBe('known@example.test');

    const smsHashes = new Set(
      forms.map((form) => recipientHash(key, 'sms', normalizeRecipient('sms', form))),
    );
    expect(smsHashes.size).toBe(1);
    const emailHashes = new Set(
      ['Known@Example.TEST', 'known@example.test'].map((form) =>
        recipientHash(key, 'email', normalizeRecipient('email', form)),
      ),
    );
    expect(emailHashes.size).toBe(1);
    expect(smsAddress('9876500001')).toBe('+919876500001');
  });

  it('TC-R1-05-15 (hash) the recipient hash is a keyed hash of the channel and the normal form', () => {
    const k1 = testPassword('otp-hmac');
    const k2 = testPassword('otp-hmac');
    const hash = recipientHash(k1, 'sms', '9876500001');
    expect(/^[0-9a-f]{64}$/.test(hash)).toBe(true);
    expect(hash).not.toContain('9876500001');
    expect(recipientHash(k2, 'sms', '9876500001')).not.toBe(hash);
    expect(recipientHash(k1, 'email', '9876500001')).not.toBe(hash);
    expect(recipientHash(k1, 'sms', '9876500003')).not.toBe(hash);
  });

  it('TC-R1-05-15 (lists) the channels and the purposes', () => {
    expect(CHANNELS).toEqual(['sms', 'email']);
    // R1-22 adds application_edit (the OTP before an edit; not public).
    // R1-45 adds staff_password_reset; it is not a public (candidate) purpose.
    // R1-105 adds contact_request (the paired codes of a staff change of contact details; not public).
    expect(PURPOSES).toEqual([
      'registration',
      'password_reset',
      'contact_change',
      'application_edit',
      'staff_password_reset',
      'contact_request',
    ]);
    expect(PUBLIC_PURPOSES).toEqual(['registration', 'password_reset']);
  });

  const BAD: [Channel, unknown][] = [
    ['sms', undefined],
    ['sms', ''],
    ['sms', '987650000'],
    ['sms', '98765000011'],
    ['sms', '5876500001'],
    ['sms', 9876500001],
    ['sms', '৯৮৭৬৫০০০০১'],
    ['sms', '９８７６５００００１'],
    ['sms', 'known@example.test'],
    ['sms', `+91 98765 00001${' '.repeat(6)}`],
    ['email', undefined],
    ['email', 'known@'],
    ['email', 'known@example.test\r\nBcc: x@example.test'],
    ['email', 'knоwn@example.test'],
    ['email', `${LONG_EMAIL.slice(0, -5)}d.test`],
    ['email', `${'a'.repeat(65)}@example.test`],
    ['email', '9876500001'],
  ];

  it.each(BAD)('TC-R1-05-14 (unit) a bad recipient is refused (%s %j)', (channel, value) => {
    const error = thrown(() => normalizeRecipient(channel, value));
    expect(error).toBeInstanceOf(NotifyError);
    const notifyError = error as NotifyError;
    expect(notifyError.code).toBe('invalid_recipient');
    expect(notifyError.message).toBe('invalid_recipient');
    if ((typeof value === 'string' && value !== '') || typeof value === 'number') {
      expect(notifyError.message).not.toContain(String(value));
      expect(notifyError.stack ?? '').not.toContain(String(value));
    }
  });

  it('TC-R1-05-14 (unit, boundaries) the longest valid inputs are accepted', () => {
    expect(LONG_EMAIL.length).toBe(254);
    expect(normalizeRecipient('email', LONG_EMAIL)).toBe(LONG_EMAIL);
    const longer = `${LONG_EMAIL.slice(0, -5)}d.test`;
    expect(longer.length).toBe(255);
    expect(() => normalizeRecipient('email', longer)).toThrow(NotifyError);
    const twenty = `+91 98765 00001${' '.repeat(5)}`;
    expect(twenty.length).toBe(20);
    expect(normalizeRecipient('sms', twenty)).toBe('9876500001');
    expect(normalizeRecipient('email', `${'a'.repeat(64)}@example.test`)).toBe(
      `${'a'.repeat(64)}@example.test`,
    );
    expect(normalizeRecipient('email', ' \tknown@example.test\r\n')).toBe('known@example.test');
  });

  it('TC-R1-05-59 (mask) the masked form has no run of 3 digits', () => {
    const cases: [Channel, string, string][] = [
      ['sms', '9876500001', '98******01'],
      ['email', 'known@example.test', 'kn***@example.test'],
      ['email', 'a@example.test', 'a***@example.test'],
      ['email', '12345@example.test', '12***@example.test'],
      ['email', 'ab@mail12345.test', 'ab***@mail12***.test'],
    ];
    for (const [channel, normal, masked] of cases) {
      const result = maskRecipient(channel, normal);
      expect(result, normal).toBe(masked);
      expect(/[0-9]{3}/.test(result), result).toBe(false);
    }
  });

  it('TC-R1-05-64 (mask) an apostrophe stays a character', () => {
    const normal = normalizeRecipient('email', "o'brien@example.test");
    expect(normal).toBe("o'brien@example.test");
    expect(maskRecipient('email', normal)).toBe("o'***@example.test");
  });
});
