// R1-07: the redaction list of the staff file (TC-R1-07-08, source and digest parts). The list in
// audit-triggers.ts, the body of audit_record_change() in the staff file and the digest of its
// check must agree. No database: the files and the source text only.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AUDIT_REDACTED_COLUMNS,
  auditFunctionDigest,
  auditRecordChangeSource,
  CANDIDATE_PROFILE_MIGRATION,
  REDACTION_LISTS,
  REDACTION_MIGRATION,
  redactionListFor,
  STAFF_ACCOUNT_MIGRATION,
} from '../src/audit-triggers.js';

const FILE = readFileSync(
  new URL(`../migrations/central/${STAFF_ACCOUNT_MIGRATION}.sql`, import.meta.url),
  'utf8',
);
const RUNNER = readFileSync(new URL('../src/audit-triggers.ts', import.meta.url), 'utf8');

const STAFF_COLUMNS: readonly (readonly [string, string])[] = [
  ['candidate_account', 'password_hash'],
  ['candidate_profile', 'aadhaar_ciphertext'],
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

describe('the redaction list of the staff file', () => {
  it('TC-R1-07-08 (source) the list, the function text of the staff file and its digest are the same', () => {
    expect(STAFF_ACCOUNT_MIGRATION).toBe('0009_staff_account');
    // R1-117: the list of the login prb_admin comes after it, with the same columns.
    const staff = REDACTION_LISTS.find((list) => list.migration === STAFF_ACCOUNT_MIGRATION);
    expect(staff?.migration).toBe(STAFF_ACCOUNT_MIGRATION);
    expect(staff?.columns).toEqual(STAFF_COLUMNS);
    expect(AUDIT_REDACTED_COLUMNS).toEqual(STAFF_COLUMNS);
    // The list of the staff file contains each pair of the list before it.
    const profile = REDACTION_LISTS.find((list) => list.migration === CANDIDATE_PROFILE_MIGRATION);
    for (const pair of profile?.columns ?? []) expect(STAFF_COLUMNS).toContainEqual(pair);

    const source = auditRecordChangeSource(STAFF_COLUMNS);
    expect(auditRecordChangeSource()).toBe(source);
    expect(oneSpace(replacedBody(FILE, 'audit_record_change'))).toBe(oneSpace(source));
    const digest = auditFunctionDigest(source);
    expect(staff?.digest).toBe(digest);
    expect(hexTexts(FILE)).toEqual([digest]);
    expect(hexTexts(replacedBody(FILE, 'audit_trigger_problems'))).toEqual([digest]);
    expect(hexTexts(RUNNER)).toContain(digest);

    expect(oneSpace(source)).toContain(
      "(values ('candidate_account', 'password_hash'), ('candidate_profile', 'aadhaar_ciphertext'), ('staff_account', 'password_hash'), ('staff_account', 'totp_secret_enc'), ('staff_recovery_code', 'code_hash'))",
    );
    expect(source.toLowerCase()).not.toMatch(/\bexecute\b/);
    expect(source.toLowerCase()).not.toMatch(/\bformat\s*\(/);
    expect(source).not.toContain('--');
    expect(source).not.toContain('/*');
  });

  it('TC-R1-07-08 (list of a database) redactionListFor gives the staff list only when the staff file is applied', () => {
    const before = [
      '0001_platform',
      REDACTION_MIGRATION,
      '0007_candidate_account',
      CANDIDATE_PROFILE_MIGRATION,
      '0008_drive_config_version',
    ];
    expect(redactionListFor(new Set(before))?.migration).toBe(CANDIDATE_PROFILE_MIGRATION);
    expect(redactionListFor(new Set([...before, STAFF_ACCOUNT_MIGRATION]))?.migration).toBe(
      STAFF_ACCOUNT_MIGRATION,
    );
    // The order of the names does not decide: the order of the lists does.
    expect(redactionListFor(new Set([STAFF_ACCOUNT_MIGRATION, ...before]))?.migration).toBe(
      STAFF_ACCOUNT_MIGRATION,
    );
    // The staff file sorts after each other central file of a list (the runner order).
    const names = REDACTION_LISTS.map((list) => list.migration);
    expect([...names].sort()).toEqual(names);
    expect(['0008_drive_config_version', STAFF_ACCOUNT_MIGRATION].sort()).toEqual([
      '0008_drive_config_version',
      STAFF_ACCOUNT_MIGRATION,
    ]);
  });
});
