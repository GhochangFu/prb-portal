// R1-03 migration 0002, part 2: the audit tables accept INSERT only (owner rule 2, answers Q1 to
// Q3). Each statement is a literal. Each attempt runs in its own transaction and is rolled back.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MigrationError,
  migrateAllDrives,
  migrateCentral,
  type MigrationOptions,
} from '../src/index.js';
import { driveDb, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const SQL_USER = { user: 'sql_user_1', password: 'sql-Test-Pw5' };
const PROBE = { user: 'prb_probe', password: 'probe-Test-Pw4' };
const DRIVE = driveDb('drive_a');
const DATABASES = ['prb_central', DRIVE];
const AUDIT_TABLES = ['audit_event', 'audit_change'];
const REFUSED = 'audit_log_is_insert_only';

const TABLE_PRIVILEGES = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
];
const SEQUENCE_PRIVILEGES = ['USAGE', 'SELECT', 'UPDATE'];

const COMMON_COLUMNS = [
  'id',
  'seq',
  'prev_hash',
  'hash',
  'linked_at',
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
];
const COLUMNS: Record<string, string[]> = {
  audit_event: [...COMMON_COLUMNS, 'action', 'object_type', 'object_id', 'old_value', 'new_value'],
  audit_change: [...COMMON_COLUMNS, 'table_name', 'operation', 'row_key', 'old_row', 'new_row'],
};

// The functions of the audit part (regprocedure text). Tasks 4 and 5 add theirs.
const AUDIT_FUNCTIONS = ['audit_guard_row()', 'audit_guard_stmt()', 'audit_stamp()'];
// The functions that prb_app can execute.
const APP_FUNCTIONS: string[] = [];

type Run = (client: pg.Client) => Promise<pg.QueryResult>;
type Statement = readonly [label: string, run: Run];
interface Outcome {
  code: unknown;
  message: unknown;
  constraint?: unknown; // the constraint or column that PostgreSQL names in the error
}

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

function opts(dir: string): MigrationOptions {
  return { url: world.migratorUrl, migrationsDir: dir };
}

// The 2 inserts of TC-R1-03-06.
const INSERT_EVENT: Run = (c) =>
  c.query(
    "insert into audit_event (actor_id, actor_role, action, object_type, object_id) values ('staff-1', 'prb_admin', 'test.insert', 'test', '1')",
  );
const INSERT_CHANGE: Run = (c) =>
  c.query(
    "insert into audit_change (table_name, operation, row_key) values ('t', 'INSERT', '{\"id\": 1}')",
  );

// The central database and the drives drive_a and drive_b, with all files. As prb_app, the 2 rows
// of TC-R1-03-06 in prb_central and in prb_drive_drive_a.
async function stateWithRows(): Promise<void> {
  await world.drives('drive_a', 'drive_b');
  for (const database of DATABASES) {
    await withLogin(world, APP, database, async (app) => {
      for (const insert of [INSERT_EVENT, INSERT_CHANGE]) {
        const result = await insert(app);
        expect(result.rowCount).toBe(1);
      }
    });
  }
}

interface AuditRows {
  event: string[];
  change: string[];
  counts: number[];
}

// All rows of both audit tables, read as admin.
async function auditRows(database: string): Promise<AuditRows> {
  return withAdmin(world, database, async (admin) => {
    const event = await admin.query<{ row: string }>(
      'select to_jsonb(t)::text as row from audit_event t order by id',
    );
    const change = await admin.query<{ row: string }>(
      'select to_jsonb(t)::text as row from audit_change t order by id',
    );
    const counts = await admin.query<{ e: number; c: number }>(
      'select (select count(*) from audit_event)::int as e, (select count(*) from audit_change)::int as c',
    );
    const count = counts.rows[0];
    return {
      event: event.rows.map((r) => r.row),
      change: change.rows.map((r) => r.row),
      counts: [count?.e ?? -1, count?.c ?? -1],
    };
  });
}

async function allAuditRows(databases: readonly string[]): Promise<Map<string, AuditRows>> {
  const rows = new Map<string, AuditRows>();
  for (const database of databases) rows.set(database, await auditRows(database));
  return rows;
}

function codeOf(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : '?';
}

