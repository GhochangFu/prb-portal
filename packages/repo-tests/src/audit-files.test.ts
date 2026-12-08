// R1-03: no code changes or deletes the audit log (design 14.3, 14.5; owner answer Q5). The link
// function is the only update, and it sets the link columns of unlinked rows only.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.next']);
const MIGRATIONS = [
  'packages/db/migrations/central/0002_audit_log.sql',
  'packages/db/migrations/drive/0002_audit_log.sql',
];
const LINK_COLUMNS = ['hash', 'linked_at', 'prev_hash', 'seq'];
// The columns of the audit tables that are not link columns.
const OTHER_COLUMNS = [
  'id',
  'recorded_at',
  'db_user',
  'txid',
  'request_id',
  'actor_id',
  'actor_role',
  'ip',
  'device',
  'reason',
  'order_no',
  'action',
  'object_type',
  'object_id',
  'old_value',
  'new_value',
  'table_name',
  'operation',
  'row_key',
  'old_row',
  'new_row',
];

// The statements that change or remove the rows of an audit table (each table name starts with
// audit_). The name can have ONLY before it, the schema public and quotes: "public"."audit_x".
const DELETE_AUDIT = /delete\s+from\s+(only\s+)?("?public"?\s*\.\s*)?"?audit_/i;
const TRUNCATE_AUDIT = /truncate\s+(table\s+)?(only\s+)?("?public"?\s*\.\s*)?"?audit_/i;
const UPDATE_AUDIT = /update\s+(only\s+)?("?public"?\s*\.\s*)?"?audit_/i;
// Each update of an audit table in a migration, with the table name.
const UPDATE_AUDIT_ALL = /update\s+(only\s+)?("?public"?\s*\.\s*)?"?audit_\w*/gi;

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) out.push(...listFiles(join(dir, entry.name)));
    } else {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

// Each file of packages/*/src, packages/*/migrations and apps/*/src that is not a test file.
function sourceFiles(): string[] {
  const dirs: string[] = [];
  for (const [top, subs] of [
    ['packages', ['src', 'migrations']],
    ['apps', ['src']],
  ] as const) {
    for (const entry of readdirSync(join(repoRoot, top), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      for (const sub of subs) {
        const dir = join(repoRoot, top, entry.name, sub);
        if (existsSync(dir)) dirs.push(dir);
      }
    }
  }
  return dirs.flatMap(listFiles).filter((f) => !f.endsWith('.test.ts'));
}

function words(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z_][a-z0-9_]*/g) ?? []);
}

function commonPart(text: string): string {
  const begin = text.indexOf('-- audit:common:begin');
  const end = text.indexOf('-- audit:common:end');
  expect(begin).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(begin);
  return text.slice(begin, end);
}

// The body of a function: the text between the first 2 `$$` after its `create function` line.
function functionBody(text: string, name: string): { start: number; end: number; body: string } {
  const head = text.toLowerCase().indexOf(`create function ${name}(`);
  expect(head, name).toBeGreaterThanOrEqual(0);
  const start = text.indexOf('$$', head) + 2;
  const end = text.indexOf('$$', start);
  expect(start, name).toBeGreaterThan(1);
  expect(end, name).toBeGreaterThan(start);
  return { start, end, body: text.slice(start, end) };
}

