import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  duplicateTokenOf,
  duplicateTokenOk,
  formTokenOf,
  formTokenOk,
  holdTokenOf,
  holdTokenOk,
  masterTokenOf,
  masterTokenOk,
} from '../lib/form-token.server.js';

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
  'withdraw',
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

describe('the form token of the duplicate actions', () => {
  it('TC-R1-26-54 the form token of a duplicate action is bound to the session, the entry and the action', () => {
    const entry = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';
    const otherEntry = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
    const token = duplicateTokenOf(SESSION, entry, 'confirm');
    expect(token).toBe(
      createHmac('sha256', SESSION).update(`duplicate-act:${entry}:confirm`).digest('base64url'),
    );
    // (a)
    expect(duplicateTokenOk(SESSION, entry, 'confirm', token)).toBe(true);
    // (b) to (e)
    expect(duplicateTokenOk(SESSION, entry, 'refuse', token)).toBe(false);
    expect(duplicateTokenOk(SESSION, entry, 'unlink', token)).toBe(false);
    expect(duplicateTokenOk(SESSION, otherEntry, 'confirm', token)).toBe(false);
    expect(duplicateTokenOk(OTHER_SESSION, entry, 'confirm', token)).toBe(false);
    // (f) the path ID is read in lower case.
    expect(duplicateTokenOk(SESSION, entry.toUpperCase(), 'confirm', token)).toBe(true);
    expect(duplicateTokenOf(SESSION, entry.toUpperCase(), 'confirm')).toBe(token);
    // (g), (h)
    expect(duplicateTokenOk(SESSION, entry, 'confirm', '')).toBe(false);
    const changed = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
    expect(duplicateTokenOk(SESSION, entry, 'confirm', changed)).toBe(false);
    // A value that is not a text: false, no error.
    for (const [label, given] of [
      ['42', 42],
      ['null', null],
      ['undefined', undefined],
      ['object', {}],
    ] as const) {
      expect(duplicateTokenOk(SESSION, entry, 'confirm', given), label).toBe(false);
    }
    // The token of a duplicate action is not the token of a drive action of the same texts.
    expect(token).not.toBe(formTokenOf(SESSION, entry, 'confirm', 'approve'));
    expect(duplicateTokenOf(SESSION, entry, 'refuse')).not.toBe(
      formTokenOf(SESSION, entry, 'refuse', 'refuse'),
    );
  });
});

describe('the form token of the hold decision', () => {
  it('TC-R1-68-83 (token) the hold token is bound to the session, the drive and the hold', () => {
    const hold = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';
    const otherHold = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
    const token = holdTokenOf(SESSION, 'kpsi26', hold);
    expect(token).toBe(
      createHmac('sha256', SESSION).update(`hold-act:kpsi26:${hold}`).digest('base64url'),
    );
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(holdTokenOk(SESSION, 'kpsi26', hold, token)).toBe(true);
    // The path ID is read in lower case.
    expect(holdTokenOk(SESSION, 'kpsi26', hold.toUpperCase(), token)).toBe(true);
    expect(holdTokenOf(SESSION, 'kpsi26', hold.toUpperCase())).toBe(token);
    // Another session, drive or hold.
    expect(holdTokenOk(OTHER_SESSION, 'kpsi26', hold, token)).toBe(false);
    expect(holdTokenOk(SESSION, 'wbpc26', hold, token)).toBe(false);
    expect(holdTokenOk(SESSION, 'kpsi26', otherHold, token)).toBe(false);
    // A changed, empty or non-text value.
    const changed = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
    for (const given of [changed, '', token.toUpperCase(), 42, null, undefined, {}]) {
      expect(holdTokenOk(SESSION, 'kpsi26', hold, given), JSON.stringify(given)).toBe(false);
    }
    // Not the token of a duplicate action of the same ID.
    expect(token).not.toBe(duplicateTokenOf(SESSION, hold, 'confirm'));
  });
});

describe('the form token of the master data', () => {
  it('TC-R1-107-63 (token) the token is bound to the session, the list, the row and the action', () => {
    const token = masterTokenOf(SESSION, 'districts', 'TD1', 'names');
    expect(token).toBe(
      createHmac('sha256', SESSION).update('master-act:districts:TD1:names').digest('base64url'),
    );
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(masterTokenOk(SESSION, 'districts', 'TD1', 'names', token)).toBe(true);
    // Another session, list, row or action.
    expect(masterTokenOk(OTHER_SESSION, 'districts', 'TD1', 'names', token)).toBe(false);
    expect(masterTokenOk(SESSION, 'subdivisions', 'TD1', 'names', token)).toBe(false);
    expect(masterTokenOk(SESSION, 'districts', 'TD2', 'names', token)).toBe(false);
    expect(masterTokenOk(SESSION, 'districts', 'TD1', 'active', token)).toBe(false);
    // The add form has no code.
    const add = masterTokenOf(SESSION, 'districts', null, 'add');
    expect(add).toBe(
      createHmac('sha256', SESSION).update('master-act:districts::add').digest('base64url'),
    );
    expect(masterTokenOk(SESSION, 'districts', null, 'add', add)).toBe(true);
    expect(masterTokenOk(SESSION, 'states', null, 'add', add)).toBe(false);
    expect(masterTokenOk(SESSION, 'districts', 'TD1', 'names', add)).toBe(false);
    // A changed, empty or non-text value.
    const changed = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
    for (const given of [changed, '', token.toUpperCase(), 42, null, undefined, {}]) {
      expect(
        masterTokenOk(SESSION, 'districts', 'TD1', 'names', given),
        JSON.stringify(given),
      ).toBe(false);
    }
  });
});
