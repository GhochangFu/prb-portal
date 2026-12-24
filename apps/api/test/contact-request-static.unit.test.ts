// Static checks of the new source files of the contact change by staff (R1-105): no dynamic SQL,
// no name of the account table, and no log line with a value of a person or of a request.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

// The folder, and the start of the file names (all files with '').
const SCANNED: [string, RegExp][] = [
  ['packages/contact-requests/src', /./],
  ['packages/notify/src/otp', /^pair\./],
  ['apps/api/src/contact-request', /./],
  ['apps/api/src/staff/session', /^(?:recent-factor|second-factor)/],
];
const RAW_SQL = ['sql.raw(', 'sql.lit(', 'sql.id(', 'sql.ref(', 'sql.table(', '.unsafe('];
// The keys that a log line must not have.
const NOT_LOGGED = new Set([
  'body',
  'mobile',
  'email',
  'code',
  'dateOfBirth',
  'registrationNo',
  'proofReference',
  'recipient',
]);
// A spread in a log object that gives only the name and the code of an error.
const SPREAD = /^\.\.\.errorFields\([\w.]+\)$/;

const COMMENTS = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;
// A string or a template with words of SQL.
const SQL_TEXT =
  /\b(?:select\s|insert\s+into|update\s+\S+\s+set|delete\s+from|from\s+(?:public\.)?\w|where\s)/i;
const TEXT = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;

interface Source {
  file: string;
  text: string; // with no comment
}

function sources(): Source[] {
  return SCANNED.flatMap(([folder, names]) => {
    const dir = join(ROOT, folder);
    return readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
      .filter((name) => names.test(name))
      .map((name) => ({
        file: relative(ROOT, join(dir, name)).split('\\').join('/'),
        text: readFileSync(join(dir, name), 'utf8').replace(COMMENTS, ''),
      }));
  });
}

// The SQL texts that are joined with + to another value.
function joinedSql(text: string): string[] {
  return [...text.matchAll(TEXT)]
    .filter((match) => {
      if (!SQL_TEXT.test(match[0])) return false;
      const before = text.slice(0, match.index).trimEnd();
      const after = text.slice(match.index + match[0].length).trimStart();
      return before.endsWith('+') || before.endsWith('+=') || after.startsWith('+');
    })
    .map((match) => match[0].slice(0, 40));
}

// The text from the start to the bracket that closes the open one before the start.
function insideOf(text: string, start: number): string {
  let depth = 1;
  let at = start;
  while (depth > 0 && at < text.length) {
    if ('({['.includes(text.charAt(at))) depth += 1;
    if (')}]'.includes(text.charAt(at))) depth -= 1;
    at += 1;
  }
  return text.slice(start, at - 1);
}

// The arguments of each logger call: the text between its 2 round brackets.
function loggerCalls(text: string): string[] {
  return [...text.matchAll(/\blogger\s*\??\.\s*[a-z]+\(/g)].map((match) =>
    insideOf(text, match.index + match[0].length).trim(),
  );
}

// The parts of a text at depth 0, split at each comma.
function partsOf(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of text) {
    if ('({['.includes(char)) depth += 1;
    if (')}]'.includes(char)) depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim() !== '') parts.push(current.trim());
  return parts;
}

// The problems of the members of an object literal: a key that must not be there, a value that reads
// such a key, and another spread. The members of the spread of a constant object of the same file
// (`const name = { ... }`) are checked too.
function memberProblems(text: string, members: string): string[] {
  return partsOf(members).flatMap((member) => {
    if (member.startsWith('...')) {
      if (SPREAD.test(member)) return [];
      const name = member.slice(3);
      const objects = [...text.matchAll(/\bconst (\w+) = \{/g)].filter(
        (match) => match[1] === name,
      );
      if (objects.length === 0) return [`the spread ${member}`];
      return objects.flatMap((match) =>
        memberProblems(text, insideOf(text, match.index + match[0].length)),
      );
    }
    const [key = '', ...value] = member.split(':');
    // errorCode is the code of an error (a fixed name), not a code of a message.
    const read = key.trim() === 'errorCode' ? '' : /\.(\w+)$/.exec(value.join(':').trim())?.[1];
    return [key.trim(), read ?? '']
      .filter((name) => NOT_LOGGED.has(name))
      .map((name) => `the key ${name}`);
  });
}

// The problems of the logger calls: another form than ({ fields }, 'a fixed text'), and the problems
// of the fields.
function logProblems(text: string): string[] {
  return loggerCalls(text).flatMap((call) => {
    const [fields = '', message = '', ...rest] = partsOf(call);
    if (!fields.startsWith('{') || !/^'[^']*'$/.test(message) || rest.length > 0) {
      return ['a logger call with another form than ({ fields }, text)'];
    }
    return memberProblems(text, fields.slice(1, -1));
  });
}

describe('the source files of the contact change by staff', () => {
  it('TC-R1-105-08 no raw SQL, no SQL joined with +, no name of the account table', () => {
    const files = sources();
    for (const [folder] of SCANNED) {
      expect(
        files.some((source) => source.file.startsWith(folder)),
        folder,
      ).toBe(true);
    }
    expect(files.length).toBeGreaterThan(20);
    for (const { file, text } of files) {
      for (const word of [...RAW_SQL, 'candidate_account']) {
        expect(text.includes(word), `${file}: ${word}`).toBe(false);
      }
      expect(joinedSql(text), file).toEqual([]);
    }
  });

  it('TC-R1-105-08 no logger call gets a value of the person or of the request', () => {
    const files = sources();
    expect(files.flatMap(({ text }) => loggerCalls(text)).length).toBeGreaterThan(10);
    for (const { file, text } of files) expect(logProblems(text), file).toEqual([]);
  });

  it('TC-R1-105-08 the checks find each forbidden form', () => {
    expect(joinedSql("const q = 'select id from t where a = ' + id;")).toHaveLength(1);
    expect(joinedSql('q = head + `delete from t`;')).toHaveLength(1);
    expect(joinedSql('const q = sql`select id from t where a = ${id}`;')).toEqual([]);
    for (const call of [
      "logger.info({ event: 'x', mobile }, 'x')",
      "logger.info({ event: 'x', to: account.mobile }, 'x')",
      "logger.warn({ event: 'x', ...input }, 'x')",
      "const f = { id, email: account.id }; logger.warn({ event: 'x', ...f }, 'x')",
      "logger.error(error, 'x')",
      "logger.info({ event: 'x' }, `x ${code}`)",
      "logger.info({ event: 'x', code: 1 }, 'x')",
    ]) {
      expect(logProblems(call), call).toHaveLength(1);
    }
    const good = "this.logger.error({ event: 'x', ...errorFields(error), requestId }, 'x')";
    expect(logProblems(good)).toEqual([]);
    const local = "const f = { accountId: account.id }; logger.info({ event: 'x', ...f }, 'x')";
    expect(logProblems(local)).toEqual([]);
  });
});