describe('the audit log in the source files', () => {
  // Finding: the patterns must also find ONLY, the schema public and quoted names.
  it('TC-R1-03-81 (patterns) the patterns find each form of a change of an audit table', () => {
    const forms = (verb: string): string[] => [
      `${verb} audit_change`,
      `${verb} only audit_change`,
      `${verb} public.audit_event`,
      `${verb} public . audit_event`,
      `${verb} "audit_change"`,
      `${verb} "public"."audit_event"`,
      `${verb} only public."audit_copy"`,
      `${verb.toUpperCase()} ONLY "public"."audit_change"`,
    ];
    for (const text of forms('delete from')) expect(text).toMatch(DELETE_AUDIT);
    for (const text of [...forms('truncate'), ...forms('truncate table')]) {
      expect(text).toMatch(TRUNCATE_AUDIT);
    }
    for (const text of forms('update')) {
      expect(text).toMatch(UPDATE_AUDIT);
      expect([...text.matchAll(UPDATE_AUDIT_ALL)], text).toHaveLength(1);
    }
    // Not a change of an audit table.
    for (const text of [
      'insert into audit_change',
      'update application',
      'delete from application_audit',
      'truncate application',
      'select * from public.audit_event',
    ]) {
      expect(text).not.toMatch(DELETE_AUDIT);
      expect(text).not.toMatch(TRUNCATE_AUDIT);
      expect(text).not.toMatch(UPDATE_AUDIT);
    }
  });

  it('TC-R1-03-81 no code changes or deletes the audit log', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(20);
    for (const migration of MIGRATIONS) expect(files).toContain(join(repoRoot, migration));

    const updating: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8').toLowerCase();
      const name = relative(repoRoot, file);
      expect(text, name).not.toMatch(DELETE_AUDIT);
      expect(text, name).not.toMatch(TRUNCATE_AUDIT);
      expect(text, name).not.toContain('deleteobject');
      if (UPDATE_AUDIT.test(text)) updating.push(name);
    }
    expect(updating.sort()).toEqual(MIGRATIONS);

    for (const migration of MIGRATIONS) {
      const text = readFileSync(join(repoRoot, migration), 'utf8');
      const { start, end } = functionBody(text, 'audit_link');
      const matches = [...text.matchAll(UPDATE_AUDIT_ALL)];
      expect(
        matches.map((m) => m[0].toLowerCase().replace(/\s+/g, ' ')),
        migration,
      ).toEqual(['update audit_event', 'update audit_change']);
      for (const match of matches) {
        expect(match.index, `${migration} ${match[0]}`).toBeGreaterThan(start);
        expect(match.index, `${migration} ${match[0]}`).toBeLessThan(end);
        const stop = text.indexOf(';', match.index);
        const statement = text.slice(match.index, stop).replace(/\s+/g, ' ').toLowerCase();
        const parts = /^update (audit_event|audit_change) set (.+) where (.+)$/.exec(statement);
        expect(parts, `${migration}: ${statement}`).not.toBeNull();
        const setList = parts?.[2] ?? '';
        const where = parts?.[3] ?? '';
        expect(setList, statement).toMatch(/^seq =/);
        const targets = setList.split(',').map((item) => item.split('=')[0]?.trim());
        expect(targets.sort(), statement).toEqual(LINK_COLUMNS);
        const setWords = words(setList);
        for (const column of OTHER_COLUMNS) expect(setWords.has(column), statement).toBe(false);
        expect(where, statement).toContain('seq is null');
        // The where clause names only the row (id) and the link state (seq).
        const whereColumns = [...words(where)].filter((w) =>
          [...OTHER_COLUMNS, ...LINK_COLUMNS].includes(w),
        );
        expect(whereColumns.sort(), statement).toEqual(['id', 'seq']);
      }
      // No dynamic SQL: the table name is never put into SQL text (legacy problem 1).
      for (const name of ['audit_link', 'audit_guard_row', 'audit_row_hash']) {
        const fn = functionBody(text, name).body.toLowerCase();
        expect(fn, `${migration} ${name}`).not.toMatch(/\bexecute\b/);
        expect(fn, `${migration} ${name}`).not.toMatch(/\bformat\s*\(/);
      }
    }

    const [central, drive] = MIGRATIONS.map((m) => readFileSync(join(repoRoot, m), 'utf8'));
    expect(commonPart(central ?? '')).toBe(commonPart(drive ?? ''));
  });
});

// R1-42: the files 0005_audit_delete_guard (central and drive).
const GUARD_MIGRATIONS = [
  'packages/db/migrations/central/0005_audit_delete_guard.sql',
  'packages/db/migrations/drive/0005_audit_delete_guard.sql',
];

// R1-06: the files 0006_audit_redaction (central and drive).
const REDACTION_MIGRATIONS = [
  'packages/db/migrations/central/0006_audit_redaction.sql',
  'packages/db/migrations/drive/0006_audit_redaction.sql',
];

