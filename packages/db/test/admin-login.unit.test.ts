// R1-117: the audit function texts for the login prb_admin (TC-R1-117-15). No database: the
// migration files and the lists of audit-triggers.ts only.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_LOGIN_DRIVE_MIGRATION,
  ADMIN_LOGIN_MIGRATION,
  auditFunctionDigest,
  auditRecordChangeSource,
  AUDIT_REDACTED_COLUMNS,
  CONTACT_REQUEST_MIGRATION,
  REDACTION_LISTS,
  REDACTION_MIGRATION,
  redactionListFor,
} from '../src/audit-triggers.js';

function filesOf(kind: 'central' | 'drive'): string[] {
  return readdirSync(new URL(`../migrations/${kind}/`, import.meta.url));
}
function textOf(kind: 'central' | 'drive', name: string): string {
  return readFileSync(new URL(`../migrations/${kind}/${name}.sql`, import.meta.url), 'utf8');
}
function oneSpace(text: string): string {
  return text.replace(/[ \t\n\r\f\v]+/g, ' ').trim();
}
function bodyOf(text: string, name: string): string {
  const head = text.indexOf(`create or replace function ${name}(`);
  expect(head, name).toBeGreaterThanOrEqual(0);
  const start = text.indexOf('$$', head) + 2;
  return text.slice(start, text.indexOf('$$', start));
}

const BOTH = ['prb_app', 'prb_admin'] as const;
const CENTRAL = { kind: 'central', name: ADMIN_LOGIN_MIGRATION, old: CONTACT_REQUEST_MIGRATION };
const DRIVE = { kind: 'drive', name: ADMIN_LOGIN_DRIVE_MIGRATION, old: REDACTION_MIGRATION };

describe('the migration files of the login prb_admin', () => {
  it('TC-R1-117-15 the files, the lists and the digests agree', () => {
    for (const { kind, name, old } of [CENTRAL, DRIVE] as const) {
      const text = textOf(kind as 'central' | 'drive', name);
      const list = REDACTION_LISTS.find((l) => l.migration === name);
      const before = REDACTION_LISTS.find((l) => l.migration === old);
      expect(list?.logins, name).toEqual(BOTH);
      expect(before?.logins, old).toEqual(['prb_app']);
      // The redacted columns do not change.
      expect(list?.columns).toEqual(before?.columns);
      const source = auditRecordChangeSource(list?.columns, list?.logins);
      expect(oneSpace(bodyOf(text, 'audit_record_change'))).toBe(oneSpace(source));
      expect(list?.digest).toBe(auditFunctionDigest(source));
      expect(bodyOf(text, 'audit_trigger_problems')).toContain(`'${list?.digest ?? 'none'}'`);
      expect(source.split("session_user in ('prb_app', 'prb_admin')")).toHaveLength(3);
      expect(source).not.toContain("session_user = 'prb_app'");
      // The function text changes only where it names the login.
      expect(
        source.replaceAll("session_user in ('prb_app', 'prb_admin')", "session_user = 'prb_app'"),
      ).toBe(auditRecordChangeSource(before?.columns, before?.logins));
      // No right and no table in the file.
      expect(text.toLowerCase()).not.toMatch(/^\s*(grant|alter|create table|drop)\b/m);
    }
    // The 2 files have the same delete guard.
    expect(bodyOf(textOf('central', ADMIN_LOGIN_MIGRATION), 'audit_require_context')).toBe(
      bodyOf(textOf('drive', ADMIN_LOGIN_DRIVE_MIGRATION), 'audit_require_context'),
    );
  });

  it('TC-R1-117-15 (names) the file name selects the list of the database', () => {
    expect(filesOf('central')).not.toContain(`${ADMIN_LOGIN_DRIVE_MIGRATION}.sql`);
    expect(filesOf('drive')).not.toContain(`${ADMIN_LOGIN_MIGRATION}.sql`);
    const names = (kind: 'central' | 'drive'): Set<string> =>
      new Set(filesOf(kind).map((file) => file.replace(/\.sql$/, '')));
    expect(redactionListFor(names('central'))?.migration).toBe(ADMIN_LOGIN_MIGRATION);
    expect(redactionListFor(names('central'))?.columns).toEqual(AUDIT_REDACTED_COLUMNS);
    expect(redactionListFor(names('drive'))?.migration).toBe(ADMIN_LOGIN_DRIVE_MIGRATION);
  });

  it('TC-R1-117-15 (logins) a login name that is not a plain name is refused', () => {
    expect(() => auditRecordChangeSource([], ["x' or '1'='1"])).toThrow();
    expect(() => auditRecordChangeSource([], [])).toThrow();
  });

  it('TC-R1-117-19 a later redaction list of a database keeps each column of the list before it', () => {
    for (const kind of ['central', 'drive'] as const) {
      const files = new Set(filesOf(kind));
      const lists = REDACTION_LISTS.filter((l) => files.has(`${l.migration}.sql`));
      expect(lists.length, kind).toBeGreaterThan(1);
      // The order of the lists is the order of the files: the newest applied list is the last one.
      const names = lists.map((l) => l.migration);
      expect(names).toEqual([...names].sort());
      for (const [index, list] of lists.entries()) {
        const before = lists[index - 1]?.columns ?? [];
        expect(list.columns, `${kind} ${list.migration}`).toEqual(
          expect.arrayContaining([...before]),
        );
      }
    }
  });
});
