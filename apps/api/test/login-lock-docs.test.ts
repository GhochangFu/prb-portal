// The documents of the login limit (R1-46, delivery §3 docs gate): the 6 new settings in
// .env.example and in the settings tables of README.md, the rules, the unlock route, the metric
// names and the Redis keys. The old Redis keys of the lock are gone from README.md.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(name: string): string {
  return readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8');
}

const SETTINGS: [name: string, bounds: string, defaultValue: string][] = [
  ['LOGIN_DELAY_BASE_SECONDS', '1 to 900', '60'],
  ['LOGIN_ACCOUNT_MAX_FAILURES', '10 to 40', '20'],
  ['LOGIN_ACCOUNT_LOCK_SECONDS', '60 to 300', '60'],
  ['STAFF_LOGIN_DELAY_BASE_SECONDS', '1 to 900', '60'],
  ['STAFF_LOGIN_ACCOUNT_MAX_FAILURES', '10 to 40', '20'],
  ['STAFF_LOGIN_ACCOUNT_LOCK_SECONDS', '60 to 300', '60'],
];

describe('the documents of the login limit', () => {
  it('TC-R1-46-12 the README and .env.example have the 6 new settings, the rules, the unlock route and the metric names', () => {
    const env = read('.env.example').split('\n');
    const readme = read('README.md');
    const rows = readme.split('\n').filter((line) => line.startsWith('|'));
    for (const [name, bounds, defaultValue] of SETTINGS) {
      expect(env, name).toContain(`# ${name}=${defaultValue}`);
      const row = rows.find((line) => line.includes(`| \`${name}\``));
      expect(row, name).toBeDefined();
      expect(row, name).toContain(bounds);
      expect(row, name).toContain(`Default ${defaultValue}`);
    }
    for (const text of [
      '60, 120, 240, 480',
      '900',
      'POST /admin/v1/staff/:id/login-unlock',
      'prb.login.failures',
      'prb.login.locks',
      'prb.login.refused',
      'login:lim:a:',
      'login:lim:p:',
      'staff:lim:a:',
      'staff:lim:p:',
    ]) {
      expect(readme, text).toContain(text);
    }
    expect(readme).not.toContain('login:try:');
    expect(readme).not.toContain('staff:try:pw:');
  });
});