// The body of a function of a 0005 file: the text between the first 2 `$$` after its
// `create function` or `create or replace function` line.
function anyFunctionBody(text: string, name: string): string {
  const lower = text.toLowerCase();
  const at = [`create function ${name}(`, `create or replace function ${name}(`]
    .map((head) => lower.indexOf(head))
    .filter((index) => index >= 0);
  expect(at.length, name).toBeGreaterThan(0);
  const start = text.indexOf('$$', Math.min(...at)) + 2;
  const end = text.indexOf('$$', start);
  expect(start, name).toBeGreaterThan(1);
  expect(end, name).toBeGreaterThan(start);
  return text.slice(start, end);
}

function oneSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const TRIGGER_CHECK = 'packages/db/src/audit-triggers.ts';
// The parameter of the digest in the runner query (R1-07).
const EXPECTED = '${expected}';

// The fixed query of auditTriggerProblems in the runner source.
function runnerQuery(): string {
  const runner = readFileSync(join(repoRoot, TRIGGER_CHECK), 'utf8');
  const head = 'const result = await sql<TriggerProblem>`';
  const start = runner.indexOf(head);
  expect(start).toBeGreaterThan(0);
  return runner.slice(start + head.length, runner.indexOf('`', start + head.length));
}

// The text of the central staff file (R1-07). Its name is only in the constant
// STAFF_ACCOUNT_MIGRATION of the runner source.
function staffFile(): string {
  const runner = readFileSync(join(repoRoot, TRIGGER_CHECK), 'utf8');
  const name = /STAFF_ACCOUNT_MIGRATION = '([0-9a-z_]+)'/.exec(runner)?.[1];
  expect(name).toBeDefined();
  const file = join(repoRoot, `packages/db/migrations/central/${name ?? ''}.sql`);
  expect(existsSync(file)).toBe(true);
  return readFileSync(file, 'utf8');
}

// The only quoted text of 64 hex digits in the text.
function onlyDigest(text: string): string {
  const found = [...text.matchAll(/'([0-9a-f]{64})'/g)].map((m) => m[1] ?? '');
  expect(found).toHaveLength(1);
  return found[0] ?? '';
}

