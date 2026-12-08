// R1-07: the redaction steps of the audit trigger (TC-R1-07-08, source and digest parts). The list
// of each step in audit-triggers.ts, the body of audit_record_change() in the staff file and the
// digest of its check must agree. No database: the files and the source text only.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AUDIT_REDACTED_COLUMNS,
  auditFunctionDigest,
  auditRecordChangeSource,
  REDACTION_STEPS,
  redactionDigestOf,
  STAFF_ACCOUNT_MIGRATION,
} from '../src/audit-triggers.js';

const FILE = readFileSync(
  new URL(`../migrations/central/${STAFF_ACCOUNT_MIGRATION}.sql`, import.meta.url),
  'utf8',
);
const RUNNER = readFileSync(new URL('../src/audit-triggers.ts', import.meta.url), 'utf8');

const STAFF_COLUMNS = [
  ['candidate_account', 'password_hash'],
  ['staff_account', 'password_hash'],
  ['staff_account', 'totp_secret_enc'],
  ['staff_recovery_code', 'code_hash'],
];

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

// Each text of 64 lower-case hex digits (not only the quoted ones).
function hexTexts(text: string): string[] {
  return [...text.matchAll(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g)].map((m) => m[0]);
}

describe('the redaction steps of the audit trigger', () => {
  it('TC-R1-07-08 (source) the steps, the function text of the staff file and its digest are the same', () => {
    expect(REDACTION_STEPS).toHaveLength(2);
    expect(REDACTION_STEPS[0]).toEqual({
      migration: '0006_audit_redaction',
      columns: [['candidate_account', 'password_hash']],
    });
    expect(REDACTION_STEPS[1]?.migration).toBe(STAFF_ACCOUNT_MIGRATION);
    expect(REDACTION_STEPS[1]?.columns).toEqual(STAFF_COLUMNS);
    expect(AUDIT_REDACTED_COLUMNS).toEqual(STAFF_COLUMNS);

    const source = auditRecordChangeSource(REDACTION_STEPS[1]?.columns);
    expect(auditRecordChangeSource()).toBe(source);
    expect(oneSpace(replacedBody(FILE, 'audit_record_change'))).toBe(oneSpace(source));
    const digest = auditFunctionDigest(source);
    expect(hexTexts(FILE)).toEqual([digest]);
    expect(hexTexts(replacedBody(FILE, 'audit_trigger_problems'))).toEqual([digest]);
    expect(hexTexts(RUNNER)).toEqual([]);

    expect(source).toContain(
      "(values ('candidate_account', 'password_hash'), ('staff_account', 'password_hash'), ('staff_account', 'totp_secret_enc'), ('staff_recovery_code', 'code_hash'))",
    );
    expect(source.toLowerCase()).not.toMatch(/\bexecute\b/);
    expect(source.toLowerCase()).not.toMatch(/\bformat\s*\(/);
    expect(source).not.toContain('--');
    expect(source).not.toContain('/*');
  });

  it('TC-R1-07-08 (digest of a database) redactionDigestOf gives the digest of the newest applied step', () => {
    const step0 = auditFunctionDigest(auditRecordChangeSource(REDACTION_STEPS[0]?.columns));
    const step1 = auditFunctionDigest(auditRecordChangeSource(REDACTION_STEPS[1]?.columns));
    expect(step0).not.toBe(step1);

    const before = ['0001_platform', '0006_audit_redaction', '0007_candidate_account'];
    expect(redactionDigestOf([])).toBe(step0);
    expect(redactionDigestOf(before)).toBe(step0);
    expect(redactionDigestOf(new Set(before))).toBe(step0);
    expect(redactionDigestOf([...before, STAFF_ACCOUNT_MIGRATION])).toBe(step1);
    // The order of the names does not decide: the order of the steps does.
    expect(redactionDigestOf([STAFF_ACCOUNT_MIGRATION, ...before])).toBe(step1);
  });
});
