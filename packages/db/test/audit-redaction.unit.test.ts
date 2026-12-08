// R1-06: the redaction list of the audit trigger (TC-R1-06-10, source part). The list of step 0
// in audit-triggers.ts, the body of audit_record_change() in the 2 files 0006 and the digest of
// their trigger check must agree. No database: the files and the source text only. R1-07: the
// runner computes each digest from its list, so audit-triggers.ts has no digest text.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  auditFunctionDigest,
  auditRecordChangeSource,
  REDACTION_MIGRATION,
  REDACTION_STEPS,
} from '../src/audit-triggers.js';

const FILES = ['central', 'drive'].map((kind) =>
  readFileSync(new URL(`../migrations/${kind}/0006_audit_redaction.sql`, import.meta.url), 'utf8'),
);
const GUARD_FILE = readFileSync(
  new URL('../migrations/central/0005_audit_delete_guard.sql', import.meta.url),
  'utf8',
);
const RUNNER = readFileSync(new URL('../src/audit-triggers.ts', import.meta.url), 'utf8');

// The same rule as the check query: each run of ASCII white space is 1 space, no space at the ends.
function oneSpace(text: string): string {
  return text.replace(/[ \t\n\r\f\v]+/g, ' ').trim();
}

// The text between the first 2 `$$` after `create or replace function <name>(`.
function replacedBody(text: string, name: string): string {
  const head = text.indexOf(`create or replace function ${name}(`);
  expect(head, name).toBeGreaterThanOrEqual(0);
  const start = text.indexOf('$$', head) + 2;
  const end = text.indexOf('$$', start);
  expect(start, name).toBeGreaterThan(1);
  expect(end, name).toBeGreaterThan(start);
  return text.slice(start, end);
}

function digestsIn(text: string): string[] {
  return [...text.matchAll(/'([0-9a-f]{64})'/g)].map((m) => m[1] ?? '');
}

describe('the redaction list of the audit trigger', () => {
  it('TC-R1-06-10 (source) the list, the function text of the 2 files and the digest of the check are the same', () => {
    expect(REDACTION_MIGRATION).toBe('0006_audit_redaction');
    const columns = REDACTION_STEPS[0]?.columns ?? [];
    expect(REDACTION_STEPS[0]?.migration).toBe(REDACTION_MIGRATION);
    expect(columns).toEqual([['candidate_account', 'password_hash']]);

    const source = auditRecordChangeSource(columns);
    const digest = auditFunctionDigest(source);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest).toBe(createHash('sha256').update(oneSpace(source), 'utf8').digest('hex'));

    for (const file of FILES) {
      expect(oneSpace(replacedBody(file, 'audit_record_change'))).toBe(oneSpace(source));
      expect(digestsIn(replacedBody(file, 'audit_trigger_problems'))).toEqual([digest]);
      expect(digestsIn(file)).toEqual([digest]);
    }
    expect(digestsIn(RUNNER)).toEqual([]);

    // The pair is in the body as a fixed value, and the body has no dynamic SQL.
    expect(source).toContain("(values ('candidate_account', 'password_hash'))");
    expect(source.toLowerCase()).not.toMatch(/\bexecute\b/);
    expect(source.toLowerCase()).not.toMatch(/\bformat\s*\(/);

    // No comment in the body: the digest makes each newline 1 space, so code behind a `--` of the
    // checked text could be moved onto the comment line with the same digest (review of Task 2).
    for (const body of [source, auditRecordChangeSource([])]) {
      expect(body).not.toContain('--');
      expect(body).not.toContain('/*');
    }

    // An empty list gives the body of 0005 (no redaction block) and another digest. The 0005 body
    // has line comments; they are removed before the compare (the 0006 body has none).
    const empty = auditRecordChangeSource([]);
    const guardBody = replacedBody(GUARD_FILE, 'audit_record_change').replace(/--[^\n]*/g, '');
    expect(oneSpace(empty)).toBe(oneSpace(guardBody));
    expect(auditFunctionDigest(empty)).not.toBe(digest);

    // 2 pairs: 1 values list with the 2 rows.
    expect(
      auditRecordChangeSource([
        ['candidate_account', 'password_hash'],
        ['t_other', 'secret'],
      ]),
    ).toContain("(values ('candidate_account', 'password_hash'), ('t_other', 'secret'))");
    // A name that is not a plain lower-case SQL name is refused: the text goes into SQL.
    expect(() => auditRecordChangeSource([['candidate_account', "x'), ('y"]])).toThrow();
    expect(() => auditRecordChangeSource([['Candidate', 'password_hash']])).toThrow();

    // The digest rule: ASCII white space only (as [[:space:]] of PostgreSQL), ends trimmed.
    expect(auditFunctionDigest(' a \t\n\r\f\v b ')).toBe(auditFunctionDigest('a b'));
    expect(auditFunctionDigest(`a${String.fromCharCode(0xa0)}b`)).not.toBe(
      auditFunctionDigest('a b'),
    );
  });
});
