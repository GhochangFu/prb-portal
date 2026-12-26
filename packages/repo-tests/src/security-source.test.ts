// R1-35: 3 legacy problems that must not come back. No code marks a payment as paid and no route
// is about a payment (TC-R1-35-27), git has no document and no data dump (TC-R1-35-28), and no code
// has a fixed OTP (TC-R1-35-29).
import { closeSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';
import {
  allProductSources,
  calledName,
  filesWith,
  literalText,
  literalTexts,
  nodesOf,
  parseText,
  repoFiles,
  treeOf,
} from './security-sources.js';
import { text } from './sources.js';

// --- TC-R1-35-27 ------------------------------------------------------------------------------

// The files that name the payment state `paid`. Each one only reads the state.
const PAID_READERS: Record<string, string> = {
  'apps/console/lib/messages.ts': 'the word of the state for the staff',
  'packages/application/src/payment.ts': 'the list of the states, and the rule of a complete one',
  'packages/documents/src/jobs/confirmation-job.ts': 'reads which application is complete',
  'packages/documents/src/jobs/rows.ts': 'reads which application is complete',
  'packages/db/migrations/drive/0015_application_document.sql': 'reads which one is complete',
  'packages/db/migrations/drive/0018_application_edit.sql': 'reads which one is complete',
};
const HOW_TO_PAID =
  'Only R1-18 (the payment) can write `paid`, after a check of the signed answer of the payment ' +
  'service. A file that only reads the state: add it with a reason to PAID_READERS in ' +
  'security-source.test.ts.';

const PAID_WORD = /(^|['"\s])paid($|['"\s,)])/;
// A write in SQL: `payment_state = 'paid'` after `set`, or in the values of an insert.
const SQL_SET_PAID = /\bset\b[^;]*\bpayment_state\s*=\s*'paid'|\bvalues\b[^;]*'paid'|:=\s*'paid'/i;

const isPaid = (node: ts.Node | undefined): boolean =>
  node !== undefined && nodesOf(node).some((n) => ts.isStringLiteralLike(n) && n.text === 'paid');

// The places of a file that give the value `paid` to a state.
function paidWrites(tree: ts.SourceFile): string[] {
  return nodesOf(tree)
    .filter((node) => {
      if (ts.isPropertyAssignment(node)) {
        return /payment_?state$/i.test(node.name.getText(tree)) && isPaid(node.initializer);
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        return isPaid(node.right);
      }
      if (ts.isReturnStatement(node)) {
        return node.expression !== undefined && isPaidValue(node.expression);
      }
      return SQL_SET_PAID.test(literalText(node) ?? '');
    })
    .map((node) => node.getText(tree));
}

// true when the value itself can be `paid` (not a comparison with it).
function isPaidValue(node: ts.Expression): boolean {
  if (ts.isStringLiteralLike(node)) return node.text === 'paid';
  if (ts.isParenthesizedExpression(node)) return isPaidValue(node.expression);
  return (
    ts.isConditionalExpression(node) && (isPaidValue(node.whenTrue) || isPaidValue(node.whenFalse))
  );
}

const PAYMENT_PATH = /pay|billdesk|razorpay|gateway|refund|challan|checkout|transaction/i;
const ROUTE_DECORATORS = ['Controller', 'Get', 'Post', 'Put', 'Patch', 'Delete', 'All', 'Head'];

// The path texts of the route decorators of NestJS in a file.
function routePaths(tree: ts.SourceFile): string[] {
  return nodesOf(tree)
    .filter((node) => ts.isDecorator(node))
    .map((node) => node.expression)
    .filter((call) => ts.isCallExpression(call))
    .filter((call) => ROUTE_DECORATORS.includes(calledName(call) ?? ''))
    .flatMap((call) => {
      const path = call.arguments[0];
      if (path === undefined) return [''];
      const parts = literalTexts(path);
      // A path from a constant: the name goes to the check too.
      return parts.length > 0 ? parts : [path.getText(tree)];
    });
}

describe('the payment', () => {
  const products = allProductSources();

  it('TC-R1-35-27 no code writes the payment state `paid`', () => {
    expect(products.length).toBeGreaterThan(500);
    const migrations = repoFiles('packages/db/migrations').filter((file) => file.endsWith('.sql'));
    expect(migrations.length).toBeGreaterThan(40);
    // A comment line of SQL is not code.
    const sqlOf = (file: string): string => text(file).replace(/--.*$/gm, '');

    const candidates = filesWith(products, /paid/);
    const named = [
      ...candidates.filter((file) => literalTexts(treeOf(file)).some((t) => PAID_WORD.test(t))),
      ...migrations.filter((file) => PAID_WORD.test(sqlOf(file))),
    ];
    // The words of a message ("not paid") are not the state: the state is a text of its own.
    const state = named.filter(
      (file) =>
        file.endsWith('.sql') ||
        literalTexts(treeOf(file)).some((t) => t === 'paid' || t.includes("'paid'")),
    );
    const keys = candidates.filter((file) =>
      nodesOf(treeOf(file)).some(
        (node) => ts.isPropertyAssignment(node) && node.name.getText() === 'paid',
      ),
    );
    expect([...new Set([...state, ...keys])].sort(), HOW_TO_PAID).toEqual(
      Object.keys(PAID_READERS).sort(),
    );

    expect(
      candidates.flatMap((file) => paidWrites(treeOf(file)).map((write) => `${file}: ${write}`)),
      HOW_TO_PAID,
    ).toEqual([]);
    expect(migrations.filter((file) => SQL_SET_PAID.test(sqlOf(file)))).toEqual([]);
  });

  it('TC-R1-35-27 no route of the APIs and of the web apps has a payment path', () => {
    const controllers = allProductSources('apps/api', 'apps/otp').filter(
      (file) => routePaths(treeOf(file)).length > 0,
    );
    expect(controllers.length).toBeGreaterThan(20);
    const api = controllers.flatMap((file) =>
      routePaths(treeOf(file)).map((path) => `${file}: ${path}`),
    );
    expect(api).toContain(
      'apps/api/src/applications/applications.controller.ts: candidate/v1/applications',
    );
    // The paths only, not the file names before them.
    expect(api.filter((line) => PAYMENT_PATH.test(line.slice(line.indexOf(': ') + 2)))).toEqual([]);

    const pages = allProductSources('apps/portal/app', 'apps/console/app').filter((file) =>
      /\/(page|route)\.tsx?$/.test(file),
    );
    expect(pages.length).toBeGreaterThan(30);
    expect(
      pages.filter((file) => PAYMENT_PATH.test(file)),
      'R1-18 adds the payment and changes this test on purpose.',
    ).toEqual([]);
  });

  it('TC-R1-35-27 (checks) the scan finds a write and a payment path', () => {
    const writes = (source: string): number => paidWrites(parseText('sample.ts', source)).length;
    expect(writes("const row = { payment_state: 'paid' };")).toBe(1);
    expect(writes("row.paymentState = 'paid';")).toBe(1);
    expect(writes("function f() { return ok ? 'paid' : 'pending'; }")).toBe(1);
    expect(writes("sql`update application set payment_state = 'paid' where id = ${id}`;")).toBe(1);
    expect(writes("if (row.paymentState === 'paid') return;")).toBe(0);
    expect(writes("function f() { return state === 'paid'; }")).toBe(0);
    expect(
      writes("sql`select 1 from application where payment_state in ('not_required', 'paid')`;"),
    ).toBe(0);
    const paths = routePaths(
      parseText(
        'sample.ts',
        "@Controller('candidate/v1/payments')\nclass A {\n@Post(CALLBACK) x() {}\n}",
      ),
    );
    expect(paths).toEqual(['candidate/v1/payments', 'CALLBACK']);
    expect(PAYMENT_PATH.test('candidate/v1/payments')).toBe(true);
    expect(PAYMENT_PATH.test('apps/portal/app/display/route.ts')).toBe(false);
  });
});

// --- TC-R1-35-28 ------------------------------------------------------------------------------

const DATA_FILE =
  /\.(pdf|zip|gz|tgz|tar|7z|rar|bz2|xz|zst|jar|war|dump|dmp|bak|backup|old|orig|sql|sqlite3?|db|mdb|accdb|rdb|csv|tsv|xlsx?|xlsm|xlsb|ods|docx?|docm|odt|rtf|pptx?|odp|eml|msg|pst|log|pem|key|p12|pfx|jks)$/i;
// The SQL files of the schema. They are the only data files that git may have.
const MIGRATION_FILE = /^packages\/db\/migrations\/(central|drive)\/\d{4}_[a-z0-9_]+\.sql$/;
// The first bytes of a PDF, a zip (also an office file), a gzip, a 7z, a rar, an old office file, a
// SQLite file and a dump of pg_dump.
const DATA_START = [
  '%PDF-',
  'PK\u0003\u0004',
  '\u001f\u008b',
  '7z\u00bc\u00af',
  'Rar!',
  '\u00d0\u00cf\u0011\u00e0',
  'SQLite format 3',
  'PGDMP',
];

function startOf(file: string): string {
  const path = join(repoRoot, file);
  if (!lstatSync(path).isFile()) return '';
  const bytes = Buffer.alloc(16);
  const handle = openSync(path, 'r');
  try {
    const length = readSync(handle, bytes, 0, bytes.length, 0);
    return bytes.subarray(0, length).toString('latin1');
  } finally {
    closeSync(handle);
  }
}

describe('the files of git', () => {
  it('TC-R1-35-28 git has no document, archive, dump, office file or CSV file', () => {
    const files = repoFiles();
    expect(files.length).toBeGreaterThan(3000);
    const data = files.filter((file) => DATA_FILE.test(file));
    // The walk sees the migrations, so the pattern works.
    expect(data.filter((file) => MIGRATION_FILE.test(file)).length).toBeGreaterThan(40);
    expect(
      data.filter((file) => !MIGRATION_FILE.test(file)),
      'A test makes its file at run time. Never put a file with data of a person in git.',
    ).toEqual([]);
  });

  it('TC-R1-35-28 no file of git is a document or an archive with another name', () => {
    const files = repoFiles();
    expect(files.length).toBeGreaterThan(3000);
    const isData = (start: string): boolean => DATA_START.some((mark) => start.startsWith(mark));
    expect(files.filter((file) => isData(startOf(file)))).toEqual([]);
    // A dump of pg_dump or mysqldump as text starts with these lines.
    const migrations = files.filter((file) => MIGRATION_FILE.test(file));
    expect(
      migrations.filter((file) =>
        /^(COPY .* FROM stdin|-- (PostgreSQL|MySQL).*dump)/im.test(text(file)),
      ),
    ).toEqual([]);
    expect(isData('%PDF-1.7')).toBe(true);
    expect(isData('import a')).toBe(false);
  });

  it('TC-R1-35-28 (checks) the pattern finds each kind of file', () => {
    for (const name of [
      'a.pdf',
      'b/c.ZIP',
      'x.tar.gz',
      'y.sql',
      'z.xlsx',
      'l.csv',
      'm.dump',
      'n.docx',
    ]) {
      expect(DATA_FILE.test(name), name).toBe(true);
    }
    for (const name of ['a.ts', 'pdf.ts', 'csv/index.ts', 'sql.md']) {
      expect(DATA_FILE.test(name), name).toBe(false);
    }
    expect(MIGRATION_FILE.test('packages/db/migrations/central/0001_first.sql')).toBe(true);
    expect(MIGRATION_FILE.test('packages/db/seed.sql')).toBe(false);
  });
});

// --- TC-R1-35-29 ------------------------------------------------------------------------------

// notify-source.test.ts (TC-R1-05-05) reads these folders.
const READ_BY_NOTIFY_SOURCE = ['packages/notify/', 'apps/otp/', 'apps/api/', 'apps/worker/'];
// The codes of TC-R1-05-05, and the other simple codes of 4 and 6 digits.
const FIXED_CODES = new Set([
  ...['000000', '666666', '111111', '222222', '333333', '444444', '555555', '777777', '888888'],
  ...['999999', '123456', '654321', '123123', '121212', '1234', '0000'],
]);
// "Master code" is not here: it is a code of the master data (districts, police stations).
const FIXED_CODE_SETTING =
  /(FIXED|BYPASS|STATIC|DEBUG|DEFAULT|TEST|UNIVERSAL)_?(OTP|CODE|PIN)|MASTER_?(OTP|PIN)|(OTP|PIN)_?(FIXED|MASTER|BYPASS|STATIC|DEBUG|DEFAULT|UNIVERSAL)/i;

// The uses of such a number that are not a code: the largest version number of a drive.
const FIXED_ALLOWED = [
  'apps/console/lib/drive-view.ts: value <= 999_999',
  'packages/drive-config/src/draft/store.ts: MAX_VERSION = 999_999',
  'packages/drive-config/src/publish/store.ts: MAX_VERSION = 999_999',
  'packages/drive-config/src/read.ts: MAX_VERSION = 999_999',
  'packages/drives/src/limits.ts: maxVersion: 999_999',
  'packages/http/src/error.filter.ts: version <= 999999',
];

// Each hit of fixedCodes has 4 digits (with or without _) or the name of a setting.
const CODE_WORDS = new RegExp(`(\\d_?){4}|${FIXED_CODE_SETTING.source}`, 'i');

// Each use of a fixed code in a file, and each name of a setting for one.
function fixedCodes(tree: ts.SourceFile): string[] {
  const out: string[] = [];
  for (const node of nodesOf(tree)) {
    const value = ts.isNumericLiteral(node)
      ? node.getText(tree).replaceAll('_', '')
      : literalText(node)?.trim();
    // A number is a code only when it has 6 digits (1234 can be a size).
    const isCode = value !== undefined && FIXED_CODES.has(value);
    if (isCode && (!ts.isNumericLiteral(node) || value.length === 6)) {
      out.push(node.parent.getText(tree).replace(/\s+/g, ' ').slice(0, 80));
    }
    if (ts.isIdentifier(node) && FIXED_CODE_SETTING.test(node.text)) out.push(node.text);
  }
  return [...new Set(out)];
}

describe('a fixed OTP', () => {
  it('TC-R1-35-29 the packages and apps that TC-R1-05-05 does not read have no fixed code', () => {
    const files = allProductSources().filter(
      (file) => !READ_BY_NOTIFY_SOURCE.some((dir) => file.startsWith(dir)),
    );
    const roots = new Set(files.map((file) => file.split('/').slice(0, 2).join('/')));
    expect(files.length).toBeGreaterThan(300);
    expect([...roots]).toEqual(
      expect.arrayContaining([
        'apps/portal',
        'apps/console',
        'packages/accounts',
        'packages/bot-check',
        'packages/config',
        'packages/contact-requests',
        'packages/staff',
        'packages/ui',
      ]),
    );
    expect(
      filesWith(files, CODE_WORDS).flatMap((file) =>
        fixedCodes(treeOf(file)).map((use) => `${file}: ${use}`),
      ),
      'No code of the product knows an OTP. A number that is not a code: FIXED_ALLOWED.',
    ).toEqual(FIXED_ALLOWED);
    // The other half is still read by TC-R1-05-05.
    const other = text('packages/repo-tests/src/notify-source.test.ts');
    for (const dir of READ_BY_NOTIFY_SOURCE) expect(other).toContain(`sourceFiles('${dir}src')`);
  }, 120_000); // reads all product files: 18 s on a busy runner

  it('TC-R1-35-29 the development program with the SMS texts stops first outside development', () => {
    const file = 'apps/worker/src/dev-sms-log.ts';
    const functions = new Map(
      treeOf(file)
        .statements.filter((node) => ts.isFunctionDeclaration(node))
        .map((node) => [node.name?.text, node] as const),
    );
    // The first statement of main: the environment must be exactly `development`.
    const first = functions.get('main')?.body?.statements[0];
    if (first === undefined || !ts.isIfStatement(first)) throw new Error('main has no check first');
    expect(first.expression.getText()).toBe("process.env.NODE_ENV !== 'development'");
    expect(first.thenStatement.getText()).toMatch(/^fail\('NODE_ENV must be development'\);$/);
    // fail ends the process.
    expect(functions.get('fail')?.body?.statements.at(-1)?.getText()).toBe('process.exit(1);');
    // The file does nothing else when it is loaded: 1 `if` for the entry file runs main.
    const others = treeOf(file).statements.filter(
      (node) => !ts.isImportDeclaration(node) && !ts.isFunctionDeclaration(node),
    );
    expect(others).toHaveLength(1);
    expect(others[0]?.getText()).toMatch(
      /^if \(process\.argv\[1\] && .*\{\s*void main\(\);\s*\}$/s,
    );

    // No other product file writes the SMS texts to a file, and the image does not start it.
    const users = allProductSources().filter((name) =>
      nodesOf(treeOf(name)).some(
        (node) => ts.isCallExpression(node) && calledName(node) === 'createSmsLogAdapter',
      ),
    );
    expect(users).toEqual([file]);
    const importers = allProductSources().filter((name) =>
      literalTexts(treeOf(name)).some((value) => /\/dev-sms-log(\.js)?$/.test(value)),
    );
    expect(importers).toEqual([]);
    expect(text('apps/worker/Dockerfile')).toMatch(/^CMD \["node", "dist\/main\.js"\]$/m);
  }, 120_000); // reads all product files 2 times: more than 30 s on a busy runner (main, #158)

  it('TC-R1-35-29 (checks) the scan finds each kind of fixed code', () => {
    const codes = (source: string): number => {
      const count = fixedCodes(parseText('sample.ts', source)).length;
      // The word filter lets each problem through.
      if (count > 0) expect(source).toMatch(CODE_WORDS);
      return count;
    };
    expect(codes("if (code === '123456') return true;")).toBe(1);
    expect(codes('if (code === 666666) return true;')).toBe(1);
    expect(codes("if (code === '1234') return true;")).toBe(1);
    expect(codes('const MASTER_OTP = read();')).toBe(1);
    expect(codes('process.env.OTP_BYPASS;')).toBe(1);
    expect(codes('const size = 1234; // 123456')).toBe(0);
    expect(codes('randomInt(0, 1_000_000);')).toBe(0);
  });
});
