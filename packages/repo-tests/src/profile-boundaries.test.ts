// R1-12 (design §5.1 and §16, legacy problem 1): the code of the profile and of the masters reads
// no table of another module, and each SQL statement is a fixed `sql` template with parameters.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

const PROFILE_SOURCE = 'packages/profile/src';
// R1-107: the routes of the master data in the admin group (planner decision P8).
const MASTER_DATA = 'apps/api/src/master-data';
const DIRS = [PROFILE_SOURCE, 'apps/api/src/profile', 'apps/api/src/masters', MASTER_DATA];
const FORBIDDEN = [
  'candidate_account',
  'summary_outbox',
  'console.log',
  'sql.raw(',
  'sql.lit(',
  'sql.id(',
  'sql.ref(',
  'sql.table(',
];
const STATEMENT = /\b(select|insert|update|delete) /i;
const PROFILE_TABLES =
  /candidate_profile|police_station|subdivision|district|commissionerate|\bstate\b/;
// The code before a template of the Kysely tag: sql or sql<...> directly before the backtick.
const AFTER_SQL = /(^|[^\w.$])sql(<[^`]*>)?$/;

// The .ts files of a folder of the repository, relative to the repository root.
function sourcesOf(dir: string): string[] {
  return readdirSync(join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => join(entry.parentPath, entry.name).slice(repoRoot.length).split('\\').join('/'))
    .sort();
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

interface Template {
  before: string; // the code before the opening backtick
  body: string; // the text of the template; each ${...} is written as ${}
}

// The template texts of a TypeScript text, also the templates inside a ${...}. Comments, quoted
// texts and regular expressions with a backtick are not read as templates (the sources of these
// folders have no regular expression with a backtick, quote or slash pair that looks like a
// comment).
function templatesOf(source: string): Template[] {
  const templates: Template[] = [];
  // Each open template: the start of its body and its text so far. depth: the open braces of the
  // code of the ${...} of the template.
  const open: { start: number; body: string; braces: number }[] = [];
  let i = 0;
  const inCode = () => open.length === 0 || (open.at(-1)?.braces ?? 0) > 0;
  while (i < source.length) {
    const ch = source[i] ?? '';
    const top = open.at(-1);
    if (!inCode() && top !== undefined) {
      // In the text of a template.
      if (ch === '\\') {
        top.body += source.slice(i, i + 2);
        i += 2;
      } else if (ch === '`') {
        templates.push({ before: source.slice(0, top.start - 1), body: top.body });
        open.pop();
        i += 1;
      } else if (ch === '$' && source[i + 1] === '{') {
        top.body += '${}';
        top.braces = 1;
        i += 2;
      } else {
        top.body += ch;
        i += 1;
      }
      continue;
    }
    // In code.
    if (ch === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i);
      i = end === -1 ? source.length : end;
    } else if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
    } else if (ch === "'" || ch === '"') {
      let j = i + 1;
      while (j < source.length && source[j] !== ch && source[j] !== '\n') {
        j += source[j] === '\\' ? 2 : 1;
      }
      i = j + 1;
    } else if (ch === '`') {
      open.push({ start: i + 1, body: '', braces: 0 });
      i += 1;
    } else {
      if (top !== undefined && ch === '{') top.braces += 1;
      if (top !== undefined && ch === '}') top.braces -= 1;
      i += 1;
    }
  }
  return templates;
}

// The specifiers and the imported names of each import and export with "from".
function importsOf(source: string): { from: string; names: string[]; star: boolean }[] {
  const pattern = /^\s*(?:import|export)\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/gm;
  return [...source.matchAll(pattern)].map((match) => {
    const clause = match[1] ?? '';
    const names = [...clause.matchAll(/\{([^}]*)\}/g)]
      .flatMap((group) => (group[1] ?? '').split(','))
      .map((item) =>
        item
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)[0]
          ?.trim(),
      )
      .filter((name): name is string => name !== undefined && name !== '');
    return { from: match[2] ?? '', names, star: clause.includes('*') };
  });
}

