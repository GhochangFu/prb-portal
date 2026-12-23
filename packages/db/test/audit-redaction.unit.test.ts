// R1-06: the redaction list of the audit trigger (TC-R1-06-10, source part). The list in
// audit-triggers.ts, the body of audit_record_change() in the 2 files 0006 and the digest of the
// trigger check must agree. R1-12 (TC-R1-12-11, source part): the same for each redaction list and
// the file of the list; the drive files keep the list of 0006. No database: the files and the
// source text only.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_LOGIN_DRIVE_MIGRATION,
  ADMIN_LOGIN_MIGRATION,
  AUDIT_REDACTED_COLUMNS,
  auditFunctionDigest,
  auditRecordChangeSource,
  CANDIDATE_PROFILE_MIGRATION,
  CONTACT_REQUEST_MIGRATION,
  REDACTION_LISTS,
  STAFF_ACCOUNT_MIGRATION,
  REDACTION_MIGRATION,
  redactionListFor,
} from '../src/audit-triggers.js';

function migrationFile(kind: 'central' | 'drive', name: string): string {
  return readFileSync(new URL(`../migrations/${kind}/${name}.sql`, import.meta.url), 'utf8');
}

const FILES = (['central', 'drive'] as const).map((kind) =>
  migrationFile(kind, REDACTION_MIGRATION),
);
const PASSWORD_PAIR = ['candidate_account', 'password_hash'] as const;
const AADHAAR_PAIR = ['candidate_profile', 'aadhaar_ciphertext'] as const;
const DIGEST_0006 = '8f5dd9d2b8c4a04524eca8a4522207738f70a89a9c1bd6aaf3be5fba322dd7b9';
const GUARD_FILE = readFileSync(
  new URL('../migrations/central/0005_audit_delete_guard.sql', import.meta.url),
  'utf8',
);
const RUNNER = readFileSync(new URL('../src/audit-triggers.ts', import.meta.url), 'utf8');

// The same rule as the check query: each run of ASCII white space is 1 space, no space at the ends.
function oneSpace(text: string): string {
  return text.replace(/[ \t\n\r\f\v]+/g, ' ').trim();
}