// Runs the setup and the statement in one transaction, then rolls back. `code` is 'none' when the
// statement gives no error. A failure of the setup is not an outcome: it fails the test.
async function attempt(client: pg.Client, run: Run, setup: readonly Run[] = []): Promise<Outcome> {
  await client.query('begin');
  try {
    for (const step of setup) await step(client);
    try {
      await run(client);
      return { code: 'none', message: undefined };
    } catch (error) {
      const fields = typeof error === 'object' && error !== null ? error : {};
      return {
        code: codeOf(error),
        message: error instanceof Error ? error.message : undefined,
        constraint:
          'constraint' in fields && fields.constraint !== undefined
            ? fields.constraint
            : 'column' in fields
              ? fields.column
              : undefined,
      };
    }
  } finally {
    await client.query('rollback');
  }
}

// Each statement fails with 42501 (and the message of the guard when `message` is set).
async function expectRefused(
  client: pg.Client,
  label: string,
  statements: readonly Statement[],
  setup: readonly Run[] = [],
  message?: string,
): Promise<void> {
  for (const [name, run] of statements) {
    const outcome = await attempt(client, run, setup);
    expect(outcome.code, `${label}: ${name}`).toBe('42501');
    if (message !== undefined) expect(outcome.message, `${label}: ${name}`).toBe(message);
  }
}

// sql_user_1 (member of prb_read) and prb_probe (no role), with CONNECT on both databases. The
// roles are server-wide: a test makes them once and grants CONNECT after each state.
async function ensureLogins(): Promise<void> {
  await withAdmin(world, 'postgres', async (admin) => {
    const found = await admin.query<{ rolname: string }>(
      "select rolname from pg_roles where rolname in ('sql_user_1', 'prb_probe')",
    );
    const names = found.rows.map((r) => r.rolname);
    if (!names.includes('sql_user_1')) {
      await admin.query("create role sql_user_1 login password 'sql-Test-Pw5' in role prb_read");
    }
    if (!names.includes('prb_probe')) {
      await admin.query("create role prb_probe login password 'probe-Test-Pw4'");
    }
    await admin.query('grant connect on database prb_central to sql_user_1, prb_probe');
    await admin.query('grant connect on database prb_drive_drive_a to sql_user_1, prb_probe');
  });
}

const UPDATES: Statement[] = [
  [
    'update audit_event where seq = 1',
    (c) => c.query("update audit_event set reason = 'x' where seq = 1"),
  ],
  [
    'update audit_change where seq = 1',
    (c) => c.query("update audit_change set new_row = '{}' where seq = 1"),
  ],
  [
    'update audit_event where false',
    (c) => c.query("update audit_event set reason = 'x' where false"),
  ],
];

const DELETES: Statement[] = [
  ['delete audit_event where seq = 1', (c) => c.query('delete from audit_event where seq = 1')],
  ['delete audit_change', (c) => c.query('delete from audit_change')],
  ['delete audit_event where false', (c) => c.query('delete from audit_event where false')],
];

const TRUNCATES: Statement[] = [
  ['truncate audit_event', (c) => c.query('truncate audit_event')],
  ['truncate audit_change', (c) => c.query('truncate audit_change')],
  ['truncate both', (c) => c.query('truncate audit_event, audit_change')],
];

// Each statement of TC-R1-03-15 other than the grant.
const OTHER_WAYS: Statement[] = [
  ['disable trigger', (c) => c.query('alter table audit_event disable trigger all')],
  ['drop table', (c) => c.query('drop table audit_change')],
  ['add column', (c) => c.query('alter table audit_event add column x int')],
  ['create rule', (c) => c.query('create rule r as on insert to audit_event do instead nothing')],
  [
    'create trigger',
    (c) =>
      c.query(
        'create trigger t before insert on audit_change for each row execute function suppress_redundant_updates_trigger()',
      ),
  ],
  ['session_replication_role', (c) => c.query('set session_replication_role = replica')],
  [
    'insert on conflict do update',
    (c) =>
      c.query(
        "insert into audit_event (action, actor_role) values ('a', 'system') on conflict (id) do update set reason = 'x'",
      ),
  ],
  [
    'merge delete',
    (c) =>
      c.query(
        'merge into audit_event e using (select 1 as s) x on e.seq = x.s when matched then delete',
      ),
  ],
  ['references', (c) => c.query('create table t_ref (s bigint references audit_event (id))')],
];

