// R1-117: the login prb_admin of the admin group of the API. It has the rights of prb_app and the
// same audit protection, in prb_central and in each drive database.
import { readdirSync } from 'node:fs';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_LOGIN_DRIVE_MIGRATION,
  ADMIN_LOGIN_MIGRATION,
  auditTriggerProblems,
} from '../src/audit-triggers.js';
import { openDatabase, parseConnectionUrl } from '../src/connection.js';
import {
  bootstrapRoles,
  createDriveConnections,
  createDriveDatabase,
  DriveNotReadyError,
  loadDriveConnectionsConfig,
  migrateAllDrives,
  migrateCentral,
  runCli,
  type DriveConnections,
} from '../src/index.js';
import { a1, a2, insertWith } from './support/accounts.js';
import { withTestActor } from './support/actor.js';
import { recordIo } from './support/cli-io.js';
import { driveDb, driveSessions, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import {
  ADMIN_PASSWORD,
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  startWorld,
  type World,
} from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');
const NEW = { user: 'prb_admin', password: ADMIN_PASSWORD };
const APP = { user: 'prb_app', password: APP_PASSWORD };
const PASSWORDS = {
  PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
  PRB_APP_PASSWORD: APP_PASSWORD,
  PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
  PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
  PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
};

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

interface Failure {
  code?: string;
  message: string;
}
async function failureOf(promise: Promise<unknown>): Promise<Failure> {
  const { code, message } = (await rejection(promise)) as pg.DatabaseError;
  return { ...(code === undefined ? {} : { code }), message };
}
const NO_CONTEXT = { code: '42501', message: 'audit_context_missing' };
const NO_DELETE_CONTEXT = { code: '42501', message: 'audit_delete_context_missing' };

interface Member {
  member: string;
  role: string;
  inherit_option: boolean;
  set_option: boolean;
  admin_option: boolean;
}
async function memberships(): Promise<Member[]> {
  return withAdmin(world, 'postgres', async (c) => {
    const r = await c.query<Member>(
      "select m.rolname as member, r.rolname as role, a.inherit_option, a.set_option, a.admin_option from pg_auth_members a join pg_roles m on m.oid = a.member join pg_roles r on r.oid = a.roleid where m.rolname like 'prb\\_%' or r.rolname like 'prb\\_%' order by 1, 2",
    );
    return r.rows;
  });
}
const ADMIN_IN_APP: Member = {
  member: 'prb_admin',
  role: 'prb_app',
  inherit_option: true,
  set_option: false,
  admin_option: false,
};

// The migration folders as they were before this item.
async function oldFolders(): Promise<{ central: string; drive: string }> {
  const only = (kind: 'central' | 'drive', last: string): string[] =>
    readdirSync(new URL(`../migrations/${kind}/`, import.meta.url))
      .map((file) => file.replace(/\.sql$/, ''))
      .filter((name) => name < last);
  return {
    central: await testFolder('central', {}, undefined, {
      only: only('central', ADMIN_LOGIN_MIGRATION),
    }),
    drive: await testFolder('drive', {}, undefined, {
      only: only('drive', ADMIN_LOGIN_DRIVE_MIGRATION),
    }),
  };
}

function insertApplication(c: pg.Client, no: string): Promise<unknown> {
  return c.query('insert into application (application_no, name) values ($1, $2)', [no, 'Rahim']);
}

// R1-107 (0034_master_manage): each right on the 5 master tables that only prb_admin has.
const columnRights = (table: string, right: string, columns: string[]) =>
  columns.map((column) => `column ${table}.${column} ${right}`);
// R1-116 (0036_candidate_staff_lock): only prb_admin writes the staff lock of a candidate account.
const STAFF_LOCK_RIGHTS = columnRights('candidate_account', 'UPDATE', [
  'staff_locked_at',
  'staff_locked_by',
  'staff_lock_reason',
  'staff_access_ended_at',
]);
const MASTER_RIGHTS = [
  'table commissionerate SELECT',
  ...columnRights('commissionerate', 'SELECT', [
    'code',
    'name_en',
    'name_bn',
    'active',
    'created_at',
    'updated_at',
  ]),
  ...['state', 'commissionerate', 'district'].flatMap((table) =>
    columnRights(table, 'INSERT', ['code', 'name_en', 'name_bn', 'active']),
  ),
  ...columnRights('subdivision', 'INSERT', [
    'code',
    'district_code',
    'name_en',
    'name_bn',
    'active',
  ]),
  ...columnRights('police_station', 'INSERT', [
    'code',
    'subdivision_code',
    'commissionerate_code',
    'name_en',
    'name_bn',
    'active',
  ]),
  ...['state', 'commissionerate', 'district', 'subdivision', 'police_station'].flatMap((table) =>
    columnRights(table, 'UPDATE', ['name_en', 'name_bn', 'active', 'updated_at']),
  ),
  'column police_station.commissionerate_code UPDATE',
];

// R1-108 (0037_drive_config_draft, 0038_drive_config_record): each right on the 3 draft tables and on
// the request table that only prb_admin has. It only reads the writer table. The 2 logins have the
// same rights on drive_config_alert.
const DRAFT_COLUMNS = {
  drive_config_draft: [
    'id',
    'drive_code',
    'version',
    'state',
    'revision',
    'config',
    'source_drive_code',
    'source_version',
    'source_content_hash',
    'created_by',
    'created_at',
    'updated_by',
    'updated_at',
  ],
  drive_config_draft_test_set: ['draft_id', 'candidates', 'open_points'],
  drive_config_draft_writer: ['draft_id', 'staff_id', 'added_at'],
  drive_config_record_request: [
    'id',
    'draft_id',
    'drive_code',
    'version',
    'draft_revision',
    'content_hash',
    'candidates_hash',
    'open_points_hash',
    'requested_by',
    'requested_at',
    'reason',
    'state',
    'attempts',
    'next_attempt_at',
    'claimed_at',
    'finished_at',
    'result_code',
    'expected_version',
  ],
};
const DRAFT_RIGHTS = [
  ...Object.entries(DRAFT_COLUMNS).flatMap(([table, columns]) => [
    `table ${table} SELECT`,
    ...columnRights(table, 'SELECT', columns),
  ]),
  ...columnRights('drive_config_draft', 'INSERT', [
    'drive_code',
    'version',
    'config',
    'source_drive_code',
    'source_version',
    'source_content_hash',
    'created_by',
    'updated_by',
  ]),
  ...columnRights('drive_config_draft', 'UPDATE', [
    'config',
    'revision',
    'state',
    'updated_by',
    'updated_at',
    'version',
  ]),
  ...columnRights('drive_config_draft_test_set', 'INSERT', [
    'draft_id',
    'candidates',
    'open_points',
  ]),
  'column drive_config_draft_test_set.candidates UPDATE',
  ...columnRights('drive_config_record_request', 'INSERT', [
    'draft_id',
    'drive_code',
    'version',
    'draft_revision',
    'content_hash',
    'candidates_hash',
    'open_points_hash',
    'requested_by',
    'reason',
  ]),
  'column drive_config_record_request.state UPDATE',
];

// R1-131 (0040_drive_official_pdf). prb_app also reads the 5 columns of the public PDF.
const PDF_RIGHTS = [
  'table drive_official_pdf SELECT',
  ...columnRights('drive_official_pdf', 'SELECT', [
    'id',
    'upload_id',
    'sha256',
    'refusal_code',
    'uploaded_by',
    'issued_at',
    'checked_at',
    'approved_by',
    'ended_by',
    'ended_at',
    'end_reason',
  ]),
  ...columnRights('drive_official_pdf', 'INSERT', [
    'drive_code',
    'upload_id',
    'object_key',
    'size_bytes',
    'sha256',
    'uploaded_by',
    'issued_at',
  ]),
  ...columnRights('drive_official_pdf', 'UPDATE', [
    'state',
    'refusal_code',
    'checked_at',
    'approved_by',
    'approved_at',
    'ended_by',
    'ended_at',
    'end_reason',
  ]),
];

// R1-92 (0044_recheck_run): the background run of a re-check and the marks of its applications.
const MARK_COLUMNS = ['recheck_id', 'chunk', 'marks'];
const RECHECK_RIGHTS = [
  'table drive_config_recheck_mark SELECT',
  'table drive_config_recheck_mark INSERT',
  ...columnRights('drive_config_recheck_mark', 'SELECT', MARK_COLUMNS),
  ...columnRights('drive_config_recheck_mark', 'INSERT', MARK_COLUMNS),
  ...columnRights('drive_config_recheck_mark', 'UPDATE', ['marks']),
  ...columnRights('drive_config_recheck', 'UPDATE', [
    'total',
    'checked',
    'not_eligible',
    'fee_changed',
    'cancelled',
    'undecided',
    'late',
    'marker_count',
    'marker_sum',
    'heartbeat_at',
    'failure',
  ]),
  ...columnRights('drive_config_recheck_item', 'UPDATE', [
    'status',
    'channel',
    'age_result',
    'failed_rules',
    'old_fee_paise',
    'old_fee_code',
    'new_fee_paise',
    'new_fee_code',
    'difference_paise',
    'dropped',
  ]),
];

describe('R1-117 the role prb_admin', () => {
  it('TC-R1-117-01 bootstrap makes a login that is only a member of prb_app, also at a second run', async () => {
    await world.stateR();
    await bootstrapRoles(world.adminUrl, PASSWORDS);
    const members = await memberships();
    expect(members.filter((m) => m.member !== 'prb_migrator')).toEqual([ADMIN_IN_APP]);
    await withAdmin(world, 'postgres', async (c) => {
      const role = await c.query(
        "select rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, pg_has_role('prb_admin', 'prb_owner', 'MEMBER') as owner, pg_has_role('prb_admin', 'prb_migrator', 'MEMBER') as migrator, pg_has_role('prb_admin', 'prb_read', 'MEMBER') as read from pg_roles where rolname = 'prb_admin'",
      );
      expect(role.rows).toEqual([
        {
          rolcanlogin: true,
          rolsuper: false,
          rolcreatedb: false,
          rolcreaterole: false,
          rolreplication: false,
          rolbypassrls: false,
          owner: false,
          migrator: false,
          read: false,
        },
      ]);
    });
  });

  it('TC-R1-117-02 bootstrap removes each other membership of the 2 logins', async () => {
    await world.stateR();
    await withAdmin(world, 'postgres', async (c) => {
      await c.query('revoke prb_app from prb_admin');
      await c.query('grant prb_owner, pg_read_all_data to prb_admin');
      await c.query('grant prb_admin to prb_app');
    });
    await bootstrapRoles(world.adminUrl, PASSWORDS);
    const members = await memberships();
    expect(members.filter((m) => m.member !== 'prb_migrator')).toEqual([ADMIN_IN_APP]);
  });

  it('TC-R1-117-02 (options) bootstrap repairs a membership that permits SET ROLE', async () => {
    await world.stateR();
    await withAdmin(world, 'postgres', async (c) => {
      await c.query('grant prb_app to prb_admin with admin true, inherit false, set true');
      // The same membership from a second grantor.
      await c.query('grant prb_app to prb_migrator with admin true');
      await c.query('set role prb_migrator');
      await c.query('grant prb_app to prb_admin with set true');
      await c.query('reset role');
    });
    expect((await memberships()).filter((m) => m.member === 'prb_admin')).toHaveLength(2);
    await bootstrapRoles(world.adminUrl, PASSWORDS);
    const members = await memberships();
    expect(members.filter((m) => m.member === 'prb_admin')).toEqual([ADMIN_IN_APP]);
  });

  it('TC-R1-117-03 a server that is there now gets the login for prb_central and its drives', async () => {
    const old = await oldFolders();
    await world.stateR();
    await migrateCentral({ url: world.migratorUrl, migrationsDir: old.central });
    await createDriveDatabase(
      { code: 'drive_a' },
      { url: world.migratorUrl, migrationsDir: old.drive },
    );
    await withAdmin(world, 'postgres', (c) => c.query('drop role prb_admin'));
    await bootstrapRoles(world.adminUrl, PASSWORDS);
    // 0033 gives a right to the login (R1-113), so bootstrap comes first.
    const { applied } = await migrateCentral({ url: world.migratorUrl });
    expect(applied).toContain('0033_notification_text');
    // 0034 too (R1-107).
    expect(applied).toContain('0034_master_manage');
    // 0036 too (R1-116).
    expect(applied).toContain('0036_candidate_staff_lock');
    // 0038 too (R1-108), and it needs the login prb_recorder.
    expect(applied).toContain('0038_drive_config_record');
    // 0040 too (R1-131).
    expect(applied).toContain('0040_drive_official_pdf');
    for (const database of [CENTRAL, DRIVE]) {
      const who = await withLogin(world, NEW, database, (c) =>
        c.query('select session_user::text as u'),
      );
      expect(who.rows, database).toEqual([{ u: 'prb_admin' }]);
    }
  });

  it('TC-R1-117-04 bootstrap needs the password and does not show it', async () => {
    await world.stateR();
    const io = recordIo();
    const env = { BOOTSTRAP_DATABASE_URL: world.adminUrl, ...PASSWORDS };
    expect(await runCli(['bootstrap'], { ...env, PRB_ADMIN_PASSWORD: '' }, io)).toBe(1);
    expect(io.lines.join('\n')).toContain('PRB_ADMIN_PASSWORD');
    expect(await runCli(['bootstrap'], env, io)).toBe(0);
    // An error text that holds the password (here in the wrong setting) shows no password.
    const wrong = { ...env, BOOTSTRAP_DATABASE_URL: `no url ${ADMIN_PASSWORD}` };
    expect(await runCli(['bootstrap'], wrong, io)).toBe(1);
    for (const secret of Object.values(PASSWORDS))
      expect(io.lines.join('\n')).not.toContain(secret);
  });

  it('TC-R1-117-05 the 2 logins have the same rights on each object, but only prb_admin reads the messages and writes the master data, the staff lock, the configuration drafts and the record requests', async () => {
    await world.drives('drive_a');
    for (const database of [CENTRAL, DRIVE]) {
      await withAdmin(world, database, async (c) => {
        const differences = await c.query<{ kind: string; name: string; right: string }>(
          // The rows are the objects and rights where the 2 logins differ.
          "with login(l) as (values ('prb_app'), ('prb_admin')), r as ( select 'table' as kind, c.oid::regclass::text as name, p.p as right, l, has_table_privilege(l, c.oid, p.p) as ok from pg_class c cross join login cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(p) where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') union all select 'column', c.oid::regclass::text || '.' || a.attname, p.p, l, has_column_privilege(l, c.oid, a.attnum, p.p) from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped cross join login cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) p(p) where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') union all select 'sequence', c.oid::regclass::text, p.p, l, has_sequence_privilege(l, c.oid, p.p) from pg_class c cross join login cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) p(p) where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' union all select 'function', f.oid::regprocedure::text, 'EXECUTE', l, has_function_privilege(l, f.oid, 'EXECUTE') from pg_proc f cross join login where f.pronamespace = 'public'::regnamespace union all select 'schema', 'public', p.p, l, has_schema_privilege(l, 'public', p.p) from login cross join (values ('USAGE'), ('CREATE')) p(p) union all select 'database', current_database(), p.p, l, has_database_privilege(l, current_database(), p.p) from login cross join (values ('CONNECT'), ('CREATE'), ('TEMPORARY')) p(p) ) select kind, name, r.right from r group by 1, 2, 3 having count(distinct ok) > 1 order by 1, 2, 3",
        );
        // R1-113: prb_app can select only the column job_id of notification_log.
        const columns = await c.query<{ name: string }>(
          "select a.attname as name from pg_attribute a where a.attrelid = to_regclass('public.notification_log') and a.attnum > 0 and not a.attisdropped and a.attname <> 'job_id'",
        );
        const expected =
          database === CENTRAL
            ? [
                ...columns.rows.map((r) => `column notification_log.${r.name} SELECT`),
                'table notification_log SELECT',
                ...MASTER_RIGHTS,
                ...STAFF_LOCK_RIGHTS,
                ...DRAFT_RIGHTS,
                ...PDF_RIGHTS,
                ...RECHECK_RIGHTS,
              ]
            : [];
        expect(
          differences.rows.map((r) => `${r.kind} ${r.name} ${r.right}`).sort(),
          database,
        ).toEqual(expected.sort());
        // The comparison is not empty: prb_admin can read and add rows here.
        const some = await c.query<{ n: number }>(
          "select count(*)::int as n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege('prb_admin', c.oid, 'SELECT')",
        );
        expect(some.rows[0]?.n, database).toBeGreaterThan(2);
      });
    }
  });

  it('TC-R1-117-06 the login cannot migrate, change its role, make a table or change the audit log', async () => {
    await world.drives('drive_a');
    const url = world.urlFor(NEW.user, NEW.password, CENTRAL);
    expect(await rejection(migrateCentral({ url }))).toMatchObject({ code: 'not_migration_login' });
    expect(await rejection(migrateAllDrives({ url }))).toMatchObject({
      code: 'not_migration_login',
    });
    expect(await rejection(createDriveDatabase({ code: 'drive_c' }, { url }))).toMatchObject({
      code: 'not_migration_login',
    });
    for (const database of [CENTRAL, DRIVE]) {
      await withLogin(world, NEW, database, async (c) => {
        const attempts: [string, () => Promise<unknown>][] = [
          ['set role prb_owner', () => c.query('set role prb_owner')],
          ['set role prb_app', () => c.query('set role prb_app')],
          ['session authorization', () => c.query('set session authorization prb_app')],
          ['replication role', () => c.query('set session_replication_role = replica')],
          ['create table', () => c.query('create table t_new (x int)')],
          ['history', () => c.query('delete from schema_migration')],
          ['update event', () => c.query("update audit_event set actor_id = 'x'")],
          ['delete event', () => c.query('delete from audit_event')],
          ['truncate event', () => c.query('truncate audit_event')],
          ['update change', () => c.query("update audit_change set actor_id = 'x'")],
          ['delete change', () => c.query('delete from audit_change')],
          ['truncate change', () => c.query('truncate audit_change')],
        ];
        for (const [label, run] of attempts) {
          expect(await failureOf(run()), `${database}: ${label}`).toMatchObject({ code: '42501' });
        }
      });
    }
  });
});

interface Change {
  db_user: string;
  actor_id: string | null;
  actor_role: string | null;
  table_name: string;
  operation: string;
}
async function changes(database: string): Promise<Change[]> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<Change>(
      "select db_user, actor_id, actor_role, table_name, operation from audit_change where table_name not in ('drive_database', 'schema_migration') order by id",
    );
    return r.rows;
  });
}

