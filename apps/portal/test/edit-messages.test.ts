// R1-22 (plan Task 8): the text of each answer of the edit routes. The API gives a code; the portal
// gives a text of a new key in English and Bengali, with no code, no status number and no "Error"
// (design §16).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { editOutcomeOf, type EditAnswer } from '../lib/edit-messages.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const file = new URL(`../../packages/ui/i18n/${lang}.json`, `file://${process.cwd()}/`);
  return JSON.parse(readFileSync(file, 'utf8')) as Messages;
}

const en = readMessages('en');
const bn = readMessages('bn');

/** Each code of the edit routes (plan P15 and the table of Task 8), with its status. */
const CODES: readonly [number, string][] = [
  [400, 'bad_request'],
  [403, 'forbidden'],
  [404, 'drive_not_found'],
  [404, 'application_not_found'],
  [409, 'application_not_submitted'],
  [409, 'edit_not_available'],
  [409, 'edit_window_not_open'],
  [409, 'edit_window_closed'],
  [409, 'application_held'],
  [409, 'application_cancelled'],
  [409, 'edit_limit_reached'],
  [409, 'application_changed'],
  [409, 'not_eligible'],
  [409, 'fee_change_not_supported'],
  [409, 'document_needed'],
  [422, 'field_not_editable'],
  [422, 'draft_invalid'],
  [422, 'category_change_not_allowed'],
  [422, 'no_change'],
  [422, 'otp_invalid'],
  [422, 'verification_invalid'],
  [429, 'too_many_requests'],
  [429, 'daily_limit_reached'],
  [500, 'internal'],
  [503, 'drive_unavailable'],
];

const ANSWERS: readonly EditAnswer[] = [
  ...CODES.map(([status, code]) => ({ status, code })),
  { status: 500, code: null },
  { status: 503, code: null },
  { network: true },
];

describe('the texts of the answers of the edit routes', () => {
  it('TC-R1-22-86 each code, a 500, a 503 and a network error give 1 text of a new key in en and bn', () => {
    const keys = new Set<string>();
    for (const answer of ANSWERS) {
      const outcome = editOutcomeOf(answer);
      expect(outcome.kind, JSON.stringify(answer)).not.toBe('logIn');
      if (outcome.kind === 'logIn') continue;
      expect(en[outcome.key], outcome.key).toBeTypeOf('string');
      expect(bn[outcome.key], outcome.key).toBeTypeOf('string');
      keys.add(outcome.key);
    }
    for (const key of keys) {
      const text = en[key] ?? '';
      // No code of the API, no status number, no "Error".
      expect(text, key).not.toMatch(/[a-z]+_[a-z_]+/);
      expect(text, key).not.toMatch(/\b[0-9]{3}\b/);
      expect(text, key).not.toMatch(/error/i);
      for (const [, code] of CODES) expect(text, key).not.toContain(code);
    }
  });

  it('TC-R1-22-86 401 goes to the log-in page', () => {
    expect(editOutcomeOf({ status: 401, code: 'unauthorized' })).toEqual({ kind: 'logIn' });
    expect(editOutcomeOf({ status: 401, code: null })).toEqual({ kind: 'logIn' });
  });

  it('TC-R1-22-86 the text of each code (plan Task 8)', () => {
    const text = (status: number, code: string | null) => editOutcomeOf({ status, code });
    expect(text(409, 'application_changed')).toEqual({ kind: 'reload', key: 'apply.changed' });
    expect(text(422, 'otp_invalid')).toEqual({ kind: 'text', key: 'edit.error.otp' });
    expect(text(422, 'verification_invalid')).toEqual({
      kind: 'text',
      key: 'edit.error.verification',
    });
    expect(text(429, 'too_many_requests')).toEqual({ kind: 'text', key: 'edit.error.otpWait' });
    // TC-R1-122-16
    expect(text(429, 'daily_limit_reached')).toEqual({
      kind: 'text',
      key: 'edit.error.otpDayLimit',
    });
    expect(text(409, 'not_eligible')).toEqual({ kind: 'text', key: 'edit.error.notEligible' });
    expect(text(422, 'field_not_editable')).toEqual({ kind: 'text', key: 'edit.error.field' });
    expect(text(422, 'draft_invalid')).toEqual({ kind: 'text', key: 'edit.error.value' });
    expect(text(422, 'category_change_not_allowed')).toEqual({
      kind: 'text',
      key: 'edit.error.category',
    });
    expect(text(422, 'no_change')).toEqual({ kind: 'text', key: 'edit.error.noChange' });
    expect(text(409, 'fee_change_not_supported')).toEqual({ kind: 'text', key: 'edit.error.fee' });
    // TC-R1-22-91: no upload in the edit window (R1-85).
    expect(text(409, 'document_needed')).toEqual({ kind: 'text', key: 'edit.error.document' });
    expect(text(409, 'edit_limit_reached')).toEqual({ kind: 'reload', key: 'edit.used' });
    for (const code of ['edit_window_closed', 'edit_window_not_open']) {
      expect(text(409, code)).toEqual({ kind: 'reload', key: 'edit.error.unavailable' });
    }
    for (const code of [
      'edit_not_available',
      'application_held',
      'application_cancelled',
      'application_not_submitted',
      'application_not_found',
    ]) {
      expect(text(409, code)).toEqual({ kind: 'reload', key: 'edit.error.unavailable' });
    }
    for (const answer of [
      { status: 400, code: 'bad_request' },
      { status: 403, code: 'forbidden' },
      { status: 500, code: 'internal' },
      { status: 503, code: null },
    ]) {
      expect(editOutcomeOf(answer)).toEqual({ kind: 'text', key: 'edit.error.generic' });
    }
    expect(editOutcomeOf({ network: true })).toEqual({ kind: 'text', key: 'edit.error.generic' });
  });
});