describe('the boundaries of the profile code', () => {
  it('TC-R1-12-12 (support) the template reader finds templates, not comments or quoted texts', () => {
    const source = [
      '// a comment with `select x from district`',
      "const a = 'a quoted `select` text';",
      '/* a block `delete from y` */',
      'const b = sql<{ code: string }>`select code from district where code = ${code}`;',
      'const c = `outer ${f(`inner`)} end`;',
    ].join('\n');
    expect(templatesOf(source).map((t) => t.body)).toEqual([
      'select code from district where code = ${}',
      'inner',
      'outer ${} end',
    ]);
    expect(templatesOf(source)[0]?.before.endsWith('sql<{ code: string }>')).toBe(true);
    expect(importsOf("import { a, type B, c as d } from '@prb/db';")).toEqual([
      { from: '@prb/db', names: ['a', 'B', 'c'], star: false },
    ]);
  });

  it('TC-R1-12-12 the profile code reads no table of another module and has no dynamic SQL', () => {
    const files: string[] = [];
    for (const dir of DIRS) {
      expect(existsSync(join(repoRoot, dir)), dir).toBe(true);
      const found = sourcesOf(dir);
      expect(found.length, dir).toBeGreaterThan(0);
      files.push(...found);
    }

    // No forbidden text.
    const forbidden = files.flatMap((file) =>
      FORBIDDEN.filter((word) => text(file).includes(word)).map((word) => `${file}: ${word}`),
    );
    expect(forbidden).toEqual([]);

    // Each template with a statement word starts directly after sql or sql<...>.
    const statements = files.flatMap((file) =>
      templatesOf(text(file))
        .filter((template) => STATEMENT.test(template.body))
        .map((template) => ({ file, ...template })),
    );
    expect(statements.length).toBeGreaterThan(0);
    const notSql = statements.filter((template) => !AFTER_SQL.test(template.before));
    expect(notSql.map((template) => `${template.file}: ${template.body}`)).toEqual([]);

    // No quoted text with a statement word next to +.
    const word = '(?:select|insert|update|delete)\\b';
    const joined = new RegExp(
      `(['"\`])[^'"\`]*\\b${word}[^'"\`]*\\1\\s*\\+|\\+\\s*(['"\`])[^'"\`]*\\b${word}`,
      'i',
    );
    const concatenated = files.flatMap((file) =>
      codeLinesOf(text(file))
        .filter((line) => joined.test(line.text))
        .map((line) => `${file}:${String(line.line)}`),
    );
    expect(concatenated).toEqual([]);

    // No drive code of @prb/db, no @prb/drives and no @prb/summary.
    const imports = files.flatMap((file) =>
      importsOf(text(file)).map((item) => ({ file, ...item })),
    );
    expect(imports.length).toBeGreaterThan(0);
    const bad = imports.filter(
      (item) =>
        (item.from === '@prb/db' &&
          (item.star || item.names.some((name) => /drive/i.test(name)))) ||
        /^@prb\/(drives|summary)(\/|$)/.test(item.from),
    );
    expect(bad.map((item) => `${item.file}: ${item.from}`)).toEqual([]);

    // Only packages/profile/src has SQL for the profile and the master tables.
    const withTables = files.filter((file) =>
      templatesOf(text(file)).some(
        (template) => AFTER_SQL.test(template.before) && PROFILE_TABLES.test(template.body),
      ),
    );
    expect(withTables.length).toBeGreaterThan(0);
    expect(withTables.filter((file) => !file.startsWith(`${PROFILE_SOURCE}/`))).toEqual([]);
  });

  it('TC-R1-12-102 (unit) only the loader and the master data of the admin group read the commissionerate', () => {
    const word = /commissionerate/i;
    // No source of apps/api/src has the text (any letter case), apart from the folder of the
    // master data of the admin group (R1-107, P8).
    const others = sourcesOf('apps/api/src').filter((file) => !file.startsWith(`${MASTER_DATA}/`));
    expect(others.length).toBeGreaterThan(0);
    expect(others.filter((file) => word.test(text(file)))).toEqual([]);
    // Only the list of the groups imports from that folder, so no candidate code uses it.
    expect(others.filter((file) => /['"`][^'"`\n]*\/master-data\//.test(text(file)))).toEqual([
      'apps/api/src/groups.ts',
    ]);
    const groups = text('apps/api/src/groups.ts');
    const candidate = /candidate: \[([^\]]*)\]/.exec(groups)?.[1] ?? '';
    expect(candidate).toContain('MastersModule');
    expect(candidate).not.toContain('MasterDataModule');
    // The profile view and store and the masters store do not read it.
    for (const file of [
      `${PROFILE_SOURCE}/profile/view.ts`,
      `${PROFILE_SOURCE}/profile/store.ts`,
      `${PROFILE_SOURCE}/masters/store.ts`,
    ]) {
      expect(word.test(text(file)), file).toBe(false);
    }
    // The loader has it: the test reads the right folder.
    expect(word.test(text(`${PROFILE_SOURCE}/masters/loader.ts`))).toBe(true);
  });
});
