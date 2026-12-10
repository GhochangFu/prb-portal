// R1-50 (TC-R1-50-39): the README names the permission duplicate.unlink, the unlink route, the
// reason codes, the audit action, the log event and the rule of the active links. The item adds no
// setting, so .env.example does not change.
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

describe('the README of the unlink', () => {
  it('TC-R1-50-39 the README names the permission, the route, the reason codes and the audit action of the unlink, and .env.example has no new setting', () => {
    // The row of the catalogue table (the audit action table has a row with the same first cell).
    const rows = ROWS.filter(
      (cells) => cells[0] === '`duplicate.unlink`' && cells[1]?.startsWith('all') === true,
    );
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row?.[1]).toMatch(/^all\b/);
    expect(row?.[2]).toContain('`super_admin`');
    expect(row?.[2]).toContain('`prb_admin`');
    expect(row?.[2]).not.toContain('`prb_user`');

    const admin = ROWS.filter((cells) => cells[0] === '`prb_admin`');
    expect(admin).toHaveLength(1);
    expect(admin[0]?.[1]).toContain('`duplicate.unlink`');

    const start = README.indexOf('## Duplicate check');
    expect(start).toBeGreaterThanOrEqual(0);
    const end = README.indexOf('\n## ', start + 1);
    const section = README.slice(start, end < 0 ? undefined : end);
    for (const text of [
      'POST /admin/v1/duplicates/:id/unlink',
      'different_person',
      'wrong_decision',
      'data_entry_error',
      '`other`',
      'duplicate.unlink',
      'duplicate_unlinked',
      'duplicate_not_linked',
      'reason_code_invalid',
      'stillLinked',
      '0011_candidate_unlink',
      'follows only the active links',
    ]) {
      expect(section, text).toContain(text);
    }

    // \bunlink: the audit setting AUDIT_UNLINKED_MAX_AGE_MINUTES (R1-03) is not a setting of R1-50.
    const settings = ENV_EXAMPLE.split('\n').filter((line) => /\bunlink|duplicate/i.test(line));
    expect(settings).toEqual([]);
  });
});