// TC-10: the writes of prb_admin with no context are refused, and nothing changes.
async function expectNoWriteWithoutContext(): Promise<void> {
  const before = [await changes(CENTRAL), await changes(DRIVE)];
  await withLogin(world, NEW, CENTRAL, async (c) => {
    expect(await failureOf(insertWith(c, a2()))).toEqual(NO_CONTEXT);
    expect(
      await failureOf(c.query("update candidate_account set email = 'new@example.test'")),
    ).toEqual(NO_CONTEXT);
  });
  await withLogin(world, NEW, DRIVE, async (c) => {
    expect(await failureOf(insertApplication(c, 'A-0009'))).toEqual(NO_CONTEXT);
    expect(await failureOf(c.query("update application set payment_state = 'paid'"))).toEqual(
      NO_CONTEXT,
    );
  });
  expect([await changes(CENTRAL), await changes(DRIVE)]).toEqual(before);
}

describe('R1-117 the audit protection for prb_admin', () => {
  beforeAll(async () => {
    await world.drives('drive_a');
    // 1 row in each database, written by prb_app.
    await withLogin(world, APP, CENTRAL, (c) => withTestActor(c, () => insertWith(c, a1())));
    await withLogin(world, APP, DRIVE, (c) => withTestActor(c, () => insertApplication(c, 'A-1')));
  });

  it('TC-R1-117-10 a write with no context is refused', async () => {
    await expectNoWriteWithoutContext();
  });

  it('TC-R1-117-11 a write with the context has the actor and the login prb_admin', async () => {
    const start = [(await changes(CENTRAL)).length, (await changes(DRIVE)).length];
    await withLogin(world, NEW, CENTRAL, (c) =>
      withTestActor(c, () => c.query("update candidate_account set email = 'b@example.test'")),
    );
    await withLogin(world, NEW, DRIVE, (c) => withTestActor(c, () => insertApplication(c, 'A-2')));
    const by = { db_user: 'prb_admin', actor_id: 'test-actor', actor_role: 'system' };
    expect((await changes(CENTRAL)).slice(start[0])).toEqual([
      { ...by, table_name: 'candidate_account', operation: 'UPDATE' },
    ]);
    expect((await changes(DRIVE)).slice(start[1])).toContainEqual({
      ...by,
      table_name: 'application',
      operation: 'INSERT',
    });
  });

  it('TC-R1-117-12 a delete and a truncate have the same rule for the 2 logins', async () => {
    // Test rights only: no login of the portal has TRUNCATE, or DELETE in a drive.
    await withAdmin(world, CENTRAL, (c) =>
      c.query('grant truncate, delete on drive_statistic to prb_app'),
    );
    await withAdmin(world, DRIVE, (c) =>
      c.query('grant truncate, delete on summary_outbox to prb_app'),
    );
    for (const login of [APP, NEW]) {
      const cases = [
        {
          database: CENTRAL,
          remove: (c: pg.Client) => c.query('delete from drive_statistic'),
          empty: (c: pg.Client) => c.query('truncate drive_statistic'),
        },
        {
          database: DRIVE,
          remove: (c: pg.Client) => c.query('delete from summary_outbox'),
          empty: (c: pg.Client) => c.query('truncate summary_outbox'),
        },
      ];
      for (const { database, remove, empty } of cases) {
        await withLogin(world, login, database, async (c) => {
          const label = `${login.user} ${database}`;
          expect(await failureOf(remove(c)), label).toEqual(NO_DELETE_CONTEXT);
          expect(await failureOf(empty(c)), label).toEqual(NO_DELETE_CONTEXT);
          // The application logins need the role only: withAudit always sets the actor.
          await c.query('begin');
          await c.query("select set_config('prb.actor_role', 'system', true)");
          await remove(c);
          await empty(c);
          await c.query('rollback');
        });
      }
    }
  });

  it('TC-R1-117-13 the audit log does not hold a password hash that prb_admin writes', async () => {
    const account = a2();
    await withLogin(world, NEW, CENTRAL, (c) => withTestActor(c, () => insertWith(c, account)));
    const rows = await withAdmin(world, CENTRAL, (c) =>
      c.query<{ marker: unknown; text: string }>(
        "select new_row -> 'password_hash' as marker, new_row::text as text from audit_change where db_user = 'prb_admin' and operation = 'INSERT'",
      ),
    );
    expect(rows.rows.map((r) => r.marker)).toEqual([{ redacted: true, changed: true }]);
    expect(rows.rows[0]?.text).not.toContain(account.password_hash);
  });

  it('TC-R1-117-14 each database function that names prb_app for a login test names prb_admin too', async () => {
    for (const database of [CENTRAL, DRIVE]) {
      const functions = await withAdmin(world, database, async (c) => {
        const r = await c.query<{ name: string; admin: boolean }>(
          "select proname as name, prosrc like '%''prb_admin''%' as admin from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'session_user|current_user' and prosrc like '%prb_app%' order by 1",
        );
        return r.rows;
      });
      expect(functions, database).toEqual([
        { name: 'audit_record_change', admin: true },
        { name: 'audit_require_context', admin: true },
        // R1-92 (0044): a re-check list with a decision does not change.
        ...(database === CENTRAL ? [{ name: 'drive_config_recheck_guard', admin: true }] : []),
      ]);
    }
  });
});