describe('the delete guard in the source files (R1-42)', () => {
  it('TC-R1-42-67 the 2 trigger functions of 0005 have no dynamic SQL', () => {
    for (const migration of GUARD_MIGRATIONS) {
      const text = readFileSync(join(repoRoot, migration), 'utf8');
      for (const name of ['audit_require_context', 'audit_record_change']) {
        const body = anyFunctionBody(text, name);
        expect(body.toLowerCase(), `${migration} ${name}`).not.toMatch(/\bexecute\b/);
        expect(body.toLowerCase(), `${migration} ${name}`).not.toMatch(/\bformat\s*\(/);
        expect(body, `${migration} ${name}`).toContain('pg_catalog.current_setting(');
      }
    }
  });

  // R1-06: the files 0006 replace audit_trigger_problems(). The runner query is the body of 0006.
  // R1-07: the runner query has the parameter ${expected} in the place of the digest. With the
  // quoted digest of a file, it is the body of audit_trigger_problems of that file (0006 and the
  // staff file).
  it('TC-R1-42-68 the 0005 and the 0006 files have the same audit text, and the runner query is the body of audit_trigger_problems of 0006', () => {
    for (const migration of [...GUARD_MIGRATIONS, ...REDACTION_MIGRATIONS])
      expect(existsSync(join(repoRoot, migration))).toBe(true);
    const [central, drive] = GUARD_MIGRATIONS.map((m) => readFileSync(join(repoRoot, m), 'utf8'));
    expect(commonPart(central ?? '')).toBe(commonPart(drive ?? ''));
    const [central6, drive6] = REDACTION_MIGRATIONS.map((m) =>
      readFileSync(join(repoRoot, m), 'utf8'),
    );
    expect(commonPart(central6 ?? '')).toBe(commonPart(drive6 ?? ''));
    const fn = anyFunctionBody(commonPart(central6 ?? ''), 'audit_trigger_problems');
    const query = runnerQuery();
    expect(query.split(EXPECTED)).toHaveLength(2);
    expect(oneSpace(query.replace(EXPECTED, `'${onlyDigest(fn)}'`))).toBe(oneSpace(fn));
    expect(query).toContain("('data', 'audit_delete_guard', 'public.audit_require_context()', 42)");
    expect(query).not.toMatch(/[0-9a-f]{64}/);

    const staff = anyFunctionBody(staffFile(), 'audit_trigger_problems');
    expect(oneSpace(query.replace(EXPECTED, `'${onlyDigest(staff)}'`))).toBe(oneSpace(staff));
  });
});

describe('the redaction of the audit trigger in the source files (R1-06)', () => {
  it('TC-R1-06-10 (files) the 0006 files have the same audit text and no dynamic SQL in audit_record_change', () => {
    for (const migration of REDACTION_MIGRATIONS)
      expect(existsSync(join(repoRoot, migration))).toBe(true);
    const [central, drive] = REDACTION_MIGRATIONS.map((m) =>
      readFileSync(join(repoRoot, m), 'utf8'),
    );
    expect(commonPart(central ?? '')).toBe(commonPart(drive ?? ''));
    for (const [migration, text] of [
      [REDACTION_MIGRATIONS[0], central],
      [REDACTION_MIGRATIONS[1], drive],
    ] as const) {
      const body = anyFunctionBody(commonPart(text ?? ''), 'audit_record_change');
      expect(body.toLowerCase(), migration).not.toMatch(/\bexecute\b/);
      expect(body.toLowerCase(), migration).not.toMatch(/\bformat\s*\(/);
      // No comment in the body: the check digest makes each newline 1 space.
      expect(body, migration).not.toContain('--');
      expect(body, migration).not.toContain('/*');
      expect(body, migration).toContain("(values ('candidate_account', 'password_hash'))");
      expect(oneSpace(body), migration).toContain(
        "pg_catalog.jsonb_build_object('redacted', true, 'changed', v_changed)",
      );
      // The file changes only the 2 functions; it makes no table and no trigger.
      expect(text?.toLowerCase(), migration).not.toMatch(/\bcreate\s+(table|trigger)\b/);
    }
  });
});

describe('the redaction of the audit trigger in the staff file (R1-07)', () => {
  it('TC-R1-07-08 (files) the staff file has the check text of 0006 with its own digest, and no dynamic SQL', () => {
    const text = staffFile();
    const [central6] = REDACTION_MIGRATIONS.map((m) => readFileSync(join(repoRoot, m), 'utf8'));
    const check6 = anyFunctionBody(central6 ?? '', 'audit_trigger_problems');
    const check = anyFunctionBody(text, 'audit_trigger_problems');
    const digest6 = onlyDigest(check6);
    const digest = onlyDigest(check);
    expect(digest).not.toBe(digest6);
    expect(oneSpace(check.replace(digest, digest6))).toBe(oneSpace(check6));
    expect([...text.matchAll(/[0-9a-f]{64}/g)].map((m) => m[0])).toEqual([digest]);

    const body = anyFunctionBody(text, 'audit_record_change');
    expect(body.toLowerCase()).not.toMatch(/\bexecute\b/);
    expect(body.toLowerCase()).not.toMatch(/\bformat\s*\(/);
    expect(body).not.toContain('--');
    expect(body).not.toContain('/*');
    expect(oneSpace(body)).toContain(
      "(values ('candidate_account', 'password_hash'), ('staff_account', 'password_hash'), ('staff_account', 'totp_secret_enc'), ('staff_recovery_code', 'code_hash'))",
    );
    // The header of 0006: security definer and the same settings.
    const head = (t: string): string =>
      oneSpace(
        t.slice(
          t.indexOf('create or replace function audit_record_change('),
          t.indexOf('$$', t.indexOf('create or replace function audit_record_change(')),
        ),
      );
    expect(head(text)).toBe(head(central6 ?? ''));
  });
});
