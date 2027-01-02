// Static checks of the helpdesk module of the API (R1-25): no SQL, no table name, no write and no
// log of a candidate value. The module reads through @prb/accounts, @prb/summary, @prb/profile and
// @prb/files; only those packages have SQL.
import { readFile, readdir } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const MODULE = new URL('../src/helpdesk/', import.meta.url);
const READS = [
  new URL('../../../packages/accounts/src/store.ts', import.meta.url),
  new URL('../../../packages/summary/src/helpdesk-read.ts', import.meta.url),
];
const DYNAMIC_SQL = ['sql.raw(', 'sql.lit(', 'sql.ref(', 'sql.id(', 'sql.table('];
const FORBIDDEN = [
  ...DYNAMIC_SQL,
  'sql.join(',
  'candidate_account',
  'candidate_profile',
  'candidate_summary',
  'application_file',
  'insert into',
  'update ',
  'delete from',
  'encryptaadhaar',
  'writesection',
  'insertaccount',
  'updatecontact',
];
const LOG_KEYS = new Set([
  'event',
  'errorName',
  'errorCode',
  'accountId',
  'driveCode',
  'requestId',
  'scan', // 1 word of ScanResult (R1-173), never the value of the tag
]);
// A spread in a log object that gives only allowed keys (errorName, errorCode).
const LOG_SPREADS = ['...errorFields(error)'];

// The text of the first argument of each logger call: the object literal after `logger.<level>(`.
function logObjects(text: string): string[] {
  const objects: string[] = [];
  const call = /logger\.[a-z]+\(\s*/g;
  for (let match = call.exec(text); match !== null; match = call.exec(text)) {
    const start = match.index + match[0].length;
    if (text[start] !== '{') {
      objects.push(text.slice(start, start + 40));
      continue;
    }
    let depth = 0;
    for (let at = start; at < text.length; at += 1) {
      if (text[at] === '{') depth += 1;
      if (text[at] === '}') depth -= 1;
      if (depth === 0) {
        objects.push(text.slice(start, at + 1));
        break;
      }
    }
  }
  return objects;
}

// The members of an object literal at depth 1 (a key, a shorthand key or a spread).
function membersOf(object: string): string[] {
  const inner = object.slice(1, -1);
  const members: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of inner) {
    if ('({['.includes(char)) depth += 1;
    if (')}]'.includes(char)) depth -= 1;
    if (char === ',' && depth === 0) {
      members.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim() !== '') members.push(current.trim());
  return members;
}

describe('the helpdesk module of the API', () => {
  it('TC-R1-25-03 the helpdesk module has no SQL, no table name and no log of a candidate value', async () => {
    const names = (await readdir(MODULE)).filter((name) => name.endsWith('.ts'));
    expect(names.length).toBeGreaterThanOrEqual(1);
    for (const name of names) {
      const text = await readFile(new URL(name, MODULE), 'utf8');
      const lower = text.toLowerCase();
      expect(/import\s*\{[^}]*\bsql\b[^}]*\}\s*from\s*'kysely'/.test(text), name).toBe(false);
      for (const word of FORBIDDEN) expect(lower.includes(word), `${name}: ${word}`).toBe(false);
      for (const object of logObjects(text)) {
        expect(object.startsWith('{'), `${name}: a log call with no object`).toBe(true);
        for (const member of membersOf(object)) {
          if (member.startsWith('...')) {
            expect(LOG_SPREADS, `${name}: ${member}`).toContain(member);
            continue;
          }
          const key = member.split(':')[0]?.trim() ?? '';
          expect(LOG_KEYS.has(key), `${name}: the log key ${key}`).toBe(true);
        }
      }
    }
    for (const file of READS) {
      const text = await readFile(file, 'utf8');
      for (const word of DYNAMIC_SQL)
        expect(text.includes(word), `${file.pathname}: ${word}`).toBe(false);
    }
  });
});
