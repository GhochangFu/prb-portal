// R1-105 (design section 5.1): only packages/contact-requests/src has SQL for the table
// contact_request and calls its state functions. The other parts of the portal have the name only
// as an audit action, a purpose of a message or an entry of the redaction list.
import { describe, expect, it } from 'vitest';
import { code, productSources, sourcesOf } from './sources.js';

const OWNER = 'packages/contact-requests/src/';
const STORE_FILE = `${OWNER}store.ts`;

// The forms of a use of the table or of a function: the schema name, a word of SQL before the
// name, a query builder, and a call of a state function.
const USES = [
  /\bpublic\s*\.\s*"?contact_request/i,
  /\b(?:from|join|into|update|table|only|using)\s+"?contact_request\b/i,
  /\b(?:selectFrom|insertInto|updateTable|deleteFrom|mergeInto|\w*Join|table|ref|id)\(\s*['"`](?:public\.)?contact_request\b/,
  /\bcontact_request_[a-z]+\s*\(/i,
];

const usesTable = (source: string): boolean => USES.some((pattern) => pattern.test(source));

describe('the users of the table contact_request', () => {
  it('TC-R1-105-08 (source) only packages/contact-requests/src reads the table contact_request', () => {
    const files = [
      ...productSources(),
      ...['apps/worker/src', 'apps/otp/src'].flatMap(sourcesOf),
    ].filter((file) => !/\.(?:test|spec)\.tsx?$/.test(file));
    expect(files.length).toBeGreaterThan(200);
    const users = files.filter((file) => usesTable(code(file)));
    expect(users.filter((file) => !file.startsWith(OWNER))).toEqual([]);
    expect(users).toContain(STORE_FILE);
  });

  it('TC-R1-105-08 (source) the check finds each form of a use, and no name of an action', () => {
    for (const source of [
      'sql`select id from public.contact_request where id = 1`',
      'sql`select id from contact_request`',
      'sql`select a from x\n join contact_request r on true`',
      'sql`update "contact_request" set state = 1`',
      "db.selectFrom('contact_request')",
      "db.selectFrom('x').innerJoin('public.contact_request', 'a', 'b')",
      'sql`select contact_request_end(1)`',
    ]) {
      expect(usesTable(source), source).toBe(true);
    }
    for (const source of [
      "action: 'contact_request.cancel'",
      "purpose: 'contact_request_done'",
      "['contact_request', 'old_mobile']",
      "templateCode: 'contact_request_done_email'",
    ]) {
      expect(usesTable(source), source).toBe(false);
    }
  });
});
