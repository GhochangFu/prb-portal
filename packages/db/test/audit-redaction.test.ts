// R1-06 migration 0006: the audit trigger writes a marker in place of the value of each column of
// the redaction list (TC-R1-06-10). The trigger check reports a changed function body, and the
// migration runner stops on it. R1-12 (TC-R1-12-11): the redaction lists with versions. The
// central database gets the list with 2 pairs (0008_candidate_profile); a drive database keeps
// the list of 0006.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_LOGIN_DRIVE_MIGRATION,
  ADMIN_LOGIN_MIGRATION,
  auditRecordChangeSource,
  auditTriggerProblems,
  CANDIDATE_PROFILE_MIGRATION,
  REDACTION_LISTS,
  STAFF_ACCOUNT_MIGRATION,
} from '../src/audit-triggers.js';
import { MigrationError } from '../src/errors.js';
import { migrateAllDrives, migrateCentral } from '../src/index.js';
import { executeMigrationSql } from '../src/migration-sql.js';
import { inCandidateActor, withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');
const REDACTION_PROBLEM = [
  { table_name: 'audit_record_change', problem: 'redaction_list_changed' },
];

// The function text of the list of a migration file.
function sourceOf(migration: string): string {
  const list = REDACTION_LISTS.find((l) => l.migration === migration);
  return auditRecordChangeSource(list?.columns, list?.logins);
}

// A test migration text: audit_record_change() with the same header as 0006 and the pairs.
// The logins of the text before R1-117.
function recordChange(columns: readonly (readonly [string, string])[]): string {
  return `create or replace function audit_record_change() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
  set extra_float_digits = 1
as $$${auditRecordChangeSource(columns, REDACTION_LISTS[0]?.logins)}$$;`;
}
const DROP_REDACTION = recordChange([]);
const PASSWORD_PAIR = ['candidate_account', 'password_hash'] as const;
const AADHAAR_PAIR = ['candidate_profile', 'aadhaar_ciphertext'] as const;
// The columns of the list of 0006 (the drive databases keep it).
const FIRST_COLUMNS = REDACTION_LISTS[0]?.columns ?? [];

// Each run of white space is 1 space, no space at the ends.
function oneSpace(text: string): string {
  return text.replace(/[ \t\n\r\f\v]+/g, ' ').trim();
}

const TABLES = `create table candidate_account (id int primary key, password_hash text, note text);
grant select, insert, update, delete on candidate_account to prb_app;
create table t_redact (id int primary key, password_hash text, note text);
grant select, insert, update, delete on t_redact to prb_app;`;

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
});

afterAll(async () => {
  await world.stop();
});

function open(url: string): Kysely<unknown> {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  pool.on('error', () => undefined);
  return new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
}

function adminUrl(database: string): string {
  const url = new URL(world.adminUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

interface Problem {
  table_name: string;
  problem: string;
}

// Both checks as the owner role, after the text `prepare`, in 1 transaction that rolls back.
async function bothChecks(
  database: string,
  prepare: string,
): Promise<{ runner: Problem[]; fn: Problem[] }> {
  const db = open(adminUrl(database));
  try {
    const trx = await db.startTransaction().execute();
    try {
      await sql`set local role prb_owner`.execute(trx);
      if (prepare !== '') {
        await executeMigrationSql(trx, { name: '9300_test_prepare', checksum: '', sql: prepare });
      }
      const runner = await auditTriggerProblems(trx);
      const fn =
        await sql<Problem>`select table_name, problem from audit_trigger_problems()`.execute(trx);
      return { runner, fn: fn.rows };
    } finally {
      await trx.rollback().execute();
    }
  } finally {
    await db.destroy();
  }
}

async function functionSource(database: string): Promise<string> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<{ prosrc: string }>(
      "select prosrc from pg_proc where oid = 'public.audit_record_change()'::regprocedure",
    );
    return r.rows[0]?.prosrc ?? '';
  });
}

