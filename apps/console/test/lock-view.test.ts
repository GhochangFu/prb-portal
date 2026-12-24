// The pure functions and the form token of the staff lock page (R1-116): the checks of the form, the
// closed outcomes and notices, and the words, which are not the words of the login delay (R1-46).
import { describe, expect, it } from 'vitest';
import { lockTokenOf, lockTokenOk } from '../lib/form-token.server.js';
import { contactErrorOf, FIELD } from '../lib/contact-view.js';
import {
  lockHref,
  lockOutcome,
  readLockAction,
  readLockNotice,
  validateLock,
} from '../lib/lock-view.js';
import { LOCK_TEXT } from '../lib/messages.js';
import { allowsAll } from '../lib/navigation.js';

const CANDIDATE = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const OTHER_ID = '1c8a4d2f-3e5b-4c6d-9e7f-8091a2b3c4d5';
const SESSION = 'A'.repeat(43);

describe('the staff lock page', () => {
  it('TC-R1-116-44 (form) the lock and the unlock need a reason and a confirmation', () => {
    for (const action of ['lock', 'unlock'] as const) {
      const text = LOCK_TEXT[action];
      expect(validateLock(action, { reason: '  Taken over ', confirmed: true })).toEqual({
        ok: true,
        body: { reason: 'Taken over' },
      });
      expect(validateLock(action, { reason: ' ', confirmed: false })).toEqual({
        ok: false,
        errors: [
          { field: FIELD.reason, message: text.enterReason },
          { field: FIELD.confirm, message: text.confirmError },
        ],
      });
      expect(validateLock(action, { reason: 'ক'.repeat(1000), confirmed: true }).ok).toBe(true);
      expect(validateLock(action, { reason: 'x'.repeat(1001), confirmed: true }).ok).toBe(false);
    }
  });

  it('TC-R1-116-45 (outcome) the answers of the admin group give a closed kind', () => {
    expect(lockOutcome('lock', { status: 204, body: null })).toEqual({ kind: 'locked' });
    expect(lockOutcome('unlock', { status: 204, body: null })).toEqual({ kind: 'unlocked' });
    for (const code of ['already_locked', 'not_locked'] as const) {
      const outcome = lockOutcome('lock', { status: 409, body: { error: code } });
      expect(outcome).toEqual({ kind: 'error', code });
      expect(contactErrorOf({ kind: 'error', code }).message).toMatch(/lock/);
    }
    expect(lockOutcome('lock', { status: 403, body: { error: 'second_factor_required' } })).toEqual(
      { kind: 'renew' },
    );
    expect(lockOutcome('lock', { status: 403, body: { error: 'forbidden' } })).toEqual({
      kind: 'no-access',
    });
    expect(lockOutcome('lock', { network: true })).toEqual({ kind: 'error', code: 'unavailable' });
  });

  it('TC-R1-116-45 (notice) the notice of the query is a closed list', () => {
    for (const notice of ['locked', 'already-locked']) {
      expect(readLockNotice({ notice }, true)).toBe(notice);
    }
    for (const notice of ['unlocked', 'not-locked']) {
      expect(readLockNotice({ notice }, false)).toBe(notice);
    }
    for (const notice of ['x', 'toString', undefined, ['locked']]) {
      expect(readLockNotice({ notice }, true)).toBeUndefined();
      expect(readLockNotice({ notice }, false)).toBeUndefined();
    }
    // A reload after another super admin changed the state: no notice against the state.
    for (const notice of ['locked', 'already-locked']) {
      expect(readLockNotice({ notice }, false)).toBeUndefined();
    }
    for (const notice of ['unlocked', 'not-locked']) {
      expect(readLockNotice({ notice }, true)).toBeUndefined();
    }
    expect(readLockAction('lock')).toBe('lock');
    expect(readLockAction('unlock')).toBe('unlock');
    expect(readLockAction('delete')).toBeNull();
    expect(lockHref(CANDIDATE.toUpperCase())).toBe(`/contact-changes/candidates/${CANDIDATE}/lock`);
  });

  it('TC-R1-116-44 (texts) the page says that no message goes out and what the old password does', () => {
    expect(LOCK_TEXT.notices.locked).toContain('gets no message');
    expect(LOCK_TEXT.notices.unlocked).toContain('old password does not work');
    expect(LOCK_TEXT.notices.unlocked).toContain('password reset');
    // The words of the login delay of a staff member (R1-46) are not here.
    expect(JSON.stringify(LOCK_TEXT)).not.toMatch(/tries|sign-in lock/i);
  });

  it('TC-R1-116-09 (token) the token is bound to the session, the candidate and the action', () => {
    const token = lockTokenOf(SESSION, CANDIDATE, 'lock');
    expect(lockTokenOk(SESSION, CANDIDATE.toUpperCase(), 'lock', token)).toBe(true);
    expect(lockTokenOk(SESSION, CANDIDATE, 'unlock', token)).toBe(false);
    expect(lockTokenOk(SESSION, OTHER_ID, 'lock', token)).toBe(false);
    expect(lockTokenOk('B'.repeat(43), CANDIDATE, 'lock', token)).toBe(false);
    expect(lockTokenOk(SESSION, CANDIDATE, 'lock', undefined)).toBe(false);
  });

  it('TC-R1-116-43 (rule) only a super admin sees the state', () => {
    const me = (role: string) => ({ role, permissions: [] });
    expect(allowsAll(me('super_admin'), 'candidate.account_lock')).toBe(true);
    for (const role of ['prb_admin', 'prb_user', 'vle_operator']) {
      expect(allowsAll(me(role), 'candidate.account_lock')).toBe(false);
    }
  });
});