// The text between the first 2 `$$` after `create or replace function <name>(` (the name with or
// without the schema public).
function replacedBody(text: string, name: string): string {
  const heads = [
    `create or replace function ${name}(`,
    `create or replace function public.${name}(`,
  ]
    .map((h) => text.indexOf(h))
    .filter((i) => i >= 0);
  const head = heads.length === 0 ? -1 : Math.min(...heads);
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
    expect(REDACTION_LISTS.map((l) => l.migration)).toEqual([
      REDACTION_MIGRATION,
      CANDIDATE_PROFILE_MIGRATION,
      STAFF_ACCOUNT_MIGRATION,
      CONTACT_REQUEST_MIGRATION,
      ADMIN_LOGIN_DRIVE_MIGRATION,
      ADMIN_LOGIN_MIGRATION,
    ]);
    expect(REDACTION_LISTS[0]?.columns).toEqual([PASSWORD_PAIR]);
    // R1-117: the newest list is the central list of the login prb_admin; it starts with the 2
    // pairs of R1-12.
    expect(AUDIT_REDACTED_COLUMNS).toEqual(REDACTION_LISTS.at(-1)?.columns);
    expect(AUDIT_REDACTED_COLUMNS.slice(0, 2)).toEqual([PASSWORD_PAIR, AADHAAR_PAIR]);

    // The defaults give the text of the newest list (gate of R1-117).
    const newest = REDACTION_LISTS.at(-1);
    const source = auditRecordChangeSource();
    expect(auditRecordChangeSource(newest?.columns, newest?.logins)).toBe(source);
    const digest = auditFunctionDigest(source);
    expect(digest).toBe(newest?.digest);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest).toBe(createHash('sha256').update(oneSpace(source), 'utf8').digest('hex'));

    // The 2 files 0006 have the body of list 1 and its digest.
    const first = auditRecordChangeSource(REDACTION_LISTS[0]?.columns, REDACTION_LISTS[0]?.logins);
    for (const file of FILES) {
      expect(oneSpace(replacedBody(file, 'audit_record_change'))).toBe(oneSpace(first));
      expect(digestsIn(replacedBody(file, 'audit_trigger_problems'))).toEqual([DIGEST_0006]);
      expect(digestsIn(file)).toEqual([DIGEST_0006]);
    }
    // The runner source has the digest of each list, oldest first, and no other.
    expect(digestsIn(RUNNER)).toEqual(REDACTION_LISTS.map((l) => l.digest));

    // The pair is in the body as a fixed value, and the body has no dynamic SQL.
    expect(first).toContain("(values ('candidate_account', 'password_hash'))");
    expect(source).toContain(
      "(values ('candidate_account', 'password_hash'), ('candidate_profile', 'aadhaar_ciphertext'), ",
    );
    expect(source.toLowerCase()).not.toMatch(/\bexecute\b/);
    expect(source.toLowerCase()).not.toMatch(/\bformat\s*\(/);

    // No comment in the body: the digest makes each newline 1 space, so code behind a `--` of the
    // checked text could be moved onto the comment line with the same digest (review of Task 2).
    for (const body of [source, first, auditRecordChangeSource([])]) {
      expect(body).not.toContain('--');
      expect(body).not.toContain('/*');
    }

    // An empty list gives the body of 0005 (no redaction block) and another digest. The 0005 body
    // has line comments; they are removed before the compare (the 0006 body has none).
    const empty = auditRecordChangeSource([], REDACTION_LISTS[0]?.logins);
    const guardBody = replacedBody(GUARD_FILE, 'audit_record_change').replace(/--[^\n]*/g, '');
    expect(oneSpace(empty)).toBe(oneSpace(guardBody));
    expect(auditFunctionDigest(empty)).not.toBe(digest);
    expect(auditFunctionDigest(empty)).not.toBe(DIGEST_0006);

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

  it('TC-R1-12-11 (unit) the function body of the R1-12 file is auditRecordChangeSource()', () => {
    const file = migrationFile('central', CANDIDATE_PROFILE_MIGRATION);
    expect(CANDIDATE_PROFILE_MIGRATION).toBe('0008_candidate_profile');
    // R1-07: the staff list comes after the list of this file.
    const last = REDACTION_LISTS.find((list) => list.migration === CANDIDATE_PROFILE_MIGRATION);
    expect(oneSpace(replacedBody(file, 'audit_record_change'))).toBe(
      oneSpace(auditRecordChangeSource(last?.columns, last?.logins)),
    );
    expect(last?.columns).toEqual([
      ['candidate_account', 'password_hash'],
      ['candidate_profile', 'aadhaar_ciphertext'],
    ]);
    for (const list of REDACTION_LISTS) {
      expect(
        auditFunctionDigest(auditRecordChangeSource(list.columns, list.logins)),
        list.migration,
      ).toBe(list.digest);
    }
    expect(REDACTION_LISTS[0]?.digest).toBe(DIGEST_0006);
    expect(last?.digest).toBe(
      auditFunctionDigest(auditRecordChangeSource(last?.columns, last?.logins)),
    );
    // The check of the file has the digest of its list, and no other digest is in the file.
    expect(digestsIn(replacedBody(file, 'audit_trigger_problems'))).toEqual([last?.digest]);
    expect(digestsIn(file)).toEqual([last?.digest]);

    // The newest applied file with a list gives the list.
    expect(redactionListFor(new Set())).toBeUndefined();
    expect(
      redactionListFor(new Set(['0002_audit_log', '0005_audit_delete_guard'])),
    ).toBeUndefined();
    expect(redactionListFor(new Set([REDACTION_MIGRATION, '0007_candidate_account']))).toBe(
      REDACTION_LISTS[0],
    );
    expect(redactionListFor(new Set([REDACTION_MIGRATION, CANDIDATE_PROFILE_MIGRATION]))).toBe(
      last,
    );
  });

  it('TC-R1-12-11 (unit) no drive file has the name of the central list file', () => {
    const drive = readdirSync(new URL('../migrations/drive/', import.meta.url));
    expect(drive).toContain(`${REDACTION_MIGRATION}.sql`);
    expect(drive).not.toContain(`${CANDIDATE_PROFILE_MIGRATION}.sql`);
    const central = readdirSync(new URL('../migrations/central/', import.meta.url));
    expect(central).toContain(`${CANDIDATE_PROFILE_MIGRATION}.sql`);
    expect(
      oneSpace(replacedBody(migrationFile('drive', REDACTION_MIGRATION), 'audit_record_change')),
    ).toBe(
      oneSpace(auditRecordChangeSource(REDACTION_LISTS[0]?.columns, REDACTION_LISTS[0]?.logins)),
    );
  });
});