interface ChangeRow {
  table_name: string;
  operation: string;
  row_key: unknown;
  old_row: unknown;
  new_row: unknown;
}

async function changesOf(database: string, tables: string[]): Promise<ChangeRow[]> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<ChangeRow>(
      'select table_name, operation, row_key, old_row, new_row from audit_change where table_name = any($1::text[]) order by id',
      [tables],
    );
    return r.rows;
  });
}

describe('R1-06 the redaction of the audit trigger', () => {
  it('TC-R1-06-10 (a) the check gives 0 problems on the central and on the drive database', async () => {
    for (const database of [CENTRAL, DRIVE_A]) {
      expect(await bothChecks(database, ''), database).toEqual({ runner: [], fn: [] });
    }
    // R1-12: the central body has the 2 pairs of the newest list; the drive body is the body of
    // the list of 0006 (1 pair).
    const central = await functionSource(CENTRAL);
    expect(oneSpace(central)).toBe(oneSpace(sourceOf(ADMIN_LOGIN_MIGRATION)));
    // R1-07: the newest list is the staff list, with the 2 pairs of R1-12 first.
    expect(oneSpace(central)).toContain(
      "(values ('candidate_account', 'password_hash'), ('candidate_profile', 'aadhaar_ciphertext'), ",
    );
    const drive = await functionSource(DRIVE_A);
    expect(oneSpace(drive)).toBe(oneSpace(sourceOf(ADMIN_LOGIN_DRIVE_MIGRATION)));
    expect(drive).toContain("(values ('candidate_account', 'password_hash'))");
  });

  it('TC-R1-06-10 (b) a function without the pair gives the problem redaction_list_changed', async () => {
    for (const database of [CENTRAL, DRIVE_A]) {
      expect(await bothChecks(database, DROP_REDACTION), database).toEqual({
        runner: REDACTION_PROBLEM,
        fn: REDACTION_PROBLEM,
      });
    }
    // R1-12: on the central database, a body without 1 of the 2 pairs is a problem too; on a
    // drive database, the body with the 2 pairs is a problem (the drive keeps the list of 0006).
    for (const columns of [[PASSWORD_PAIR], [AADHAAR_PAIR]]) {
      expect(await bothChecks(CENTRAL, recordChange(columns)), columns[0]?.[1]).toEqual({
        runner: REDACTION_PROBLEM,
        fn: REDACTION_PROBLEM,
      });
    }
    expect(await bothChecks(DRIVE_A, recordChange([PASSWORD_PAIR, AADHAAR_PAIR]))).toEqual({
      runner: REDACTION_PROBLEM,
      fn: REDACTION_PROBLEM,
    });
  });

  it('TC-R1-06-10 (c) the runner stops with audit_trigger_disabled', async () => {
    const dir = await testFolder('central', { '9301_test_drop_redaction': DROP_REDACTION });
    const error = await rejection(migrateCentral({ url: world.migratorUrl, migrationsDir: dir }));
    expect(error).toBeInstanceOf(MigrationError);
    expect(error).toMatchObject({
      code: 'audit_trigger_disabled',
      migration: '9301_test_drop_redaction',
    });
    expect((error as MigrationError).detail).toContain(
      'audit_record_change: redaction_list_changed',
    );
    const names = await withAdmin(world, CENTRAL, async (c) =>
      (await historyOf(c)).map((row) => row.name),
    );
    expect(names).not.toContain('9301_test_drop_redaction');
    expect(names).toContain('0006_audit_redaction');
  });

  it('TC-R1-06-10 (marker) the trigger writes the marker for the pair and the value for each other column', async () => {
    const dir = await testFolder('drive', { '9302_test_redact_tables': TABLES });
    expect(await migrateAllDrives({ url: world.migratorUrl, migrationsDir: dir })).toMatchObject({
      status: 'ok',
    });

    const app = open(world.urlFor('prb_app', APP_PASSWORD, DRIVE_A));
    try {
      await inCandidateActor(app, async (trx) => {
        await sql`insert into candidate_account values (1, 'x', 'y')`.execute(trx);
        await sql`insert into t_redact values (1, 'x', 'y')`.execute(trx);
      });
      await inCandidateActor(app, (trx) =>
        sql`update candidate_account set note = 'y2' where id = 1`.execute(trx),
      );
      await inCandidateActor(app, (trx) =>
        sql`update candidate_account set password_hash = 'z' where id = 1`.execute(trx),
      );
      await inCandidateActor(app, (trx) =>
        sql`update candidate_account set password_hash = null where id = 1`.execute(trx),
      );
      await inCandidateActor(app, (trx) =>
        sql`insert into candidate_account values (2, 'w', 'v')`.execute(trx),
      );
    } finally {
      await app.destroy();
    }
    // A DELETE (the audit context of withTestActor, as the delete guard requires).
    await withLogin(world, { user: 'prb_app', password: APP_PASSWORD }, DRIVE_A, (client) =>
      withTestActor(client, () => client.query('delete from candidate_account where id = 2')),
    );

    const changed = { redacted: true, changed: true };
    const same = { redacted: true, changed: false };
    const account = await changesOf(DRIVE_A, ['candidate_account']);
    expect(account).toEqual([
      {
        table_name: 'candidate_account',
        operation: 'INSERT',
        row_key: { id: 1 },
        old_row: null,
        new_row: { id: 1, password_hash: changed, note: 'y' },
      },
      {
        table_name: 'candidate_account',
        operation: 'UPDATE',
        row_key: { id: 1 },
        old_row: { id: 1, password_hash: same, note: 'y' },
        new_row: { id: 1, password_hash: same, note: 'y2' },
      },
      {
        table_name: 'candidate_account',
        operation: 'UPDATE',
        row_key: { id: 1 },
        old_row: { id: 1, password_hash: changed, note: 'y2' },
        new_row: { id: 1, password_hash: changed, note: 'y2' },
      },
      {
        table_name: 'candidate_account',
        operation: 'UPDATE',
        row_key: { id: 1 },
        old_row: { id: 1, password_hash: changed, note: 'y2' },
        new_row: { id: 1, password_hash: null, note: 'y2' },
      },
      {
        table_name: 'candidate_account',
        operation: 'INSERT',
        row_key: { id: 2 },
        old_row: null,
        new_row: { id: 2, password_hash: changed, note: 'v' },
      },
      {
        table_name: 'candidate_account',
        operation: 'DELETE',
        row_key: { id: 2 },
        old_row: { id: 2, password_hash: changed, note: 'v' },
        new_row: null,
      },
    ]);
    // The JSON text of each value of the rows (row_key, old_row, new_row) has no hash value.
    for (const row of account) {
      for (const value of ['"x"', '"z"', '"w"']) expect(JSON.stringify(row)).not.toContain(value);
    }

    const other = await changesOf(DRIVE_A, ['t_redact']);
    expect(other).toEqual([
      {
        table_name: 't_redact',
        operation: 'INSERT',
        row_key: { id: 1 },
        old_row: null,
        new_row: { id: 1, password_hash: 'x', note: 'y' },
      },
    ]);
  });
});

