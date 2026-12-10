import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { formTokenOf, formTokenOk } from '../lib/form-token.server.js';

const SESSION = 'A'.repeat(43);
const OTHER_SESSION = 'B'.repeat(43);
const CODE = 'kp_cons_2024';

describe('the form token of the drive actions', () => {
  it('TC-R1-29-74 (token) the token is the HMAC of the drive and the version, keyed by the session', () => {
    const token = formTokenOf(SESSION, CODE, '2');
    expect(token).toBe(
      createHmac('sha256', SESSION).update(`drive-act:${CODE}:2`).digest('base64url'),
    );
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(formTokenOk(SESSION, CODE, '2', token)).toBe(true);
  });

  it('TC-R1-29-74 (token) a token of 1 session is refused for another session, drive or version', () => {
    const token = formTokenOf(SESSION, CODE, '2');
    expect(formTokenOk(OTHER_SESSION, CODE, '2', token)).toBe(false);
    expect(formTokenOk(SESSION, 'kp_si_2023', '2', token)).toBe(false);
    expect(formTokenOk(SESSION, CODE, '3', token)).toBe(false);
    expect(formTokenOf(OTHER_SESSION, CODE, '2')).not.toBe(token);
  });

  it('TC-R1-29-74 (token) a value that is not the token of the same length is refused', () => {
    const token = formTokenOf(SESSION, CODE, '2');
    for (const given of [
      undefined,
      null,
      '',
      42,
      token.slice(1),
      `${token}A`,
      token.toUpperCase(),
    ]) {
      expect(formTokenOk(SESSION, CODE, '2', given), String(given)).toBe(false);
    }
    expect(formTokenOk(SESSION, CODE, '2', new File([token], 'token.txt'))).toBe(false);
  });
});
