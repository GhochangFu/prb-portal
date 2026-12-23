// The plain text of each permission (R1-106 Task 2, decision L4): a new code of the catalogue with
// no text makes this test fail, and the message names the code.
import { PERMISSIONS } from '@prb/staff/catalogue';
import { describe, expect, it } from 'vitest';
import { PERMISSION_TEXT, STAFF_TEXT } from '../lib/staff-text.js';
import { permissionText } from '../lib/staff-view.js';

describe('the texts of the staff pages', () => {
  it('TC-R1-106-03 each permission of the catalogue has its own plain text', () => {
    const codes = Object.keys(PERMISSIONS);
    for (const code of codes) {
      expect(Object.hasOwn(PERMISSION_TEXT, code), `${code} has no plain text`).toBe(true);
      const text = permissionText(code);
      expect(text.trim(), code).not.toBe('');
      expect(text, code).not.toBe(code);
    }
    expect(new Set(Object.values(PERMISSION_TEXT)).size).toBe(codes.length);
    expect(Object.keys(PERMISSION_TEXT).sort()).toEqual(codes.sort());
  });

  it('TC-R1-106-04 a code with no text shows the code, with no error', () => {
    for (const code of ['test.no_text', 'toString', '__proto__']) {
      expect(permissionText(code), code).toBe(code);
    }
  });

  it('TC-R1-106-12 (text) the warning names the number of the usable super admins', () => {
    const rest =
      'A publish of a drive needs 2 super admins. Make or enable a second super admin account.';
    expect(STAFF_TEXT.fewSuperAdmins(0)).toBe(`No super admin can sign in now. ${rest}`);
    expect(STAFF_TEXT.fewSuperAdmins(1)).toBe(`Only 1 super admin can sign in now. ${rest}`);
  });

  it('TC-R1-106-13 (text) the login lock in words', () => {
    expect(STAFF_TEXT.lock(600, 5)).toBe('Login locked for 10 minutes. 5 failed tries.');
    expect(STAFF_TEXT.lock(541, 5)).toBe('Login locked for 10 minutes. 5 failed tries.');
    expect(STAFF_TEXT.lock(60, 5)).toBe('Login locked for 1 minute. 5 failed tries.');
    expect(STAFF_TEXT.lock(59, 5)).toBe('Login locked for 59 seconds. 5 failed tries.');
    expect(STAFF_TEXT.lock(0, 0)).toBe('Not locked. 0 failed tries.');
    expect(STAFF_TEXT.lock(0, 1)).toBe('Not locked. 1 failed try.');
    expect(STAFF_TEXT.lock(1, 1)).toBe('Login locked for 1 second. 1 failed try.');
  });

  it('TC-R1-106-19 (text) the effect of an action names the account, the permission and the scope', () => {
    const who = 'MITA ROY (pu1@prb.example.test)';
    const { actions } = STAFF_TEXT;
    expect(actions.disable.effect(who)).toBe(
      `${who} cannot sign in after this. All sessions of this account end now. The permissions stay.`,
    );
    expect(actions.enable.effect(who)).toBe(
      `${who} can sign in again, if the first password has not ended.`,
    );
    expect(actions.role.effect(who)).toBe(
      `The role of ${who} changes. A change to VLE operator ends all sessions of this account.`,
    );
    expect(actions['totp-reset'].effect(who)).toBe(
      `The second factor of ${who} stops. All sessions of this account end now.`,
    );
    expect(actions['login-unlock'].effect(who)).toBe(
      `The login lock and the count of failed tries of ${who} are cleared.`,
    );
    expect(actions.grant.effect(who, 'Check documents')).toBe(
      `${who} gets this permission: Check documents.`,
    );
    expect(actions.revoke.effect(who, 'Check documents', 'Drive kpc26')).toBe(
      `${who} loses this permission: Check documents (Drive kpc26).`,
    );
  });
});

describe('the warning of the first password', () => {
  it('TC-R1-106-28 (text) the warning says that a load of the page and a display change remove it', () => {
    expect(STAFF_TEXT.new.warning).toContain('The first password shows only now');
    expect(STAFF_TEXT.new.warning).toContain('in a safe way');
    expect(STAFF_TEXT.new.warning).toContain(
      'Copy it before you load the page again or change the display settings.',
    );
  });
});
