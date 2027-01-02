// R1-10 central migration drive_config_version: the record of each configuration version of a
// drive (design 8.3, 8.4). The table accepts INSERT only, for each login; the owner can still
// disable the trigger (TC-R1-10-92).
// prb_app reads it; prb_read has no right. The migration runner adds the audit triggers.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAdmin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE = 'kp_cons_2024';
const CONTENT = '{"a":1}';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

// The values of a row. A test changes 1 value.
interface Row {
  drive_code: string;
  version: number;
  content_hash: string;
  content: string;
  rules_version: string;
}

function versionRow(change: Partial<Row> = {}): Row {
  return {
    drive_code: DRIVE,
    version: 1,
    content_hash: sha256(CONTENT),
    content: CONTENT,
    rules_version: `${DRIVE}.v1`,
    ...change,
  };
}

// A valid row for version 2.
function version2(): Row {
  const content = '{"a":2}';
  return versionRow({
    version: 2,
    content,
    content_hash: sha256(content),
    rules_version: `${DRIVE}.v2`,
  });
}

function insertRow(client: pg.Client, row: Row): Promise<pg.QueryResult> {
  return client.query(
    'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2, $3, $4, $5)',
    [row.drive_code, row.version, row.content_hash, row.content, row.rules_version],
  );
}

interface Failure {
  code: unknown;
  message: unknown;
  constraint: unknown;
}

// The SQLSTATE, the message and the constraint of a rejected query.
async function failure(promise: Promise<unknown>): Promise<Failure> {
  const error = await rejection(promise);
  const field = (name: string): unknown =>
    typeof error === 'object' && error !== null && name in error
      ? (error as Record<string, unknown>)[name]
      : undefined;
  return { code: field('code'), message: field('message'), constraint: field('constraint') };
}

// The audit context of a test, for the open transaction only (is_local true).
interface Context {
  role: string;
  id: string;
  reason?: string;
}

const APP_CONTEXT: Context = { role: 'super_admin', id: 'staff-0001' };
const PRIVILEGED_CONTEXT: Context = { role: 'system', id: 'staff-0001', reason: 'test' };

// begin, the context, an optional role, the statement, rollback. Gives the failure of the
// statement (the test fails when the statement does not fail).
async function refusedIn(
  client: pg.Client,
  context: Context | undefined,
  role: 'prb_read' | 'prb_owner' | undefined,
  statement: (client: pg.Client) => Promise<unknown>,
): Promise<Failure> {
  await client.query('begin');
  try {
    if (role === 'prb_read') await client.query('set local role prb_read');
    if (role === 'prb_owner') await client.query('set local role prb_owner');
    if (context !== undefined) {
      await client.query(
        "select set_config('prb.actor_role', $1, true), set_config('prb.actor_id', $2, true), set_config('prb.reason', $3, true)",
        [context.role, context.id, context.reason ?? ''],
      );
    }
    return await failure(statement(client));
  } finally {
    await client.query('rollback');
  }
}

let world: World;
let insertedFrom: Date;
let insertedTo: Date;

function withCentral<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withAdmin(world, CENTRAL, fn);
}

async function asMigrator<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = await world.as('prb_migrator', MIGRATOR_PASSWORD, CENTRAL);
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function asApp<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = await world.as('prb_app', APP_PASSWORD, CENTRAL);
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// Each row of the table, as the superuser reads it.
function snapshot(): Promise<Record<string, unknown>[]> {
  return withCentral(async (client) => {
    const result = await client.query<Record<string, unknown>>(
      'select * from drive_config_version order by drive_code collate "C", version',
    );
    return result.rows;
  });
}

beforeAll(async () => {
  world = await startWorld();
  await world.drives(DRIVE);
  await asMigrator(async (client) => {
    const clock = async (): Promise<Date> => {
      const result = await client.query<{ at: Date }>('select clock_timestamp() as at');
      const at = result.rows[0]?.at;
      if (at === undefined) throw new Error('no clock row');
      return at;
    };
    insertedFrom = await clock();
    await insertRow(client, versionRow());
    insertedTo = await clock();
  });
});

afterAll(async () => {
  await world.stop();
});

