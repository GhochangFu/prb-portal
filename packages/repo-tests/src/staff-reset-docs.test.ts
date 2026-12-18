// R1-45 and R1-52 (TC-R1-45-07, changed by planner decision P1): the README names the routes of the
// staff password reset, its OTP purpose, its Redis key prefixes, its audit actions, the rule after
// a reset, the 2 session routes of the warning and the console setting of the warning.
// .env.example has the setting as a comment line, so the key list of TC-R1-05-78 does not change.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const README = readFileSync(join(repoRoot, 'README.md'), 'utf8');
const ENV_EXAMPLE = readFileSync(join(repoRoot, '.env.example'), 'utf8');

// The cells of a Markdown table row, without the outer bars and spaces.
function cellsOf(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

const ROWS = README.split('\n')
  .filter((line) => line.trim().startsWith('|'))
  .map(cellsOf);

describe('the README of the staff password reset and the session warning', () => {
  it('TC-R1-45-07 the README names the reset routes, the purpose, the Redis keys, the audit actions, the session routes and the warning setting', () => {
    for (const text of [
      '/admin/v1/password-reset/otp',
      '/admin/v1/password-reset/verify',
      '/admin/v1/password-reset/complete',
      'staff_password_reset',
      'staff:reset:req:',
      'staff:reset:ver:',
      'staff.password_reset_requested',
      'staff.password_reset',
      'staff.session_extended',
      'GET /admin/v1/session',
      'POST /admin/v1/session/extend',
      'CONSOLE_SESSION_WARNING_SECONDS',
    ]) {
      expect(README, text).toContain(text);
    }
    // The 2 key prefixes are in the table of the Redis keys.
    for (const prefix of ['staff:reset:req:', 'staff:reset:ver:']) {
      expect(
        ROWS.some((cells) => cells[0]?.includes(prefix)),
        prefix,
      ).toBe(true);
    }
    // The row of the setting has its bounds and its default.
    const setting = ROWS.filter((cells) => cells[0] === '`CONSOLE_SESSION_WARNING_SECONDS`');
    expect(setting).toHaveLength(1);
    const row = (setting[0] ?? []).join(' | ');
    for (const value of ['30', '600', '300']) expect(row).toMatch(new RegExp(`\\b${value}\\b`));
    // The rule after a reset: 1 sentence with the end of the sessions and the trusts, and the 2FA.
    const sentences = README.split(/(?<=\.)\s+/);
    expect(
      sentences.some(
        (sentence) =>
          /ends all sessions and all trusted devices/.test(sentence) && /still asks/.test(sentence),
      ),
    ).toBe(true);
    // TC-R1-07-05: there is still no reset route for one staff account by its ID.
    expect(README).not.toContain('/admin/v1/staff/:id/password-reset');
  });

  it('TC-R1-45-07 .env.example has the warning setting as a comment line with its default', () => {
    expect(ENV_EXAMPLE).toMatch(/^# CONSOLE_SESSION_WARNING_SECONDS=300$/m);
  });
});