describe('R1-12 the redaction lists with versions', () => {
  it('TC-R1-12-11 (a) the digest of 0006 is valid until the new file is applied', async () => {
    await world.stateR();
    const upTo0007 = await testFolder('central', {}, undefined, {
      only: [
        '0001_platform',
        '0002_audit_log',
        '0003_outbox_summary',
        '0004_notification_log',
        '0005_audit_delete_guard',
        '0006_audit_anchor',
        '0006_audit_redaction',
        '0007_candidate_account',
      ],
    });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: upTo0007 });
    const db = open(adminUrl(CENTRAL));
    try {
      expect(await auditTriggerProblems(db)).toEqual([]);
    } finally {
      await db.destroy();
    }
    expect(oneSpace(await functionSource(CENTRAL))).toBe(
      oneSpace(auditRecordChangeSource(FIRST_COLUMNS, REDACTION_LISTS[0]?.logins)),
    );
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({
      applied: [
        CANDIDATE_PROFILE_MIGRATION,
        '0008_drive_config_version',
        STAFF_ACCOUNT_MIGRATION,
        '0010_duplicate_check',
        '0011_candidate_unlink',
        '0012_drive_config_publish',
        '0013_audit_read_index',
        '0017_summary_draft',
        '0019_candidate_link_reason',
        '0023_drive_config_withdraw',
        '0024_profile_legacy_fields',
        '0025_hold_check_work',
        '0026_summary_application_no_index',
        '0029_audit_anchor_run',
        '0030_profile_residence_state',
        '0031_contact_request',
        '0032_admin_login',
        '0033_notification_text',
        '0034_master_manage',
        '0035_staff_disabled_requests',
        '0036_candidate_staff_lock',
        '0037_drive_config_draft',
        '0038_drive_config_record',
        '0039_summary_edit_count',
        '0040_drive_official_pdf',
        '0041_profile_obc_community',
        '0042_account_identity_change',
        '0044_recheck_run',
        '0045_read_role_summary',
      ],
    });
  });

  it('TC-R1-12-11 (b) a new central database has the 2 pairs', async () => {
    await world.drives('drive_a');
    expect(await bothChecks(CENTRAL, '')).toEqual({ runner: [], fn: [] });
    const definition = await withAdmin(world, CENTRAL, async (c) => {
      const r = await c.query<{ def: string }>(
        "select pg_get_functiondef('public.audit_record_change()'::regprocedure) as def",
      );
      return r.rows[0]?.def ?? '';
    });
    for (const name of [
      "'candidate_account'",
      "'password_hash'",
      "'candidate_profile'",
      "'aadhaar_ciphertext'",
    ]) {
      expect(definition).toContain(name);
    }
    // R1-07: the staff list comes after the list of this file.
    expect(
      REDACTION_LISTS.find((list) => list.migration === CANDIDATE_PROFILE_MIGRATION)?.columns,
    ).toEqual([PASSWORD_PAIR, AADHAAR_PAIR]);
  });

  it('TC-R1-12-11 (c) the body of 0006 on a migrated central database is a problem', async () => {
    const db = open(adminUrl(CENTRAL));
    try {
      // As the owner role, in a transaction that commits.
      await db.transaction().execute(async (trx) => {
        await sql`set local role prb_owner`.execute(trx);
        await executeMigrationSql(trx, {
          name: '9300_test_body_0006',
          checksum: '',
          sql: recordChange(FIRST_COLUMNS),
        });
      });
      expect(await auditTriggerProblems(db)).toEqual(REDACTION_PROBLEM);
    } finally {
      await db.destroy();
    }
    const dir = await testFolder('central', { '9001_r112_probe': 'select 1' });
    const error = await rejection(migrateCentral({ url: world.migratorUrl, migrationsDir: dir }));
    expect(error).toBeInstanceOf(MigrationError);
    expect(error).toMatchObject({ code: 'audit_trigger_disabled', migration: '9001_r112_probe' });
    expect((error as MigrationError).detail).toContain(
      'audit_record_change: redaction_list_changed',
    );
  });

  it('TC-R1-12-11 (d) a new drive database has no problem', async () => {
    expect(await bothChecks(DRIVE_A, '')).toEqual({ runner: [], fn: [] });
    expect(oneSpace(await functionSource(DRIVE_A))).toBe(
      oneSpace(sourceOf(ADMIN_LOGIN_DRIVE_MIGRATION)),
    );
  });
});
