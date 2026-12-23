// The check of the new account form and the outcome of each answer of the create (R1-106 Task 2).
// The rules of the name and of the e-mail are the rules of @prb/staff: this test compares the 2.
import { normalizeStaffEmail, normalizeStaffName } from '@prb/staff';
import { describe, expect, it } from 'vitest';
import type { Call } from '../lib/admin-api.client.js';
import { createOutcome, newStaffErrors } from '../lib/staff-new.js';
import { STAFF_TEXT } from '../lib/staff-text.js';

const GOOD = {
  name: 'MITA ROY',
  email: 'new.one@prb.example.test',
  role: 'prb_user',
  reason: 'Order 12/2026: new duty',
};
const { errors: TEXTS } = STAFF_TEXT.new;

function throws(run: () => unknown): boolean {
  try {
    run();
    return false;
  } catch {
    return true;
  }
}

// An e-mail address of `length` characters with a local part of 1 character.
function emailOf(length: number): string {
  return `a@${'b'.repeat(length - 7)}.test`;
}

describe('the check of the new account form', () => {
  it('TC-R1-106-26 a bad value gives an error on its field, before the call', () => {
    const names: [string, boolean][] = [
      ['', false],
      ['   ', false],
      ['A', true],
      ['ক'.repeat(200), true],
      ['ক'.repeat(201), false],
      ['MITA\u0007ROY', false],
      ['সৌরভ পাল', true],
    ];
    for (const [name, good] of names) {
      expect(newStaffErrors({ ...GOOD, name }), JSON.stringify(name)).toEqual(
        good ? [] : [{ field: 'name', message: TEXTS.name }],
      );
      expect(
        throws(() => normalizeStaffName(name)),
        JSON.stringify(name),
      ).toBe(!good);
    }

    expect(emailOf(254)).toHaveLength(254);
    const emails: [string, boolean][] = [
      ['', false],
      ['a', false],
      ['a@b', false],
      ['New.One@PRB.example.test', true],
      [`${'a'.repeat(64)}@prb.example.test`, true],
      [`${'a'.repeat(65)}@prb.example.test`, false],
      [emailOf(254), true],
      [emailOf(255), false],
    ];
    for (const [email, good] of emails) {
      expect(newStaffErrors({ ...GOOD, email }), email).toEqual(
        good ? [] : [{ field: 'email', message: TEXTS.email }],
      );
      expect(
        throws(() => normalizeStaffEmail(email)),
        email,
      ).toBe(!good);
    }

    for (const role of ['', 'boss', 'toString']) {
      expect(newStaffErrors({ ...GOOD, role }), role).toEqual([
        { field: 'role', message: TEXTS.role },
      ]);
    }
    for (const role of ['super_admin', 'prb_admin', 'prb_user', 'vle_operator']) {
      expect(newStaffErrors({ ...GOOD, role }), role).toEqual([]);
    }

    const { reason_required, reason_too_long } = STAFF_TEXT.formErrors;
    for (const [reason, message] of [
      ['', reason_required],
      ['   ', reason_required],
      ['x'.repeat(1001), reason_too_long],
    ] as const) {
      expect(newStaffErrors({ ...GOOD, reason })).toEqual([{ field: 'reason', message }]);
    }
    for (const reason of ['x', 'ক'.repeat(1000), '😀'.repeat(1000)]) {
      expect(newStaffErrors({ ...GOOD, reason })).toEqual([]);
    }

    expect(
      newStaffErrors({ name: '', email: '', role: '', reason: '' }).map((error) => error.field),
    ).toEqual(['name', 'email', 'role', 'reason']);
  });
});

describe('the outcome of the create', () => {
  it('TC-R1-106-27 (map) a lost answer says that the account may exist', () => {
    const error = (http: number, code?: string): Call<never> => ({
      status: 'error',
      http,
      code,
      retryAfterSeconds: undefined,
    });
    const value = {
      id: '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11',
      initialPassword: 'fake-first-value',
      firstPasswordExpiresAt: '2026-12-11T07:00:00.000Z',
    };
    // The compare gives true or false: no message has the password.
    const created = createOutcome({ status: 'ok', value });
    expect(created.kind).toBe('created');
    expect(
      created.kind === 'created' &&
        created.password === value.initialPassword &&
        created.id === value.id &&
        created.expiresAt === value.firstPasswordExpiresAt,
    ).toBe(true);

    expect(createOutcome({ status: 'failed' })).toEqual({ kind: 'maybe-exists' });
    for (const http of [201, 500, 503]) {
      expect(createOutcome(error(http)), String(http)).toEqual({ kind: 'maybe-exists' });
    }
    expect(createOutcome(error(409, 'staff_email_taken'))).toEqual({
      kind: 'field-error',
      field: 'email',
      message: STAFF_TEXT.new.emailTaken,
    });
    expect(createOutcome(error(422, 'invalid_role'))).toEqual({
      kind: 'field-error',
      field: 'role',
      message: TEXTS.role,
    });
    expect(createOutcome(error(422, 'reason_required'))).toEqual({
      kind: 'field-error',
      field: 'reason',
      message: STAFF_TEXT.formErrors.reason_required,
    });
    expect(createOutcome(error(400))).toEqual({ kind: 'check' });
    expect(createOutcome(error(401))).toEqual({ kind: 'ended' });
    expect(createOutcome(error(403))).toEqual({ kind: 'no-access' });
    for (const [http, code] of [
      [409, 'x'],
      [422, 'x'],
      [429, 'too_many_requests'],
    ] as const) {
      expect(createOutcome(error(http, code)), String(http)).toEqual({ kind: 'not-created' });
    }

    // Only the text of the end time has a place for a value.
    expect(
      Object.entries(STAFF_TEXT.new)
        .filter(([, text]) => typeof text === 'function')
        .map(([key]) => key),
    ).toEqual(['ends']);
  });
});
