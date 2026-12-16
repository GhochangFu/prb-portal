// R1-26 (TC-R1-26-80): the README names the queue page of the console, the new query keys and
// answer keys of the duplicate routes, the read permission duplicate.read and the migration of the
// reason of the confirm. The item adds no setting, so .env.example does not change.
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

describe('the README of the duplicate queue screen', () => {
  it('TC-R1-26-80 the README names the queue page, the new query keys, the new answer keys and the read rule, and .env.example has no new setting', () => {
    // The row of the catalogue table (the audit action table has a row with the same first cell).
    const rows = ROWS.filter(
      (cells) => cells[0] === '`duplicate.read`' && cells[1]?.startsWith('all') === true,
    );
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row?.[1]).toMatch(/^all\b/);
    for (const role of ['`super_admin`', '`prb_admin`', '`prb_user`']) {
      expect(row?.[2]).toContain(role);
    }
    const admin = ROWS.filter((cells) => cells[0] === '`prb_admin`');
    expect(admin).toHaveLength(1);
    expect(admin[0]?.[1]).toContain('`duplicate.read`');

    const duplicates = sectionOf('## Duplicate check');
    for (const text of [
      '/duplicates',
      '`drive`',
      '`olderThanDays`',
      '1 to 365',
      '`total`',
      '`drives`',
      '`unlink`',
      'duplicate.read',
      '0019_candidate_link_reason',
      'link_reason',
      'oldest first',
    ]) {
      expect(duplicates, text).toContain(text);
    }
    expect(sectionOf('## The admin console')).toContain('/duplicates');

    const settings = ENV_EXAMPLE.split('\n').filter((line) => /duplicate/i.test(line));
    expect(settings).toEqual([]);
  });
});