describe('the central table drive_config_version', () => {
  it('TC-R1-10-38 (columns) recorded_by is the session user and recorded_at is the time of the insert', async () => {
    const columns = await withCentral(async (client) => {
      const result = await client.query<{ name: string; type: string; nullable: boolean }>(
        "select column_name as name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = 'drive_config_version' order by ordinal_position",
      );
      return result.rows.map((r) => [r.name, r.type, r.nullable]);
    });
    expect(columns).toEqual([
      ['drive_code', 'text', false],
      ['version', 'integer', false],
      ['content_hash', 'text', false],
      ['content', 'text', false],
      ['rules_version', 'text', false],
      ['recorded_at', 'timestamp with time zone', false],
      ['recorded_by', 'text', false],
    ]);

    const rows = await snapshot();
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row).toMatchObject({
      drive_code: DRIVE,
      version: 1,
      content_hash: sha256(CONTENT),
      content: CONTENT,
      rules_version: `${DRIVE}.v1`,
      recorded_by: 'prb_migrator',
    });
    const at = row?.recorded_at;
    expect(at).toBeInstanceOf(Date);
    const time = (at as Date).getTime();
    expect(time).toBeGreaterThanOrEqual(insertedFrom.getTime());
    expect(time).toBeLessThanOrEqual(insertedTo.getTime());
  });

  it('TC-R1-10-47 prb_app reads the version record and cannot change it', async () => {
    const before = await snapshot();
    expect(before).toHaveLength(1);

    await asApp(async (app) => {
      await app.query('begin');
      try {
        await app.query(
          "select set_config('prb.actor_role', 'super_admin', true), set_config('prb.actor_id', 'staff-0001', true)",
        );
        const read = await app.query('select drive_code, version from drive_config_version');
        expect(read.rows).toEqual([{ drive_code: DRIVE, version: 1 }]);
      } finally {
        await app.query('rollback');
      }

      const statements: [string, (client: pg.Client) => Promise<unknown>][] = [
        ['insert', (c) => insertRow(c, version2())],
        ['update', (c) => c.query("update drive_config_version set rules_version = 'x'")],
        ['delete', (c) => c.query('delete from drive_config_version')],
        ['truncate', (c) => c.query('truncate drive_config_version')],
      ];
      for (const [label, statement] of statements) {
        const refused = await refusedIn(app, APP_CONTEXT, undefined, statement);
        expect(refused.code, label).toBe('42501');
        expect(String(refused.message), label).toContain('permission denied');
      }
    });

    await withCentral(async (admin) => {
      const refused = await refusedIn(admin, undefined, 'prb_read', (c) =>
        c.query('select * from drive_config_version'),
      );
      expect(refused.code).toBe('42501');
      expect(String(refused.message)).toContain('permission denied');
    });

    expect(await snapshot()).toEqual(before);
  });

  it('TC-R1-10-48 no login can update, delete or truncate a version record', async () => {
    const before = await snapshot();
    expect(before).toHaveLength(1);

    const statements: [string, (client: pg.Client) => Promise<unknown>][] = [
      ['update', (c) => c.query("update drive_config_version set content_hash = repeat('0', 64)")],
      ['delete', (c) => c.query('delete from drive_config_version')],
      // R1-29: the publish tables refer to the version record, so a TRUNCATE without CASCADE
      // fails before the trigger (0A000, below). With CASCADE, the trigger refuses it.
      ['truncate', (c) => c.query('truncate drive_config_version cascade')],
    ];
    const check = async (
      client: pg.Client,
      role: 'prb_owner' | undefined,
      login: string,
    ): Promise<void> => {
      for (const [label, statement] of statements) {
        const refused = await refusedIn(client, PRIVILEGED_CONTEXT, role, statement);
        expect(refused.code, `${login} ${label}`).toBe('42501');
        expect(refused.message, `${login} ${label}`).toBe('drive_config_version_is_insert_only');
      }
      const plain = await refusedIn(client, PRIVILEGED_CONTEXT, role, (c) =>
        c.query('truncate drive_config_version'),
      );
      expect(plain.code, `${login} truncate without cascade`).toBe('0A000');
    };
    await asMigrator((client) => check(client, undefined, 'prb_migrator'));
    await withCentral((client) => check(client, 'prb_owner', 'superuser as prb_owner'));

    expect(await snapshot()).toEqual(before);
    const changes = await withCentral(async (client) => {
      const result = await client.query<{ n: number }>(
        "select count(*)::int as n from audit_change where table_name = 'drive_config_version' and operation in ('UPDATE', 'DELETE', 'TRUNCATE')",
      );
      return result.rows;
    });
    expect(changes).toEqual([{ n: 0 }]);
  });

  it('TC-R1-10-49 the constraints of the version record', async () => {
    const before = await snapshot();
    expect(before).toHaveLength(1);
    const other = '{"a":2}';
    // 1 byte more than the limit of 1 MiB, with its valid hash.
    const big = 'x'.repeat(1_048_577);

    await asMigrator(async (client) => {
      const insert = (row: Row) =>
        refusedIn(client, undefined, undefined, (c) => insertRow(c, row));
      const cases: [string, Row, string, string][] = [
        [
          '(a)',
          versionRow({ drive_code: 'no_such_drive', rules_version: 'no_such_drive.v1' }),
          '23503',
          'drive_config_version_drive_code_fkey',
        ],
        [
          '(b)',
          versionRow({ version: 2, content_hash: 'ABC', rules_version: `${DRIVE}.v2` }),
          '23514',
          'drive_config_version_content_hash_check',
        ],
        [
          '(c)',
          versionRow({ version: 2, content_hash: sha256(other), rules_version: `${DRIVE}.v2` }),
          '23514',
          'drive_config_version_content_hash_check',
        ],
        [
          '(d)',
          versionRow({ version: 0, rules_version: `${DRIVE}.v0` }),
          '23514',
          'drive_config_version_version_check',
        ],
        ['(e)', versionRow(), '23505', 'drive_config_version_pkey'],
        [
          'size',
          versionRow({
            version: 2,
            content: big,
            content_hash: sha256(big),
            rules_version: `${DRIVE}.v2`,
          }),
          '23514',
          'drive_config_version_content_size_check',
        ],
        [
          'rules_version',
          { ...version2(), rules_version: 'x.v1' },
          '23514',
          'drive_config_version_rules_version_check',
        ],
      ];
      for (const [label, row, code, constraint] of cases) {
        const refused = await insert(row);
        expect(refused.code, label).toBe(code);
        expect(refused.constraint, label).toBe(constraint);
      }

      // (f) The registry row of the drive stays while a version record names it.
      const deleted = await refusedIn(client, PRIVILEGED_CONTEXT, undefined, (c) =>
        c.query('delete from drive_database where drive_code = $1', [DRIVE]),
      );
      // PostgreSQL 16 gives 23503, and PostgreSQL 18 gives 23001 (restrict_violation).
      expect(['23503', '23001'], '(f)').toContain(deleted.code);
      expect(deleted.constraint, '(f)').toBe('drive_config_version_drive_code_fkey');
    });

    const registry = await withCentral(async (client) => {
      const result = await client.query<{ drive_code: string }>(
        'select drive_code from drive_database where drive_code = $1',
        [DRIVE],
      );
      return result.rows;
    });
    expect(registry).toEqual([{ drive_code: DRIVE }]);
    expect(await snapshot()).toEqual(before);
  });

  it('TC-R1-10-39 (triggers) the table has the audit triggers', async () => {
    await withCentral(async (client) => {
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);

      const triggers = await client.query<{ name: string; args: string }>(
        "select t.tgname as name, encode(t.tgargs, 'hex') as args from pg_trigger t where t.tgrelid = 'public.drive_config_version'::regclass and not t.tgisinternal order by t.tgname collate \"C\"",
      );
      const args = (hex: string): string[] =>
        Buffer.from(hex, 'hex')
          .toString('utf8')
          .split('\0')
          .filter((a) => a !== '');
      expect(triggers.rows.map((r) => [r.name, args(r.args)])).toEqual([
        ['audit_delete_guard', []],
        ['audit_row', ['drive_code', 'version']],
        ['audit_truncate', []],
        // R1-108 (0038): the alerts, and the request of a version of prb_recorder.
        ['drive_config_alert_recorded', []],
        ['drive_config_version_insert_only', []],
        ['drive_config_version_request', []],
      ]);

      const changes = await client.query<Record<string, unknown>>(
        "select operation, db_user, row_key, new_row ->> 'content_hash' as content_hash from audit_change where table_name = 'drive_config_version' order by id",
      );
      expect(changes.rows).toEqual([
        {
          operation: 'INSERT',
          db_user: 'prb_migrator',
          row_key: { drive_code: DRIVE, version: 1 },
          content_hash: sha256(CONTENT),
        },
      ]);
    });
  });

  it('TC-R1-10-92 the comment names the limit: the table owner can still disable the trigger', async () => {
    const text = readFileSync(
      new URL('../migrations/central/0008_drive_config_version.sql', import.meta.url),
      'utf8',
    );
    const comment = text
      .split('\n')
      .filter((line) => line.startsWith('--'))
      .map((line) => line.replace(/^--\s?/, ''))
      .join(' ');
    expect(comment).toMatch(/owner \(prb_owner\)[^.]*can still disable the trigger/);
    expect(comment).not.toMatch(/for each login and also for the owner/);

    const before = await snapshot();
    // The owner can disable it (the statement runs in a transaction that is rolled back).
    await asMigrator(async (client) => {
      await client.query('begin');
      try {
        await client.query('set local role prb_owner');
        await client.query(
          'alter table drive_config_version disable trigger drive_config_version_insert_only',
        );
      } finally {
        await client.query('rollback');
      }
    });
    // prb_app is not the owner.
    const refused = await asApp((client) =>
      failure(
        client.query(
          'alter table drive_config_version disable trigger drive_config_version_insert_only',
        ),
      ),
    );
    expect(refused.code).toBe('42501');

    const enabled = await withCentral(async (client) => {
      const result = await client.query<{ tgenabled: string }>(
        "select tgenabled from pg_trigger where tgname = 'drive_config_version_insert_only'",
      );
      return result.rows;
    });
    expect(enabled).toEqual([{ tgenabled: 'O' }]);
    expect(await snapshot()).toEqual(before);
  });
});
