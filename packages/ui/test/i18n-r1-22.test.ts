// R1-22 (plan Task 8): the texts of the edit of a submitted application. Only new keys are added;
// the keys and values of main do not change. The Bengali texts are drafts for the Bengali reader
// of the Board.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';
import {
  R1_22_KEYS,
  R1_65_KEYS,
  R1_93_KEYS,
  R1_96_KEYS,
  R1_97_KEYS,
  R1_105_KEYS,
  R1_121_KEYS,
  beforeR1104,
} from './support/i18n-later.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const text = readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8');
  return JSON.parse(text) as Messages;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** The SHA-256 of the entries of each file on main before R1-22 (main at 5ecf0bd3). */
const MAIN_SHA256 = {
  en: 'd3958476ac8e55ef84547a751886db3dbc3f0d928f4453e75b3688c10405b7fa',
  bn: 'a3da9c06b00f8ffdaaa5f0be694c3f968069e2caecaa1003cf87d6fac37516cb',
} as const;

/** The English text of each new key (plan Task 8, with the test-case edit of TC-R1-22-76). */
const NEW_EN: Readonly<Record<string, string>> = {
  'applications.action.edit': 'Edit the application',
  'edit.title': 'Edit your application',
  'edit.left.one': 'You can edit your application 1 time.',
  'edit.left.many': 'You can edit your application {count} times.',
  'edit.left.oneMore': 'You can edit your application 1 more time.',
  'edit.left.manyMore': 'You can edit your application {count} more times.',
  'edit.closesOn': 'The edit window closes on {date}.',
  'edit.closed': 'The edit window closed on {date}.',
  'edit.notOpen': 'The edit window opens on {date}.',
  'edit.used': 'You have used all your edits.',
  'edit.held': 'You cannot edit this application now.',
  'edit.sendOtp': 'Send OTP',
  'edit.otpSent': 'We sent an OTP to your mobile number by SMS.',
  'edit.otpLabel': 'OTP from the SMS',
  'edit.save': 'Save changes',
  'edit.saved': 'Your changes are saved. We will send you a new application PDF.',
  'edit.error.otp': 'The code is not correct or has expired. Check the SMS or send a new OTP.',
  'edit.error.verification': 'The OTP check has expired. Send a new OTP.',
  'edit.error.otpWait': 'You asked for too many codes. Try again later.',
  'edit.error.notEligible':
    'You cannot save this change. With it, you do not meet the rules of this recruitment.',
  'edit.error.field': 'You cannot change this field.',
  'edit.error.value': 'Check the marked answers.',
  'edit.error.category': 'You cannot change to this category.',
  'edit.error.noChange': 'You changed nothing. Change an answer, then save.',
  'edit.error.fee': 'This change makes the fee different. You cannot make this change online now.',
  // TC-R1-22-91 (owner review Q12).
  // R1-85: the candidate uploads the document in the edit window.
  'edit.error.document': 'This change needs a document. Upload it, then save your changes.',
  'edit.error.unavailable': 'You cannot edit this application.',
  'edit.error.generic': 'We could not save your changes. Try again.',
  // TC-R1-22-92: owner answer Q13 (b) of 2026-12-18 (the application PDF after an edit).
  'pdf.form.editedOn': 'Edited on {date}',
  // Owner answer Q5 (b) of 2026-12-18: an SMS OTP and an e-mail OTP.
  'edit.otpSentBoth':
    'We sent 2 OTPs: 1 by SMS and 1 by e-mail. You need both to save your changes.',
  'edit.otpEmailSent': 'We sent another OTP to your e-mail address.',
  'edit.otpEmailLabel': 'OTP from the e-mail',
  'edit.error.emailRequired':
    'Your account has no e-mail address, so we cannot send the second OTP. Call the helpline to add an e-mail address.',
  'edit.error.otpEmail':
    'The code is not correct or has expired. Check the e-mail or send a new OTP.',
};

const en = readMessages('en');
const bn = readMessages('bn');

/** The names of the placeholders of a text, sorted. */
function placeholders(text: string): string[] {
  return [...text.matchAll(/\{([a-zA-Z]+)\}/g)].map((match) => match[1] ?? '').sort();
}

describe('R1-22 texts of the edit window', () => {
  it('TC-R1-22-87 the new keys are in en.json and bn.json, and no key or value of main changes', () => {
    expect([...R1_22_KEYS].sort()).toEqual(Object.keys(NEW_EN).sort());
    expect(Object.keys(en).sort()).toEqual(Object.keys(bn).sort());
    for (const [lang, messages] of [
      ['en', en],
      ['bn', bn],
    ] as const) {
      // The keys of R1-65 came to main in parallel (merge of main); they are not keys of main
      // before this item.
      const old = Object.entries(beforeR1104(messages)).filter(
        ([key]) =>
          !R1_22_KEYS.includes(key) &&
          !R1_65_KEYS.includes(key) &&
          !R1_93_KEYS.includes(key) &&
          !R1_96_KEYS.includes(key) &&
          !R1_97_KEYS.includes(key) &&
          !R1_105_KEYS.includes(key) &&
          !R1_121_KEYS.includes(key),
      );
      expect(sha256(JSON.stringify(old)), lang).toBe(MAIN_SHA256[lang]);
    }
    for (const [key, text] of Object.entries(NEW_EN)) {
      expect(en[key], key).toBe(text);
      const value = bn[key] ?? '';
      expect(value, key).not.toBe('');
      // No Latin letter outside {placeholders}; the same placeholders as the English text.
      expect(value.replace(/\{[a-zA-Z]+\}/g, ''), key).not.toMatch(/[A-Za-z]/);
      expect(placeholders(value), key).toEqual(placeholders(text));
      expect(value, key).toBe(value.normalize('NFC'));
    }
    expect(checkTranslations(en, bn)).toEqual([]);
  });
});
