// R1-28: the audit log view makes no SQL text from a request value (design §16, legacy problem 1).
// The scan reads each .ts file of the API module and of the read functions of @prb/audit. A pool
// of a drive database comes only from the central URL (null) or from readReadyAuditDatabases.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

const FOLDERS = ['apps/api/src/audit-view', 'packages/audit/src/read'];
const FORBIDDEN = ['sql.raw(', 'sql.lit(', 'sql.join(', 'sql.ref(', 'sql.id(', 'sql.table('];
const SQL_WORDS = /select |from audit_|where |order by /i;
const POOL_FILE = 'audit-databases.ts';

function filesOf(folder: string): string[] {
  const root = join(repoRoot, folder);
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts'))
    .map((name) => join(root, name));
}

interface Piece {
  kind: 'template' | 'string';
  tagged: boolean; // a template of the sql tag
  text: string; // the literal text (the parts of a template, with no ${} expression)
  before: string; // the code before the literal (for the tag and a + operator)
  after: string; // the code after the literal (for a + operator)
}

// The string literals and the template literals of a TypeScript text, outside the comments. A
// template in a ${} expression of a template is a piece too.
export function piecesOf(source: string): Piece[] {
  const pieces: Piece[] = [];
  let i = 0;
  const n = source.length;
  const nextCode = (from: number): string => source.slice(from, from + 40).trimStart();

  // Reads code up to the end or the } that closes an expression (depth 0). Gives the index after it.
  function code(stopAtBrace: boolean): void {
    let depth = 0;
    while (i < n) {
      const ch = source[i];
      const next = source[i + 1];
      if (ch === '/' && next === '/') {
        const end = source.indexOf('\n', i);
        i = end === -1 ? n : end;
      } else if (ch === '/' && next === '*') {
        const end = source.indexOf('*/', i + 2);
        i = end === -1 ? n : end + 2;
      } else if (ch === "'" || ch === '"') {
        const start = i;
        i += 1;
        while (i < n && source[i] !== ch) i += source[i] === '\\' ? 2 : 1;
        i += 1;
        pieces.push({
          kind: 'string',
          tagged: false,
          text: source.slice(start + 1, i - 1),
          before: source.slice(Math.max(0, start - 200), start),
          after: nextCode(i),
        });
      } else if (ch === '`') {
        template();
      } else if (ch === '{') {
        depth += 1;
        i += 1;
      } else if (ch === '}') {
        if (stopAtBrace && depth === 0) {
          i += 1;
          return;
        }
        depth -= 1;
        i += 1;
      } else {
        i += 1;
      }
    }
  }

  function template(): void {
    const start = i;
    const before = source.slice(Math.max(0, start - 200), start);
    i += 1;
    let text = '';
    while (i < n && source[i] !== '`') {
      if (source[i] === '\\') {
        text += source.slice(i, i + 2);
        i += 2;
      } else if (source[i] === '$' && source[i + 1] === '{') {
        i += 2;
        text += ' ';
        code(true);
      } else {
        text += source.charAt(i);
        i += 1;
      }
    }
    i += 1;
    pieces.push({
      kind: 'template',
      tagged: /\bsql\s*(<[^`]*>)?\s*$/.test(before),
      text,
      before,
      after: nextCode(i),
    });
  }

  code(false);
  return pieces;
}

describe('the source of the audit log view', () => {
  it('TC-R1-28-03: the audit view makes no SQL text from a request value', () => {
    for (const folder of FOLDERS) {
      expect(filesOf(folder).length, `${folder} has no file`).toBeGreaterThanOrEqual(1);
    }
    const apiFiles = filesOf(FOLDERS[0] ?? '');
    expect(
      apiFiles.some((file) => file.endsWith(POOL_FILE)),
      `${POOL_FILE} is absent`,
    ).toBe(true);

    for (const file of FOLDERS.flatMap(filesOf)) {
      const source = readFileSync(file, 'utf8');
      for (const word of FORBIDDEN) expect(source, `${file}: ${word}`).not.toContain(word);
      expect(source, `${file}: process.env`).not.toContain('process.env');
      for (const piece of piecesOf(source)) {
        if (piece.tagged || !SQL_WORDS.test(piece.text)) continue;
        if (piece.kind === 'template') {
          expect.fail(`${file}: a template literal with SQL text outside the sql tag`);
        }
        const plus = /\+\s*$/.test(piece.before) || piece.after.startsWith('+');
        expect(plus, `${file}: a + expression with SQL text`).toBe(false);
      }
      const isPoolFile = file.endsWith(POOL_FILE) && file.includes('audit-view');
      if (file.includes(join('apps', 'api', 'src', 'audit-view')) && !isPoolFile) {
        expect(source, `${file}: openPool(`).not.toContain('openPool(');
        expect(source, `${file}: openDatabase(`).not.toContain('openDatabase(');
      }
      if (isPoolFile) {
        const code = codeLinesOf(source)
          .map((line) => line.text)
          .join('\n');
        expect(code, `${file}: readReadyAuditDatabases`).toContain('readReadyAuditDatabases');
        for (const name of ['req', 'query', 'filter']) {
          expect(new RegExp(`\\b${name}\\b`).test(code), `${file}: the name ${name}`).toBe(false);
        }
        // null (the central database) or the host, port and database of a row of
        // readReadyAuditDatabases.
        const calls = code.split('openPool(').length - 1;
        const allowed = [
          ...code.matchAll(/openPool\(\s*(null|\{\s*host,\s*port,\s*database\s*\})\s*,/g),
        ].length;
        expect(calls, `${file}: openPool calls`).toBeGreaterThanOrEqual(1);
        expect(allowed, `${file}: the target of each openPool call`).toBe(calls);
      }
    }
  });

  it('R1-28 support: the scan finds SQL text outside the sql tag', () => {
    const pieces = piecesOf(
      [
        '// select a comment',
        "const a = sql`select ${x ? sql`id` : 'where '} from audit_event`;",
        'const b = `select * from t`;',
        "const c = 'order by id' + d;",
        'const e = sql<{ n: number }>`select 1`;',
      ].join('\n'),
    );
    const flagged = pieces.filter((piece) => !piece.tagged && SQL_WORDS.test(piece.text));
    expect(flagged.map((piece) => piece.text)).toEqual([
      'where ',
      'select * from t',
      'order by id',
    ]);
    expect(pieces.filter((piece) => piece.tagged)).toHaveLength(3);
  });
});
