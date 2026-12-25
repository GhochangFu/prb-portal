// R1-35 (design 16): no dynamic SQL. The whole product source puts text into SQL without a
// parameter only in the files of a fixed list, and each Lua script of Redis has only constants.
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  allProductSources,
  calledName,
  filesWith,
  literalText,
  nodesOf,
  parseText,
  repoFiles,
  treeOf,
} from './security-sources.js';
import { text } from './sources.js';

// The functions of `sql` (Kysely) that put a text or a name into the statement. sql.join is not
// here: it joins fragments of sql and parameters.
const SQL_FUNCTIONS = ['raw', 'id', 'ref', 'table', 'lit', 'literal'];
const SAFE_SQL_FUNCTIONS = ['join', 'val', 'value'];
// The functions of a database client that take a statement as a text or a compiled query.
const CLIENT_FUNCTIONS = [
  'raw',
  'query',
  'unsafe',
  'executeQuery',
  'streamQuery',
  'escapeIdentifier',
  'escapeLiteral',
];

// Each use, as `<function> in <file>`, and why it is safe.
const ALLOWED: Record<string, string> = {
  'sql.raw in packages/db/src/migration-sql.ts':
    'the text of a migration file of this repository; the runner checked its SHA-256',
  'sql.id in packages/db/src/create-drive.ts': 'the database name of driveDatabaseName (a pattern)',
  'sql.id in packages/db/src/drive-column.ts': 'a column name that DRIVE_COLUMN_PATTERN checked',
  'sql.id in packages/db/src/flat-views.ts': 'a name of the catalogue or of VIEW_COLUMN_PATTERN',
  'sql.lit in packages/db/src/flat-views.ts': 'a key that VIEW_COLUMN_PATTERN checked',
  'sql.lit in packages/drive-config/src/draft/store.ts': 'the constant LOCK_KEY',
  'sql.lit in packages/drive-config/src/official-pdf/store.ts': 'the constant LOCK_KEY',
  'sql.lit in packages/drive-config/src/publish/store.ts': 'the constant LOCK_KEY',
  'sql.lit in packages/drive-config/src/record.ts': 'the constant LOCK_KEY',
  '.query( in apps/api/src/health/health.service.ts': "the fixed text 'select 1'",
  '.executeQuery( in packages/db/src/drive-connections.ts':
    'passes on the compiled query of Kysely, with its parameters',
  '.streamQuery( in packages/db/src/drive-connections.ts':
    'passes on the compiled query of Kysely, with its parameters',
};

const HOW_TO =
  'Use a parameter of the sql template. If that is not possible, check the text with a closed ' +
  'pattern and add `<function> in <file>` with the reason to ALLOWED in dynamic-sql.test.ts.';

// Each hit of sqlUses has one of these words.
const SQL_WORDS = new RegExp(`\\b(sql|${CLIENT_FUNCTIONS.join('|')})\\b`);

// The uses in a file. An alias of `sql` gives a use too: the scan could not follow it.
function sqlUses(tree: ts.SourceFile): string[] {
  const uses = new Set<string>();
  for (const node of nodesOf(tree)) {
    if (ts.isImportSpecifier(node) && (node.propertyName ?? node.name).text === 'sql') {
      if (node.propertyName !== undefined) uses.add('an alias of sql');
      continue;
    }
    if (ts.isIdentifier(node) && node.text === 'sql') {
      const parent = node.parent;
      if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
        const name = parent.name.text;
        if (SQL_FUNCTIONS.includes(name)) uses.add(`sql.${name}`);
        else if (!SAFE_SQL_FUNCTIONS.includes(name)) uses.add(`sql.${name} (not known)`);
      } else if (
        (ts.isElementAccessExpression(parent) && parent.expression === node) ||
        (ts.isVariableDeclaration(parent) && parent.initializer === node)
      ) {
        uses.add('an alias of sql');
      }
      continue;
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      const onSql = node.expression.expression.getText(tree) === 'sql';
      if (!onSql && CLIENT_FUNCTIONS.includes(name)) uses.add(`.${name}(`);
    }
  }
  return [...uses];
}

// A dynamic statement of PL/pgSQL (`execute <text>`), not a grant or a trigger.
const PLPGSQL_EXECUTE = /\bexecute\s+(?!function\b|procedure\b|on\b)\S+/gi;

// The migrations that make the audit triggers of each table of the catalogue.
const PLPGSQL_FILES = [
  'packages/db/migrations/central/0002_audit_log.sql',
  'packages/db/migrations/central/0004_notification_log.sql',
  'packages/db/migrations/central/0005_audit_delete_guard.sql',
  'packages/db/migrations/drive/0002_audit_log.sql',
  'packages/db/migrations/drive/0005_audit_delete_guard.sql',
];
// The whole text of an `execute pg_catalog.format(...)`, up to its semicolon.
const PLPGSQL_FORMAT = /\bexecute pg_catalog\.format\([^;]*(?=;)/gi;

function withoutSqlComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--.*$/gm, ' ');
}

