// R1-03: no code changes or deletes the audit log (design 14.3, 14.5; owner answer Q5). The link
// function is the only update, and it sets the link columns of unlinked rows only.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REDACTION_LISTS } from '@prb/db';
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

const DRAFT_STORE = 'packages/files/src/store.ts';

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
      // R1-153: the only delete of the file store takes a key of a draft document and no other key.
      if (name !== DRAFT_STORE) expect(text, name).not.toContain('deleteobject');
      if (UPDATE_AUDIT.test(text)) updating.push(name);
    }
    expect(updating.sort()).toEqual(MIGRATIONS);
    const store = readFileSync(join(repoRoot, DRAFT_STORE), 'utf8');
    expect(store.match(/new Delete\w*Command/g)).toEqual(['new DeleteObjectCommand']);
    expect(store).toMatch(
      /removeDraftDocument\(key\) \{\s*if \(!DRAFT_DOCUMENT_KEY\.test\(key\)\) throw[^\n]*\s*try \{[^\n]*\s*await client\.send\(new DeleteObjectCommand/,
    );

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

// R1-12: the file of each redaction list (central). The list of 0006 is also in the drive file.
// R1-117: the list 0032_admin_drive_login is only in a drive file.
function listFile(migration: string): string {
  const database = migration === '0032_admin_drive_login' ? 'drive' : 'central';
  return `packages/db/migrations/${database}/${migration}.sql`;
}

// The body of a function of a 0005 file: the text between the first 2 `$$` after its
// `create function` or `create or replace function` line (the name with or without the schema
// public).
function anyFunctionBody(text: string, name: string): string {
  const lower = text.toLowerCase();
  const at = [
    `create function ${name}(`,
    `create or replace function ${name}(`,
    `create or replace function public.${name}(`,
  ]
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
  // R1-12: the runner query has a parameter in place of the digest. With the digest of a redaction
  // list in that place, it is the body of audit_trigger_problems() in the file of that list.
  it('TC-R1-42-68 the 0005 and the 0006 files have the same audit text, and the runner query is the body of audit_trigger_problems of 0006', () => {
    for (const migration of [...GUARD_MIGRATIONS, ...REDACTION_MIGRATIONS])
      expect(existsSync(join(repoRoot, migration))).toBe(true);
    const [central, drive] = GUARD_MIGRATIONS.map((m) => readFileSync(join(repoRoot, m), 'utf8'));
    expect(commonPart(central ?? '')).toBe(commonPart(drive ?? ''));
    const [central6, drive6] = REDACTION_MIGRATIONS.map((m) =>
      readFileSync(join(repoRoot, m), 'utf8'),
    );
    expect(commonPart(central6 ?? '')).toBe(commonPart(drive6 ?? ''));
    const runner = readFileSync(join(repoRoot, 'packages/db/src/audit-triggers.ts'), 'utf8');
    const head = 'const result = await sql<TriggerProblem>`';
    const start = runner.indexOf(head);
    expect(start).toBeGreaterThan(0);
    expect(runner.indexOf(head, start + 1)).toBe(-1);
    const query = runner.slice(start + head.length, runner.indexOf('`', start + head.length));
    expect(query).toContain("('data', 'audit_delete_guard', 'public.audit_require_context()', 42)");
    // 1 parameter, in the place of the digest; no digest in the query text.
    expect([...query.matchAll(/\$\{/g)]).toHaveLength(1);
    expect(query).toContain('= ${digest})');
    expect(query).not.toMatch(/[0-9a-f]{64}/);
    // The source has the digest of each list, and no other digest.
    expect([...runner.matchAll(/'[0-9a-f]{64}'/g)]).toHaveLength(REDACTION_LISTS.length);
    expect(REDACTION_LISTS.map((l) => l.migration)).toEqual([
      '0006_audit_redaction',
      '0008_candidate_profile',
      '0009_staff_account',
      '0031_contact_request',
      '0032_admin_drive_login', // R1-117
      '0032_admin_login', // R1-117
    ]);
    for (const list of REDACTION_LISTS) {
      const text = readFileSync(join(repoRoot, listFile(list.migration)), 'utf8');
      const fn = anyFunctionBody(text, 'audit_trigger_problems');
      expect(oneSpace(query.replace('${digest}', `'${list.digest}'`)), list.migration).toBe(
        oneSpace(fn),
      );
    }
    expect(anyFunctionBody(commonPart(central6 ?? ''), 'audit_trigger_problems')).toBe(
      anyFunctionBody(central6 ?? '', 'audit_trigger_problems'),
    );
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
