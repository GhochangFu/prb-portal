// The documents of the trusted devices of the sign-in (R1-70, delivery §3 docs gate): the 4 new
// settings in .env.example and in the settings tables of README.md, the 2 cookies, the Redis keys,
// the events that revoke the trusts, the log lines, the metric and the new text of "The limit of
// the account lock".
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(name: string): string {
  return readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8');
}

const SETTINGS: [name: string, bounds: string, defaultValue: string][] = [
  ['LOGIN_TRUST_SECONDS', '86400 to 7776000', '2592000'],
  ['LOGIN_TRUST_MAX_DEVICES', '1 to 20', '5'],
  ['STAFF_LOGIN_TRUST_SECONDS', '86400 to 7776000', '2592000'],
  ['STAFF_LOGIN_TRUST_MAX_DEVICES', '1 to 20', '5'],
];

// The paragraph of README.md that starts with the text, up to the next empty line (or, for a list
// item, up to the next item).
function paragraph(readme: string, start: string, end = '\n\n'): string {
  const from = readme.indexOf(start);
  expect(from, start).toBeGreaterThanOrEqual(0);
  const to = readme.indexOf(end, from + start.length);
  return readme.slice(from, to === -1 ? undefined : to);
}

describe('the documents of the trusted devices', () => {
  it('TC-R1-70-11 the README and .env.example have the trust settings, the cookies, the keys, the revocations, the log lines and the metric', () => {
    const env = read('.env.example').split('\n');
    const readme = read('README.md');
    const rows = readme.split('\n').filter((line) => line.startsWith('|'));
    for (const [name, bounds, defaultValue] of SETTINGS) {
      const line = `${name}=${defaultValue}`;
      expect(env.includes(line) || env.includes(`# ${line}`), name).toBe(true);
      const row = rows.find((text) => text.includes(`| \`${name}\``));
      expect(row, name).toBeDefined();
      expect(row, name).toContain(bounds);
      expect(row, name).toContain(`Default ${defaultValue}`);
    }

    for (const text of [
      '__Host-prb_trust=<value>; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=<LOGIN_TRUST_SECONDS>',
      '__Host-prb_staff_trust=<value>; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=<STAFF_LOGIN_TRUST_SECONDS>',
    ]) {
      expect(readme, text).toContain(text);
    }
    for (const key of [
      'login:trust:<h>',
      'login:trust:a:<h>',
      'login:trust:g:<h>',
      'staff:trust:<h>',
      'staff:trust:a:<h>',
      'staff:trust:g:<h>',
    ]) {
      expect(
        rows.some((row) => row.startsWith(`| \`${key}\``)),
        key,
      ).toBe(true);
    }

    // The events that revoke the trusts.
    const trust = paragraph(readme, '**The revocation of the trusts.**');
    for (const text of [
      'candidate password change',
      'candidate password reset',
      'staff password change',
      'staff 2FA reset',
      'reset-super-admin-2fa',
      '5th wrong',
    ]) {
      expect(trust, text).toContain(text);
    }

    for (const event of [
      'login_lock_trusted',
      'staff_login_lock_trusted',
      'login_trust_error',
      'staff_login_trust_error',
      'login_trust_revoked',
      'staff_login_trust_revoked',
    ]) {
      expect(
        rows.some((row) => row.startsWith(`| \`${event}\``)),
        event,
      ).toBe(true);
    }
    // The log out ends the trust of its device (owner decision Q4 = b), with the log value `logout`.
    const devices = paragraph(readme, '**Trusted devices.**');
    expect(devices).not.toContain('the log out keeps it');
    expect(devices).toContain('The log out ends the trust of the device');
    expect(trust).toContain('The log out ends only the trust of its device');
    expect(trust).not.toMatch(/the\s+log out[^.]*do not end a trust/);
    for (const event of ['login_trust_revoked', 'staff_login_trust_revoked']) {
      const row = rows.find((text) => text.startsWith(`| \`${event}\``));
      expect(row, event).toContain('`logout`');
    }
    for (const event of ['login_trust_error', 'staff_login_trust_error']) {
      const row = rows.find((text) => text.startsWith(`| \`${event}\``));
      expect(row, event).toContain('log out');
    }
    // The output line of the break-glass command (runbook point 12), not a log line of the API.
    expect(readme).toContain('{"event":"staff_login_trust_revoked_cli","account":"<id>"');
    const metric = rows.find((row) => row.startsWith('| `prb.login.trusted`'));
    expect(metric).toBeDefined();
    expect(metric).toContain('`group`');

    const limit = paragraph(readme, '**The limit of the account lock.**');
    expect(limit).toContain('a trusted device');
    expect(limit).toContain('during an account lock');
    expect(limit).not.toContain('Until then');
    const staff = paragraph(readme, '- A super admin clears the lock of a staff account', '\n- ');
    expect(staff).toContain('STAFF_LOGIN_LOCK_SECONDS');
    expect(staff).toContain('trusted device');
  });
});