// The files with the text of a Lua script, and what the scripts of the file do.
const LUA_FILES: Record<string, string> = {
  'apps/api/src/account/contact-change/contact-limit.scripts.ts': 'limit of new contact values',
  'apps/api/src/account/password/password-limit.scripts.ts': 'limit of password changes',
  'apps/api/src/account/registration/draft.scripts.ts': 'the draft of a registration',
  'apps/api/src/account/session/session.scripts.ts': 'the candidate sessions',
  'apps/api/src/common/login-limit/login-limit.scripts.ts': 'limit of login failures',
  'apps/api/src/common/login-trust/login-trust.scripts.ts': 'the trusted devices',
  'apps/api/src/contact-request/candidate/address-limit.store.ts': 'limit of an address',
  'apps/api/src/staff/session/attempts.scripts.ts': 'limit of staff tries',
  'apps/api/src/staff/session/ip-limit.store.ts': 'limit of an IP address',
  'apps/api/src/staff/session/pending.store.ts': 'the login that waits for the second factor',
  'apps/api/src/staff/session/staff-session.scripts.ts': 'the staff sessions',
  'apps/api/src/staff/session/totp-step.store.ts': 'a TOTP step is used 1 time',
  'packages/accounts/src/login-limit-keys.ts': 'the unlock of an account',
  'packages/accounts/src/login-trust-keys.ts': 'the end of all trusted devices',
  'packages/bot-check/src/counters.ts': 'the counters of the bot check',
  'packages/notify/src/otp/pair.scripts.ts': 'the 2 codes of a contact request',
  'packages/notify/src/otp/scripts.ts': 'the OTP',
};
const LUA_WORDS = /\bredis\b|\b(defineCommand|eval|evalsha|eval_ro|script)\b|_LUA\b/;
const LUA_CALL = /\bredis\.p?call\s*\(/;

describe('dynamic SQL and dynamic Lua', () => {
  const products = allProductSources();

  it('TC-R1-35-19 only the files of the fixed list put text into SQL with no parameter', () => {
    expect(products.length).toBeGreaterThan(500);
    const uses = filesWith(products, SQL_WORDS).flatMap((file) =>
      sqlUses(treeOf(file)).map((use) => `${use} in ${file}`),
    );
    expect(uses.sort(), HOW_TO).toEqual(Object.keys(ALLOWED).sort());

    // The statement of a database client is 1 fixed text (also for a `query` that has a text).
    const health = nodesOf(treeOf('apps/api/src/health/health.service.ts')).filter(
      (node): node is ts.CallExpression =>
        ts.isCallExpression(node) && calledName(node) === 'query',
    );
    expect(health.map((call) => call.arguments.map((arg) => arg.getText()))).toEqual([
      ["'select 1'"],
    ]);
  });

  it('TC-R1-35-19 (PL/pgSQL) only the files of the fixed list make a statement, with quoted names and values', () => {
    const migrations = repoFiles('packages/db/migrations').filter((file) => file.endsWith('.sql'));
    expect(migrations.length).toBeGreaterThan(40);
    const dynamic = migrations.flatMap((file) =>
      (withoutSqlComments(text(file)).match(PLPGSQL_FORMAT) ?? []).map((sql) => ({ file, sql })),
    );
    expect([...new Set(dynamic.map((hit) => hit.file))], HOW_TO).toEqual(PLPGSQL_FILES);
    for (const file of PLPGSQL_FILES) {
      const sql = withoutSqlComments(text(file));
      const own = dynamic.filter((hit) => hit.file === file);
      expect(sql.match(PLPGSQL_EXECUTE), `${file}: only execute format(...)`).toHaveLength(
        own.length,
      );
      for (const hit of own) {
        // The name of the table is quoted (%I). The one %s takes v_args, the key columns of the
        // table from the catalogue, each quoted with %I.
        const formats = [...hit.sql.matchAll(/%./g)].map((match) => match[0]);
        expect(formats.length, hit.sql).toBeGreaterThan(0);
        for (const format of formats) expect(['%I', '%s'], hit.sql).toContain(format);
        if (formats.includes('%s')) expect(hit.sql).toMatch(/v_table\.relname, v_args\)$/);
        else expect(hit.sql).toMatch(/v_table\.relname\)$/);
      }
      expect(sql).toMatch(
        /select coalesce\(pg_catalog\.string_agg\(pg_catalog\.format\('%I', a\.attname\), ', '[^;]*\binto v_args, v_key\s/,
      );
      expect(sql, 'v_args has 1 source').not.toMatch(/\bv_args\s*:?=/);
    }

    const inSource = filesWith(products, /\bexecute\b/i).flatMap((file) =>
      nodesOf(treeOf(file))
        .filter((node) => ts.isTaggedTemplateExpression(node))
        .filter((node) => (literalText(node.template)?.match(PLPGSQL_EXECUTE) ?? []).length > 0)
        .map((node) => ({ file, sql: literalText(node.template) ?? '' })),
    );
    expect([...new Set(inSource.map((hit) => hit.file))], HOW_TO).toEqual([
      'packages/db/src/roles.ts',
    ]);
    for (const { sql } of inSource) {
      expect(sql, 'no value of the program goes into the block').not.toContain('${}');
      const statements = sql.match(PLPGSQL_EXECUTE) ?? [];
      const formats = [...sql.matchAll(/\bexecute format\('([^']*)',/g)].map((hit) => hit[1] ?? '');
      expect(formats).toHaveLength(statements.length);
      for (const format of formats) expect(format.replace(/%[IL]/g, '')).not.toContain('%');
    }
  });

  it('TC-R1-35-19 (Lua) each script is in the fixed list and has only constants in its text', () => {
    const scripts = new Map<string, ts.Expression[]>(); // the values of each const of the products
    const files = new Set<string>();
    const used: { file: string; script: ts.Expression | undefined }[] = [];
    // The files with a script or a call of one, and each file with a number constant of a script. A
    // constant that is not found makes the test fail (isConstant).
    const names = filesWith(products, LUA_WORDS).flatMap((file) =>
      [...text(file).matchAll(/\bString\(([A-Z][A-Z0-9_]*)\)/g)].map((match) => match[1] ?? ''),
    );
    expect(names.length).toBeGreaterThan(0);
    const words = new RegExp(`${LUA_WORDS.source}|\\b(${[...new Set(names)].join('|')})\\b`);
    for (const file of filesWith(products, words)) {
      for (const node of nodesOf(treeOf(file))) {
        if (LUA_CALL.test(literalText(node) ?? '')) files.add(file);
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
          const known = scripts.get(node.name.text) ?? [];
          scripts.set(node.name.text, [...known, node.initializer]);
        }
        if (!ts.isCallExpression(node)) continue;
        const name = calledName(node);
        if (name === 'defineCommand') {
          const options = node.arguments[1];
          const lua =
            options !== undefined && ts.isObjectLiteralExpression(options)
              ? options.properties.find((property) => property.name?.getText() === 'lua')
              : undefined;
          used.push({
            file,
            script: lua !== undefined && ts.isPropertyAssignment(lua) ? lua.initializer : undefined,
          });
        } else if (
          ts.isPropertyAccessExpression(node.expression) &&
          /^(eval|evalsha|eval_ro|script)$/.test(name ?? '')
        ) {
          used.push({ file, script: node.arguments[0] });
        }
      }
    }
    expect(
      [...files].sort(),
      'Add the file of a new Lua script with its purpose to LUA_FILES in dynamic-sql.test.ts.',
    ).toEqual(Object.keys(LUA_FILES).sort());

    // A script is a fixed text, or a template of names of other scripts and of String(<a const
    // with a number>).
    const isConstant = (node: ts.Expression, depth = 0): boolean => {
      if (depth > 5) return false;
      if (ts.isStringLiteralLike(node)) return true;
      if (ts.isCallExpression(node) && calledName(node) === 'String') {
        const values = scripts.get(node.arguments[0]?.getText() ?? '') ?? [];
        return values.length > 0 && values.every((value) => ts.isNumericLiteral(value));
      }
      if (ts.isTemplateExpression(node)) {
        return node.templateSpans.every((span) => isConstant(span.expression, depth + 1));
      }
      if (!ts.isIdentifier(node) || !/^[A-Z][A-Z0-9_]*_LUA$/.test(node.text)) return false;
      const values = scripts.get(node.text) ?? [];
      return values.length > 0 && values.every((value) => isConstant(value, depth + 1));
    };
    expect(used.length).toBeGreaterThan(30);
    expect(
      used
        .filter(({ script }) => script === undefined || !isConstant(script))
        .map(({ file, script }) => `${file}: ${script?.getText() ?? '(no script)'}`),
      'A Lua script gets its values with KEYS and ARGV, never in its text.',
    ).toEqual([]);
  });

  it('TC-R1-35-19 (checks) the scan finds each kind of problem', () => {
    const uses = (source: string): string[] => {
      const hits = sqlUses(parseText('sample.ts', source));
      // The word filter lets each problem through.
      if (hits.length > 0) expect(source).toMatch(SQL_WORDS);
      return hits;
    };
    expect(uses('await sql.raw(`select ${name}`).execute(db);')).toEqual(['sql.raw']);
    expect(uses('sql`select * from ${sql.table(name)}`;')).toEqual(['sql.table']);
    expect(uses("import { sql as q } from 'kysely';")).toEqual(['an alias of sql']);
    expect(uses('const { raw } = sql;')).toEqual(['an alias of sql']);
    expect(uses("sql['raw'](name);")).toEqual(['an alias of sql']);
    expect(uses("await pool.query('select ' + name);")).toEqual(['.query(']);
    expect(uses('CompiledQuery.raw(name);')).toEqual(['.raw(']);
    expect(uses('// sql.raw(name)\nsql`select ${name}`.execute(db);')).toEqual([]);
    expect('begin execute statement; end'.match(PLPGSQL_EXECUTE)).toEqual(['execute statement;']);
    expect('grant execute on function f() to a'.match(PLPGSQL_EXECUTE)).toBeNull();
    expect('for each row execute function f()'.match(PLPGSQL_EXECUTE)).toBeNull();
  });
});
