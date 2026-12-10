// R1-08 (TC-R1-08-73): the README names the permission duplicate.check, the mother's name as a
// field of the match rule, the 3 duplicate routes, the audit actions and the worker step. The item adds no setting, so .env.example does not
// change.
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

describe('the README of the duplicate check', () => {
  it('TC-R1-08-73 the README names the permission, the routes, the audit actions and the worker step, and .env.example has no new setting', () => {
    const rows = README.split('\n')
      .filter((line) => line.trim().startsWith('|'))
      .map(cellsOf)
      .filter((cells) => cells[0] === '`duplicate.check`' && cells[1]?.startsWith('all') === true);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row?.[1]).toMatch(/^all\b/);
    expect(row?.[2]).toContain('`super_admin`');
    expect(row?.[2]).toContain('`prb_user`');

    for (const text of [
      'GET /admin/v1/duplicates',
      'GET /admin/v1/duplicates/:id',
      'POST /admin/v1/duplicates/:id/decision',
      'duplicate.check',
      'duplicate.decide',
      'duplicate-check',
      'duplicate_check_work',
    ]) {
      expect(README, text).toContain(text);
    }

    // The owner answers of 2026-12-10: the mother's name is the 4th field of the match rule.
    const start = README.indexOf('## Duplicate check');
    expect(start).toBeGreaterThanOrEqual(0);
    const end = README.indexOf('\n## ', start + 1);
    const section = README.slice(start, end < 0 ? undefined : end);
    for (const text of [
      "the father's name and the mother's name each have a level of 80 or more",
      "A side with no father's name or no mother's name is not compared",
      'Ganguly',
      'motherName',
      'mother',
    ]) {
      expect(section, text).toContain(text);
    }

    const settings = ENV_EXAMPLE.split('\n').filter((line) => /duplicate/i.test(line));
    expect(settings).toEqual([]);
  });
});