// Update, delete and truncate of each audit table (TC-R1-03-16).
const OWNER_CHANGES: Statement[] = [
  ['update audit_event', (c) => c.query("update audit_event set reason = 'x' where seq = 1")],
  ['delete audit_event', (c) => c.query('delete from audit_event where seq = 1')],
  ['truncate audit_event', (c) => c.query('truncate audit_event')],
  ['update audit_change', (c) => c.query("update audit_change set reason = 'x' where seq = 1")],
  ['delete audit_change', (c) => c.query('delete from audit_change where seq = 1')],
  ['truncate audit_change', (c) => c.query('truncate audit_change')],
];

// The same changes on each row (the row guard sees them).
const EVERY_ROW: Statement[] = [
  ['update each audit_event row', (c) => c.query("update audit_event set reason = 'x'")],
  ['update each audit_change row', (c) => c.query("update audit_change set reason = 'x'")],
];
const DELETE_EVERY_ROW: Statement[] = [
  ['delete each audit_event row', (c) => c.query('delete from audit_event')],
  ['delete each audit_change row', (c) => c.query('delete from audit_change')],
];

// What sql_user_1 and prb_probe try on each audit table (TC-R1-03-18).
const OUTSIDER: Statement[] = [
  ['select audit_event', (c) => c.query('select * from audit_event')],
  ['insert audit_event', INSERT_EVENT],
  ['update audit_event', (c) => c.query("update audit_event set reason = 'x'")],
  ['delete audit_event', (c) => c.query('delete from audit_event')],
  ['truncate audit_event', (c) => c.query('truncate audit_event')],
  ['select audit_change', (c) => c.query('select * from audit_change')],
  ['insert audit_change', INSERT_CHANGE],
  ['update audit_change', (c) => c.query("update audit_change set reason = 'x'")],
  ['delete audit_change', (c) => c.query('delete from audit_change')],
  ['truncate audit_change', (c) => c.query('truncate audit_change')],
];

