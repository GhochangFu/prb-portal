// R1-105: the redaction list of the contact request file (TC-R1-105-72, source part). The list in
// audit-triggers.ts, the body of audit_record_change() in the file and the digest of its check
// must agree. No database: the files and the source text only.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AUDIT_REDACTED_COLUMNS,
  auditFunctionDigest,
  auditRecordChangeSource,
  CONTACT_REQUEST_MIGRATION,
  REDACTION_LISTS,
  redactionListFor,
  STAFF_ACCOUNT_MIGRATION,
} from '../src/audit-triggers.js';

// The same rule as the check query: each run of ASCII white space is 1 space, no space at the ends.
function oneSpace(text: string): string {
  return text.replace(/[ \t\n\r\f\v]+/g, ' ').trim();
}

// The text between the first 2 `$$` after `create or replace function <name>(`.
function replacedBody(text: string, name: string): string {
  const head = text.indexOf(`create or replace function ${name}(`);
  expect(head, name).toBeGreaterThanOrEqual(0);
  const start = text.indexOf('$$', head) + 2;
  return text.slice(start, text.indexOf('$$', start));
}

describe('the redaction list of the contact request file', () => {
  it('TC-R1-105-72 (source) the list, the function text of the file and its digest are the same', () => {
    expect(CONTACT_REQUEST_MIGRATION).toBe('0031_contact_request');
    // R1-117: the lists of the login prb_admin come after it. The central one has the same columns.
    const list = REDACTION_LISTS.find((l) => l.migration === CONTACT_REQUEST_MIGRATION);
    const staff = REDACTION_LISTS.find((l) => l.migration === STAFF_ACCOUNT_MIGRATION);
    expect(list?.migration).toBe(CONTACT_REQUEST_MIGRATION);
    expect(list?.columns).toEqual([
      ...(staff?.columns ?? []),
      ['contact_request', 'old_mobile'],
      ['contact_request', 'old_email'],
      ['contact_request', 'new_mobile'],
      ['contact_request', 'new_email'],
      ['contact_request', 'proof_reference'],
    ]);
    expect(AUDIT_REDACTED_COLUMNS).toEqual(list?.columns);

    const file = readFileSync(
      new URL(`../migrations/central/${CONTACT_REQUEST_MIGRATION}.sql`, import.meta.url),
      'utf8',
    );
    const source = auditRecordChangeSource(list?.columns, list?.logins);
    const digest = auditFunctionDigest(source);
    expect(list?.digest).toBe(digest);
    expect(oneSpace(replacedBody(file, 'audit_record_change'))).toBe(oneSpace(source));
    expect(file.match(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g)).toEqual([digest]);
    expect(replacedBody(file, 'audit_trigger_problems')).toContain(`'${digest}'`);

    const names = REDACTION_LISTS.map((l) => l.migration);
    const applied = names.slice(0, names.indexOf(CONTACT_REQUEST_MIGRATION) + 1);
    expect(redactionListFor(new Set(applied))).toBe(list);
    expect(redactionListFor(new Set(applied.slice(0, -1)))).toBe(staff);
  });
});
