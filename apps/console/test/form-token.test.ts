import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { formTokenOf, formTokenOk } from '../lib/form-token.server.js';

const SESSION = 'A'.repeat(43);
const OTHER_SESSION = 'B'.repeat(43);
const CODE = 'kp_cons_2024';
const ACTIONS = [
  'prepare',
  'approve',
  'refuse',
  'publish',
  'recheck-approve',
  'recheck-refuse',
] as const;

describe('the form token of the drive actions', () => {
  it('TC-R1-29-91 (token) the token is the HMAC of the drive, the version and the action, keyed by the session', () => {
    const token = formTokenOf(SESSION, CODE, '2', 'approve');
    expect(token).toBe(
      createHmac('sha256', SESSION).update(`drive-act:${CODE}:2:approve`).digest('base64url'),
    );
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(formTokenOk(SESSION, CODE, '2', 'approve', token)).toBe(true);
  });

  it('TC-R1-29-91 (token) the token of 1 action is refused for each other action', () => {
    for (const action of ACTIONS) {
      const token = formTokenOf(SESSION, CODE, '2', action);
      for (const other of ACTIONS) {
        expect(formTokenOk(SESSION, CODE, '2', other, token), `${action} ${other}`).toBe(
          other === action,
        );
      }
    }
  });

  it('TC-R1-29-74 (token) a token of 1 session is refused for another session, drive or version', () => {
    const token = formTokenOf(SESSION, CODE, '2', 'approve');
    expect(formTokenOk(OTHER_SESSION, CODE, '2', 'approve', token)).toBe(false);
    expect(formTokenOk(SESSION, 'kp_si_2023', '2', 'approve', token)).toBe(false);
    expect(formTokenOk(SESSION, CODE, '3', 'approve', token)).toBe(false);
    expect(formTokenOf(OTHER_SESSION, CODE, '2', 'approve')).not.toBe(token);
  });

  it('TC-R1-29-74 (token) a value that is not the token of the same length is refused', () => {
    const token = formTokenOf(SESSION, CODE, '2', 'approve');
    for (const given of [
      undefined,
      null,
      '',
      42,
      token.slice(1),
      `${token}A`,
      token.toUpperCase(),
    ]) {
      expect(formTokenOk(SESSION, CODE, '2', 'approve', given), String(given)).toBe(false);
    }
    expect(formTokenOk(SESSION, CODE, '2', 'approve', new File([token], 'token.txt'))).toBe(false);
  });
});
