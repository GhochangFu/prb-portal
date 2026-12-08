// R1-06 migration 0006: the audit trigger writes a marker in place of the value of each column of
// the redaction list (TC-R1-06-10). The trigger check reports a changed function body, and the
// migration runner stops on it.
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditRecordChangeSource,
  auditTriggerProblems,
  REDACTION_STEPS,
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

// A test migration text: audit_record_change() with the same header as 0006 and no pair.
const DROP_REDACTION = `create or replace function audit_record_change() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
  set extra_float_digits = 1
as $$${auditRecordChangeSource([])}$$;`;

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

// Each run of ASCII white space made 1 space, no space at the ends (the rule of the check).
function oneSpace(text: string): string {
  return text.replace(/[ \t\n\r\f\v]+/g, ' ').trim();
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
    // R1-07: the central database has the longer list of the staff file; the drive keeps 0006.
    const central = await functionSource(CENTRAL);
    expect(central).toContain("(values ('candidate_account', 'password_hash'), ");
    const drive = await functionSource(DRIVE_A);
    expect(drive).toContain("(values ('candidate_account', 'password_hash'))");
    expect(oneSpace(drive)).toBe(oneSpace(auditRecordChangeSource(REDACTION_STEPS[0]?.columns)));
  });

  it('TC-R1-06-10 (b) a function without the pair gives the problem redaction_list_changed', async () => {
    for (const database of [CENTRAL, DRIVE_A]) {
      expect(await bothChecks(database, DROP_REDACTION), database).toEqual({
        runner: REDACTION_PROBLEM,
        fn: REDACTION_PROBLEM,
      });
    }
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