describe('the audit tables accept INSERT only (migration 0002)', () => {
  it.each([
    {
      name: 'TC-R1-03-08 prb_app cannot update the audit tables of the central database',
      database: 'prb_central',
    },
    {
      name: 'TC-R1-03-09 prb_app cannot update the audit tables of a drive database',
      database: DRIVE,
    },
  ])('$name', async ({ database }) => {
    await stateWithRows();
    const before = await auditRows(database);
    await withLogin(world, APP, database, (app) => expectRefused(app, database, UPDATES));
    expect(await auditRows(database)).toEqual(before);
  });

  it.each([
    {
      name: 'TC-R1-03-10 prb_app cannot delete from the audit tables of the central database',
      database: 'prb_central',
    },
    {
      name: 'TC-R1-03-11 prb_app cannot delete from the audit tables of a drive database',
      database: DRIVE,
    },
  ])('$name', async ({ database }) => {
    await stateWithRows();
    const before = await auditRows(database);
    await withLogin(world, APP, database, (app) => expectRefused(app, database, DELETES));
    expect(await auditRows(database)).toEqual(before);
  });

  it.each([
    {
      name: 'TC-R1-03-12 prb_app cannot truncate the audit tables of the central database',
      database: 'prb_central',
    },
    {
      name: 'TC-R1-03-13 prb_app cannot truncate the audit tables of a drive database',
      database: DRIVE,
    },
  ])('$name', async ({ database }) => {
    await stateWithRows();
    const before = await auditRows(database);
    await withLogin(world, APP, database, (app) => expectRefused(app, database, TRUNCATES));
    const after = await auditRows(database);
    expect(after.counts).toEqual(before.counts);
    expect(after).toEqual(before);
  });

  it('TC-R1-03-14 prb_app has only INSERT and SELECT on the audit tables', async () => {
    await stateWithRows();
    for (const database of DATABASES) {
      await withAdmin(world, database, async (admin) => {
        for (const table of AUDIT_TABLES) {
          for (const p of TABLE_PRIVILEGES) {
            const result = await admin.query<{ ok: boolean }>(
              "select has_table_privilege('prb_app', $1, $2) as ok",
              [table, p],
            );
            expect(result.rows[0]?.ok, `${database} ${table} ${p}`).toBe(
              p === 'INSERT' || p === 'SELECT',
            );
          }
          const columns = await admin.query<{ column_name: string }>(
            "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
            [table],
          );
          const names = columns.rows.map((r) => r.column_name);
          expect(names, `${database} ${table}`).toEqual(COLUMNS[table]);
          for (const column of names) {
            for (const p of ['UPDATE', 'REFERENCES']) {
              const result = await admin.query<{ ok: boolean }>(
                "select has_column_privilege('prb_app', $1::text, $2::text, $3::text) as ok",
                [table, column, p],
              );
              expect(result.rows[0]?.ok, `${database} ${table}.${column} ${p}`).toBe(false);
            }
          }
          // The id sequences: no right for prb_app (the stamp takes the next value).
          for (const p of SEQUENCE_PRIVILEGES) {
            const result = await admin.query<{ ok: boolean }>(
              "select has_sequence_privilege('prb_app', $1::text || '_id_seq', $2::text) as ok",
              [table, p],
            );
            expect(result.rows[0]?.ok, `${database} ${table}_id_seq ${p}`).toBe(false);
          }
        }
      });
    }
  });

  it('TC-R1-03-15 prb_app has no other way to change the audit tables', async () => {
    await stateWithRows();
    const before = await allAuditRows(DATABASES);
    for (const database of DATABASES) {
      await withLogin(world, APP, database, async (app) => {
        await expectRefused(app, database, OTHER_WAYS);
        // PostgreSQL can give only the warning "no privileges were granted" (point N2). The
        // check of the right runs in the same transaction, before the rollback.
        await app.query('begin');
        try {
          let code: unknown = 'none';
          try {
            await app.query('grant update on audit_event to prb_app');
          } catch (error) {
            code = codeOf(error);
          }
          expect(['none', '42501'], `${database}: grant`).toContain(code);
          if (code === 'none') {
            const inside = await app.query<{ ok: boolean }>(
              "select has_table_privilege('prb_app', 'audit_event', 'UPDATE') as ok",
            );
            expect(inside.rows[0]?.ok, `${database}: UPDATE after the grant`).toBe(false);
          }
        } finally {
          await app.query('rollback');
        }
        const after = await app.query<{ ok: boolean }>(
          "select has_table_privilege('prb_app', 'audit_event', 'UPDATE') as ok",
        );
        expect(after.rows[0]?.ok, `${database}: UPDATE`).toBe(false);
      });
    }
    expect(await allAuditRows(DATABASES)).toEqual(before);
  });

  it('TC-R1-03-16 prb_migrator and prb_owner cannot change the audit tables', async () => {
    await stateWithRows();
    const before = await allAuditRows(DATABASES);
    const asOwner: Run = (c) => c.query('set local role prb_owner');
    const linkOn: Run = (c) => c.query("set local prb.audit_link = 'on'");
    for (const database of DATABASES) {
      await withLogin(world, MIGRATOR, database, async (migrator) => {
        await expectRefused(migrator, `${database} prb_migrator`, OWNER_CHANGES);
        await expectRefused(migrator, `${database} prb_owner`, OWNER_CHANGES, [asOwner], REFUSED);
        // The link setting does not open DELETE, TRUNCATE or a plain UPDATE (the row guard).
        await expectRefused(
          migrator,
          `${database} prb_owner, link on`,
          [...OWNER_CHANGES.filter(([name]) => !name.startsWith('update')), ...EVERY_ROW],
          [asOwner, linkOn],
          REFUSED,
        );
        // Without the statement guard, the row guard alone refuses each row.
        await expectRefused(
          migrator,
          `${database} prb_owner, no statement guard`,
          [...EVERY_ROW, ...DELETE_EVERY_ROW],
          [
            asOwner,
            (c) => c.query('alter table audit_event disable trigger audit_guard_stmt'),
            (c) => c.query('alter table audit_change disable trigger audit_guard_stmt'),
          ],
          REFUSED,
        );
      });
    }
    expect(await allAuditRows(DATABASES)).toEqual(before);
  });

  it('TC-R1-03-17 a migration file cannot change the audit tables', async () => {
    await stateWithRows();
    const databases = [...DATABASES, driveDb('drive_b')];
    const before = await allAuditRows(databases);
    const files: Record<string, string> = {
      test_audit_update: "update audit_event set reason = 'x'",
      test_audit_delete: 'delete from audit_change',
      test_audit_truncate: 'truncate audit_event',
    };
    for (const [name, text] of Object.entries(files)) {
      const central = await testFolder('central', { [`9002_${name}`]: text });
      const error = await rejection(migrateCentral(opts(central)));
      expect(error, name).toBeInstanceOf(MigrationError);
      expect(error, name).toMatchObject({
        code: 'migration_failed',
        migration: `9002_${name}`,
        sqlState: '42501',
      });

      const drive = await testFolder('drive', { [`9202_${name}`]: text });
      expect(await migrateAllDrives(opts(drive)), name).toMatchObject({
        status: 'failed',
        failedDrive: 'drive_a',
        migration: `9202_${name}`,
        reason: 'migration_failed',
        sqlState: '42501',
      });
    }
    for (const database of databases) {
      await withAdmin(world, database, async (admin) => {
        const history = await admin.query<{ name: string }>(
          "select name from schema_migration where name like '9%'",
        );
        expect(history.rows, database).toEqual([]);
      });
    }
    expect(await allAuditRows(databases)).toEqual(before);
  });

  it('TC-R1-03-18 prb_read members and other logins cannot use the audit tables', async () => {
    await stateWithRows();
    await ensureLogins();
    const before = await allAuditRows(DATABASES);
    for (const database of DATABASES) {
      for (const login of [SQL_USER, PROBE]) {
        await withLogin(world, login, database, (client) =>
          expectRefused(client, `${database} ${login.user}`, OUTSIDER),
        );
      }
      await withAdmin(world, database, async (admin) => {
        for (const role of ['public', 'prb_read']) {
          for (const table of AUDIT_TABLES) {
            for (const p of TABLE_PRIVILEGES) {
              const result = await admin.query<{ ok: boolean }>(
                'select has_table_privilege($1::name, $2::text, $3::text) as ok',
                [role, table, p],
              );
              expect(result.rows[0]?.ok, `${database} ${role} ${table} ${p}`).toBe(false);
            }
          }
        }
      });
    }
    expect(await allAuditRows(DATABASES)).toEqual(before);
  });

  it('TC-R1-03-19 each function of schema public has a safe owner, search_path and EXECUTE', async () => {
    await stateWithRows();
    // A function of a later file: the default of migration 0002 gives PUBLIC no EXECUTE on it.
    const fn = 'create function t_after_fn() returns int language sql as $$select 1$$';
    await migrateCentral(opts(await testFolder('central', { '9003_test_function': fn })));
    expect(
      await migrateAllDrives(opts(await testFolder('drive', { '9203_test_function': fn }))),
    ).toMatchObject({ status: 'ok' });
    await ensureLogins();

    interface FunctionRow {
      signature: string;
      owner: string;
      definer: boolean;
      config: string[] | null;
      trigger: boolean;
    }
    for (const database of DATABASES) {
      const functions = await withAdmin(world, database, async (admin) => {
        const result = await admin.query<FunctionRow>(
          "select p.oid::regprocedure::text as signature, pg_get_userbyid(p.proowner) as owner, p.prosecdef as definer, p.proconfig as config, p.prorettype = 'trigger'::regtype as trigger from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by 1",
        );
        return result.rows;
      });
      const names = functions.map((f) => f.signature);
      // The list is read from the catalog: first, the expected functions must be in it.
      expect(names, database).toEqual(expect.arrayContaining([...AUDIT_FUNCTIONS, 't_after_fn()']));

      await withAdmin(world, database, async (admin) => {
        for (const f of functions) {
          expect(f.owner, `${database} ${f.signature}`).toBe('prb_owner');
          if (f.definer) {
            expect(
              (f.config ?? []).some((s) => s.startsWith('search_path=')),
              `${database} ${f.signature} search_path`,
            ).toBe(true);
          }
          // Each audit function, also one that is not security definer, fixes its search_path
          // with pg_temp last: a caller cannot put its own objects in front of the ones it uses.
          if (AUDIT_FUNCTIONS.includes(f.signature)) {
            expect(
              (f.config ?? []).some((s) => /^search_path=.*\bpg_temp$/.test(s)),
              `${database} ${f.signature} search_path with pg_temp last`,
            ).toBe(true);
          }
          for (const role of ['public', 'prb_read', 'prb_app']) {
            const result = await admin.query<{ ok: boolean }>(
              "select has_function_privilege($1::name, $2::text, 'EXECUTE') as ok",
              [role, f.signature],
            );
            expect(result.rows[0]?.ok, `${database} ${role} ${f.signature}`).toBe(
              role === 'prb_app' && APP_FUNCTIONS.includes(f.signature),
            );
          }
        }
      });

      // A call of each function that is not a trigger function, with a null for each argument.
      await withLogin(world, SQL_USER, database, async (user) => {
        for (const f of functions.filter((x) => !x.trigger)) {
          const outcome = await attempt(
            user,
            (c) =>
              c.query(
                "do $$ declare v_call text; begin select format('select %s(%s)', p.oid::regproc, coalesce(string_agg('null::' || format_type(a.t, null), ', ' order by a.n), '')) into v_call from pg_proc p left join lateral unnest(p.proargtypes::oid[]) with ordinality as a(t, n) on true where p.oid = current_setting('prb.test_function')::regprocedure group by p.oid; execute v_call; end $$",
              ),
            [(c) => c.query("select set_config('prb.test_function', $1, true)", [f.signature])],
          );
          expect(outcome.code, `${database} sql_user_1 ${f.signature}`).toBe('42501');
        }
      });
    }
  });

  it('TC-R1-03-20 the database ignores the link values and the stamps of an insert', async () => {
    await stateWithRows();
    const before = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ i: string }>(
        'select coalesce(max(id), 0)::text as i from audit_event',
      );
      return BigInt(result.rows[0]?.i ?? '0');
    });

    const { id, txid } = await withLogin(world, APP, DRIVE, async (app) => {
      await app.query('begin');
      try {
        const inserted = await app.query<{ id: string }>(
          "insert into audit_event (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, actor_role, action) values (1, 1, repeat('f', 64), repeat('a', 64), '2020-01-01T00:00:00Z', '2020-01-01T00:00:00Z', 'sql_user_1', 'system', 'test.forged') returning id::text as id",
        );
        expect(inserted.rowCount).toBe(1);
        const current = await app.query<{ txid: string }>('select txid_current()::text as txid');
        await app.query('commit');
        return { id: inserted.rows[0]?.id ?? '', txid: current.rows[0]?.txid };
      } catch (error) {
        await app.query('rollback');
        throw error;
      }
    });

    expect(BigInt(id)).toBeGreaterThan(before);
    expect(id).not.toBe('1');
    await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query(
        "select seq, prev_hash, hash, linked_at, db_user, txid::text as txid, extract(epoch from (clock_timestamp() - recorded_at))::float8 as age, (select count(*)::int from audit_event where id = 1) as ones from audit_event where id = $1::bigint and action = 'test.forged'",
        [id],
      );
      expect(result.rows).toHaveLength(1);
      const row = result.rows[0] as { age: number };
      expect(row).toMatchObject({
        seq: null,
        prev_hash: null,
        hash: null,
        linked_at: null,
        db_user: 'prb_app',
        txid,
        ones: 1,
      });
      expect(row.age).toBeGreaterThanOrEqual(0);
      expect(row.age).toBeLessThan(5);
    });
  });

  it('TC-R1-03-116 the audit tables refuse invalid values', async () => {
    await stateWithRows();
    const before = await allAuditRows(DATABASES);
    // [label, statement, SQLSTATE, constraint or column]. One bad value in each statement.
    type Bad = readonly [label: string, run: Run, code: string, name: string];
    const asApp: Bad[] = [
      [
        'event actor_role',
        (c) => c.query("insert into audit_event (actor_role, action) values ('root', 'a')"),
        '23514',
        'audit_event_actor_role_check',
      ],
      [
        'event device 513',
        (c) =>
          c.query(
            "insert into audit_event (actor_role, action, device) values ('system', 'a', repeat('x', 513))",
          ),
        '23514',
        'audit_event_device_check',
      ],
      [
        'event reason empty',
        (c) =>
          c.query(
            "insert into audit_event (actor_role, action, reason) values ('system', 'a', '')",
          ),
        '23514',
        'audit_event_reason_check',
      ],
      [
        'event reason 1001',
        (c) =>
          c.query(
            "insert into audit_event (actor_role, action, reason) values ('system', 'a', repeat('x', 1001))",
          ),
        '23514',
        'audit_event_reason_check',
      ],
      [
        'event order_no empty',
        (c) =>
          c.query(
            "insert into audit_event (actor_role, action, order_no) values ('system', 'a', '')",
          ),
        '23514',
        'audit_event_order_no_check',
      ],
      [
        'event order_no 101',
        (c) =>
          c.query(
            "insert into audit_event (actor_role, action, order_no) values ('system', 'a', repeat('x', 101))",
          ),
        '23514',
        'audit_event_order_no_check',
      ],
      [
        'event action empty',
        (c) => c.query("insert into audit_event (actor_role, action) values ('system', '')"),
        '23514',
        'audit_event_action_check',
      ],
      [
        'event action 101',
        (c) =>
          c.query(
            "insert into audit_event (actor_role, action) values ('system', repeat('x', 101))",
          ),
        '23514',
        'audit_event_action_check',
      ],
      [
        'event actor_role null',
        (c) => c.query("insert into audit_event (action) values ('a')"),
        '23502',
        'actor_role',
      ],
      [
        'event action null',
        (c) => c.query("insert into audit_event (actor_role) values ('system')"),
        '23502',
        'action',
      ],
      [
        'change actor_role',
        (c) =>
          c.query(
            "insert into audit_change (table_name, operation, actor_role) values ('t', 'INSERT', 'root')",
          ),
        '23514',
        'audit_change_actor_role_check',
      ],
      [
        'change device 513',
        (c) =>
          c.query(
            "insert into audit_change (table_name, operation, device) values ('t', 'INSERT', repeat('x', 513))",
          ),
        '23514',
        'audit_change_device_check',
      ],
      [
        'change reason 1001',
        (c) =>
          c.query(
            "insert into audit_change (table_name, operation, reason) values ('t', 'INSERT', repeat('x', 1001))",
          ),
        '23514',
        'audit_change_reason_check',
      ],
      [
        'change order_no 101',
        (c) =>
          c.query(
            "insert into audit_change (table_name, operation, order_no) values ('t', 'INSERT', repeat('x', 101))",
          ),
        '23514',
        'audit_change_order_no_check',
      ],
      [
        'change operation',
        (c) => c.query("insert into audit_change (table_name, operation) values ('t', 'MERGE')"),
        '23514',
        'audit_change_operation_check',
      ],
      [
        'change operation lower case',
        (c) => c.query("insert into audit_change (table_name, operation) values ('t', 'insert')"),
        '23514',
        'audit_change_operation_check',
      ],
      [
        'change table_name null',
        (c) => c.query("insert into audit_change (operation) values ('INSERT')"),
        '23502',
        'table_name',
      ],
      [
        'change operation null',
        (c) => c.query("insert into audit_change (table_name) values ('t')"),
        '23502',
        'operation',
      ],
    ];
    // The limits count Unicode code points, not bytes (3 bytes for each Bengali letter).
    const atLimit: Statement[] = [
      [
        'event at the limits',
        (c) =>
          c.query(
            "insert into audit_event (actor_role, action, device, reason, order_no) values ('candidate', repeat('অ', 100), repeat('অ', 512), repeat('অ', 1000), repeat('অ', 100))",
          ),
      ],
      [
        'change at the limits',
        (c) =>
          c.query(
            "insert into audit_change (table_name, operation, actor_role, device, reason, order_no) values ('t', 'TRUNCATE', 'vle_operator', repeat('অ', 512), repeat('অ', 1000), repeat('অ', 100))",
          ),
      ],
    ];
    // The link columns: prb_app cannot set them (the stamp clears them). As prb_owner, with the
    // stamp off in the rolled-back transaction.
    const asOwner: Run[] = [
      (c) => c.query('set local role prb_owner'),
      (c) => c.query('alter table audit_event disable trigger audit_stamp'),
      (c) => c.query('alter table audit_change disable trigger audit_stamp'),
    ];
    const linkBad: Bad[] = [
      [
        'event prev_hash',
        (c) =>
          c.query(
            "insert into audit_event (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, txid, actor_role, action) values (100001, 100001, repeat('0', 63), repeat('a', 64), now(), now(), 'x', 1, 'system', 'a')",
          ),
        '23514',
        'audit_event_prev_hash_check',
      ],
      [
        'event hash',
        (c) =>
          c.query(
            "insert into audit_event (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, txid, actor_role, action) values (100001, 100001, repeat('0', 64), repeat('A', 64), now(), now(), 'x', 1, 'system', 'a')",
          ),
        '23514',
        'audit_event_hash_check',
      ],
      [
        'event link columns',
        (c) =>
          c.query(
            "insert into audit_event (id, seq, recorded_at, db_user, txid, actor_role, action) values (100001, 100001, now(), 'x', 1, 'system', 'a')",
          ),
        '23514',
        'audit_event_link_check',
      ],
      [
        'change prev_hash',
        (c) =>
          c.query(
            "insert into audit_change (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, txid, table_name, operation) values (100001, 100001, repeat('g', 64), repeat('a', 64), now(), now(), 'x', 1, 't', 'INSERT')",
          ),
        '23514',
        'audit_change_prev_hash_check',
      ],
      [
        'change hash',
        (c) =>
          c.query(
            "insert into audit_change (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, txid, table_name, operation) values (100001, 100001, repeat('0', 64), repeat('a', 65), now(), now(), 'x', 1, 't', 'INSERT')",
          ),
        '23514',
        'audit_change_hash_check',
      ],
      [
        'change link columns',
        (c) =>
          c.query(
            "insert into audit_change (id, prev_hash, hash, linked_at, recorded_at, db_user, txid, table_name, operation) values (100001, repeat('0', 64), repeat('a', 64), now(), now(), 'x', 1, 't', 'INSERT')",
          ),
        '23514',
        'audit_change_link_check',
      ],
    ];
    // The same rows with valid link values are accepted: each refusal above comes from one value.
    const linkGood: Statement[] = [
      [
        'event linked row',
        (c) =>
          c.query(
            "insert into audit_event (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, txid, actor_role, action) values (100001, 100001, repeat('0', 64), repeat('a', 64), now(), now(), 'x', 1, 'system', 'a')",
          ),
      ],
      [
        'change linked row',
        (c) =>
          c.query(
            "insert into audit_change (id, seq, prev_hash, hash, linked_at, recorded_at, db_user, txid, table_name, operation) values (100001, 100001, repeat('0', 64), repeat('a', 64), now(), now(), 'x', 1, 't', 'INSERT')",
          ),
      ],
    ];

    const expectBad = async (
      client: pg.Client,
      label: string,
      list: readonly Bad[],
      setup: readonly Run[] = [],
    ): Promise<void> => {
      for (const [name, run, code, constraint] of list) {
        const outcome = await attempt(client, run, setup);
        expect({ code: outcome.code, constraint: outcome.constraint }, `${label}: ${name}`).toEqual(
          { code, constraint },
        );
      }
    };
    const expectAccepted = async (
      client: pg.Client,
      label: string,
      list: readonly Statement[],
      setup: readonly Run[] = [],
    ): Promise<void> => {
      for (const [name, run] of list) {
        expect((await attempt(client, run, setup)).code, `${label}: ${name}`).toBe('none');
      }
    };

    for (const database of DATABASES) {
      await withLogin(world, APP, database, async (app) => {
        await expectBad(app, `${database} prb_app`, asApp);
        await expectAccepted(app, `${database} prb_app`, atLimit);
      });
      await withLogin(world, MIGRATOR, database, async (migrator) => {
        await expectBad(migrator, `${database} prb_owner`, linkBad, asOwner);
        await expectAccepted(migrator, `${database} prb_owner`, linkGood, asOwner);
      });
    }
    expect(await allAuditRows(DATABASES)).toEqual(before);
  });

  it('TC-R1-03-117 the stamp refuses a table that is not an audit table', async () => {
    await stateWithRows();
    await withLogin(world, MIGRATOR, DRIVE, async (migrator) => {
      const outcome = await attempt(
        migrator,
        (c) => c.query('insert into t_stamp (id) values (1)'),
        [
          (c) => c.query('set local role prb_owner'),
          (c) =>
            c.query(
              'create table t_stamp (id bigint, seq bigint, prev_hash text, hash text, linked_at timestamptz, recorded_at timestamptz, db_user text, txid bigint)',
            ),
          (c) =>
            c.query(
              'create trigger audit_stamp before insert on t_stamp for each row execute function audit_stamp()',
            ),
        ],
      );
      expect(outcome).toMatchObject({ code: '22023', message: 'not_an_audit_table' });
    });
    await withAdmin(world, DRIVE, async (admin) => {
      const table = await admin.query<{ found: boolean }>(
        "select to_regclass('public.t_stamp') is not null as found",
      );
      expect(table.rows).toEqual([{ found: false }]);
    });
  });
});
