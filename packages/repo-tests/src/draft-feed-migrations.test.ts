// R1-23 Task 2b (owner decision 2026-12-15, item plan L10 to L12, L17): the migration files of
// the draft feed. Drive 0014 adds triggers and 1 trigger function only (no table, no column, no
// grant to prb_app); central 0017 only lets application_no be null for a negative id.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const MIGRATIONS = join(repoRoot, 'packages/db/migrations');
const DRIVE_FILE = 'drive/0014_draft_summary_outbox.sql';
const CENTRAL_FILE = 'central/0017_summary_draft.sql';

// The text without `--` comments, each run of white space as 1 space, trimmed, lower case.
function statementsOf(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// The header of the function: the text from `create function <name>(` to the first `$$`.
function headerOf(text: string, name: string): string {
  const start = text.indexOf(`create function ${name}(`);
  if (start < 0) return '';
  const open = text.indexOf('$$', start);
  return open < 0 ? '' : text.slice(start, open);
}

function bodyOf(text: string, name: string): string {
  const start = text.indexOf(`create function ${name}(`);
  if (start < 0) return '';
  const open = text.indexOf('$$', start);
  const close = text.indexOf('$$', open + 2);
  if (open < 0 || close < 0) return '';
  return text.slice(open + 2, close);
}

describe('the migration files of the draft feed (R1-23)', () => {
  it('TC-R1-23-47 (migrations) drive 0014 adds no table, no column and no grant', () => {
    expect(existsSync(join(MIGRATIONS, DRIVE_FILE))).toBe(true);
    const text = readFileSync(join(MIGRATIONS, DRIVE_FILE), 'utf8');
    const statements = statementsOf(text);
    expect(statements).not.toMatch(/\bcreate table\b/);
    expect(statements).not.toMatch(/\balter table\b/);
    expect(statements).not.toMatch(/\badd column\b/);
    expect(statements).not.toMatch(/\bgrant\b/);
    expect(statements).not.toMatch(/\bprb_app\b/);

    const header = statementsOf(headerOf(text, 'draft_summary_outbox_write'));
    expect(header).toContain('security definer');
    expect(header).toContain('set search_path = public, pg_temp');
    expect(header).toContain("set timezone = 'utc'");
    const body = bodyOf(text, 'draft_summary_outbox_write');
    expect(body).toMatch(/\bbegin\b/);
    expect(body).not.toMatch(/\bexecute\b/i);
    expect(body).not.toMatch(/\bformat\s*\(/i);
    expect(statements).toContain('revoke all on function draft_summary_outbox_write() from public');
    // The 3 triggers: the start, the delete and the submit (L17); none for a save.
    expect(statements).toMatch(
      /create trigger \w+ after insert on application_draft for each row execute function draft_summary_outbox_write\(\)/,
    );
    expect(statements).toMatch(
      /create trigger \w+ after delete on application_draft for each row execute function draft_summary_outbox_write\(\)/,
    );
    expect(statements).toMatch(
      /create trigger \w+ after update of submitted_at on application_draft for each row when \(old\.submitted_at is null and new\.submitted_at is not null\) execute function draft_summary_outbox_write\(\)/,
    );
    expect(statements.match(/create trigger/g)).toHaveLength(3);
  });

  it('TC-R1-23-47 (migrations) central 0017 only changes application_no and adds its check', () => {
    expect(existsSync(join(MIGRATIONS, CENTRAL_FILE))).toBe(true);
    const text = readFileSync(join(MIGRATIONS, CENTRAL_FILE), 'utf8');
    expect(statementsOf(text)).toBe(
      'alter table candidate_summary alter column application_no drop not null, ' +
        'add constraint candidate_summary_application_no_check ' +
        'check (application_no is not null or application_id < 0);',
    );
  });
});
