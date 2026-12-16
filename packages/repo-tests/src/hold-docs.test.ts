// R1-68 (TC-R1-68-76): the README names the permission hold.decide, the routes of the held
// applications, the states of a hold, the worker step hold-check, its tables and migrations, the
// audit actions and the log lines. The item adds no setting, so .env.example does not change.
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

// The text of the section with the heading, up to the next heading of level 2.
function sectionOf(heading: string): string {
  const start = README.indexOf(`\n${heading}\n`);
  expect(start, heading).toBeGreaterThanOrEqual(0);
  const end = README.indexOf('\n## ', start + 1);
  return README.slice(start, end < 0 ? undefined : end);
}

describe('the README of the held applications', () => {
  it('TC-R1-68-76 the README names the permission, the routes, the states, the worker step and the audit actions of the held applications, and .env.example has no new setting', () => {
    // The row of the catalogue table: the scopes and the roles.
    const rows = ROWS.filter((cells) => cells[0] === '`hold.decide`' && cells.length >= 3);
    const catalogue = rows.filter((cells) => /\ball\b/.test(cells[1] ?? ''));
    expect(catalogue).toHaveLength(1);
    const [row] = catalogue;
    expect(row?.[1]).toMatch(/\ball\b/);
    expect(row?.[1]).toMatch(/\bdrive\b/);
    for (const role of ['`super_admin`', '`prb_admin`']) expect(row?.[2]).toContain(role);
    // The built-in mark: the row of the role prb_admin names the permission.
    const admin = ROWS.filter((cells) => cells[0] === '`prb_admin`');
    expect(admin).toHaveLength(1);
    expect(admin[0]?.[1]).toContain('`hold.decide`');

    const holds = sectionOf('## Held applications');
    for (const text of [
      '/admin/v1/drives/',
      '/holds',
      '/decision',
      'held',
      'cancelled',
      'open',
      'released',
      'lifted',
      'hold-check',
      'hold_check_work',
      'application_hold',
      'application.held',
      'application.hold_changed',
      'application.hold_lifted',
      'application.hold_decided',
      'application_hold.list_read',
      'application_hold.read',
      'hold.check',
      '0016_application_hold',
      '0024_hold_check_work',
      'application_held',
      'hold_check_failed',
      'hold_admin_error',
    ]) {
      expect(holds, text).toContain(text);
    }
    expect(sectionOf('## The admin console')).toContain('/holds');

    const settings = ENV_EXAMPLE.split('\n').filter((line) => /hold/i.test(line));
    expect(settings).toEqual([]);
  });
});