describe('R1-117 databases that are there now', () => {
  function connections(user: string, password: string): DriveConnections {
    return createDriveConnections(
      loadDriveConnectionsConfig({ CENTRAL_DATABASE_URL: world.urlFor(user, password, CENTRAL) }),
    );
  }

  beforeAll(async () => {
    const old = await oldFolders();
    await world.stateR();
    await migrateCentral({ url: world.migratorUrl, migrationsDir: old.central });
    await createDriveDatabase(
      { code: 'drive_a' },
      { url: world.migratorUrl, migrationsDir: old.drive },
    );
    await withLogin(world, APP, CENTRAL, (c) => withTestActor(c, () => insertWith(c, a1())));
    await withLogin(world, APP, DRIVE, (c) => withTestActor(c, () => insertApplication(c, 'A-1')));
  });

  it('TC-R1-117-16 TC-R1-117-17 a drive is closed for prb_admin until migrate, then all is protected', async () => {
    const admin = connections(NEW.user, NEW.password);
    const app = connections(APP.user, APP.password);
    try {
      const sessions = await driveSessions(world);
      expect(await rejection(admin.get('drive_a'))).toBeInstanceOf(DriveNotReadyError);
      expect(await driveSessions(world)).toEqual(sessions);
      const names = async (from: DriveConnections): Promise<unknown> =>
        (await from.get('drive_a')).selectFrom('application').select('application_no').execute();
      expect(await names(app)).toEqual([{ application_no: 'A-1' }]);

      const before = [await changes(CENTRAL), await changes(DRIVE)];
      expect((await migrateCentral({ url: world.migratorUrl })).applied).toContain(
        ADMIN_LOGIN_MIGRATION,
      );
      expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({
        drives: [
          {
            applied: [
              ADMIN_LOGIN_DRIVE_MIGRATION,
              '0039_summary_edit_count',
              '0043_application_draft_pdf',
              '0045_read_view_answers',
              '0046_read_file_records',
            ],
          },
        ],
      });

      // R1-84: drive file 0039 adds 1 outbox row for the 1 application of the drive.
      const backfill: Change = {
        db_user: 'prb_migrator',
        actor_id: null,
        actor_role: null,
        table_name: 'summary_outbox',
        operation: 'INSERT',
      };
      expect([await changes(CENTRAL), await changes(DRIVE)]).toEqual([
        before[0],
        [...(before[1] ?? []), backfill],
      ]);
      for (const database of [CENTRAL, DRIVE]) {
        const db = openDatabase<unknown>(
          parseConnectionUrl(world.adminUrl.replace(/\/postgres$/, `/${database}`)),
          1,
        );
        try {
          expect(await auditTriggerProblems(db), database).toEqual([]);
        } finally {
          await db.destroy();
        }
      }
      expect(await names(admin)).toEqual([{ application_no: 'A-1' }]);
      await expectNoWriteWithoutContext();
    } finally {
      await admin.destroyAll();
      await app.destroyAll();
    }
  });

  it('TC-R1-117-17 (no version) a drive with no schema version in the registry is closed for prb_admin', async () => {
    await withAdmin(world, CENTRAL, (c) =>
      withTestActor(c, () => c.query('update drive_database set schema_version = null')),
    );
    const admin = connections(NEW.user, NEW.password);
    try {
      expect(await rejection(admin.get('drive_a'))).toBeInstanceOf(DriveNotReadyError);
    } finally {
      await admin.destroyAll();
    }
  });
});
