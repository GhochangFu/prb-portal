// withAudit (design 14.2): one transaction that sets the actor context, runs fn and writes 1
// audit_event row. The data triggers write the audit_change rows with the same context. Each value
// goes into SQL as a parameter.
import { addDriveColumn, refreshFlatViews } from '@prb/db';
import {
  APP,
  CTX1,
  MIGRATOR,
  driveDb,
  rejection,
  sqlState,
  startAuditWorld,
  withAdmin,
  type AuditWorld,
} from '@prb/test-world';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuditError, checkAuditChain, withAudit, type AuditContext } from '../src/index.js';

const DRIVE = driveDb('drive_a');
const ZERO_HASH = '0'.repeat(64);

type Row = Record<string, unknown>;
type Trx = Transaction<unknown>;

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

// State A, and a Kysely of prb_app on drive_a.
async function fresh(): Promise<Kysely<unknown>> {
  await world.stateA();
  return world.appDb(DRIVE);
}

function insertApp(applicationNo: string, name = 'Rahim Sk') {
  return async (trx: Trx): Promise<void> => {
    await sql`insert into application (application_no, name) values (${applicationNo}, ${name})`.execute(
      trx,
    );
  };
}

interface Mark {
  event: number;
  change: number;
}

// The highest id of each audit table (0 if the table is empty).
async function mark(database = DRIVE): Promise<Mark> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<Mark>(
      'select (select coalesce(max(id), 0) from audit_event)::int as event, (select coalesce(max(id), 0) from audit_change)::int as change',
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no row');
    return row;
  });
}

// The audit_change rows with an id above the mark, in id order. With a table, only the rows of
// that table (R1-04: an insert of an application and an update of a summary column also give a
// row of summary_outbox).
async function changesAfter(from: Mark, database = DRIVE, table?: string): Promise<Row[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<Row>(
      'select id::int as id, seq::int as seq, prev_hash, txid::text as txid, table_name, operation, row_key, old_row, new_row, db_user, actor_id, actor_role, ip, device, request_id, reason, order_no from audit_change where id > $1 and ($2::text is null or table_name = $2) order by id',
      [from.change, table ?? null],
    );
    return result.rows;
  });
}

// The audit_event rows with an id above the mark, in id order.
async function eventsAfter(from: Mark, database = DRIVE): Promise<Row[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<Row>(
      'select id::int as id, seq::int as seq, prev_hash, txid::text as txid, db_user, actor_id, actor_role, action, object_type, object_id, old_value, new_value, ip, device, request_id, reason, order_no from audit_event where id > $1 order by id',
      [from.event],
    );
    return result.rows;
  });
}

interface Counts {
  application: number;
  audit_event: number;
  audit_change: number;
}

async function counts(): Promise<Counts> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<Counts>(
      'select (select count(*) from application)::int as application, (select count(*) from audit_event)::int as audit_event, (select count(*) from audit_change)::int as audit_change',
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no row');
    return row;
  });
}

// The row of application as JSON (to_jsonb), or undefined.
async function application(applicationNo: string): Promise<Row | undefined> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<{ row: Row }>(
      'select pg_catalog.to_jsonb(a) as row from application a where application_no = $1',
      [applicationNo],
    );
    return result.rows[0]?.row;
  });
}

// The table privileges of prb_app and prb_read on each table and view of schema public.
async function rights(database: string): Promise<Record<string, Record<string, string[]>>> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<{ relname: string; app: string[]; read: string[] }>(
      "select c.relname, array(select p from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p where has_table_privilege('prb_app', c.oid, p)) as app, array(select p from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p where has_table_privilege('prb_read', c.oid, p)) as read from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') order by c.relname",
    );
    return {
      prb_app: Object.fromEntries(result.rows.map((r) => [r.relname, r.app])),
      prb_read: Object.fromEntries(result.rows.map((r) => [r.relname, r.read])),
    };
  });
}

// A Kysely of prb_migrator (member of prb_owner) on the database, for the time of fn. prb_app has no
// DELETE on application (R1-04 Q6 answer (2026-12-07), drive migration 0004): a privileged login
// deletes.
async function asMigrator<T>(
  database: string,
  fn: (db: Kysely<unknown>) => Promise<T>,
): Promise<T> {
  const pool = new pg.Pool({
    connectionString: world.urlFor(MIGRATOR.user, MIGRATOR.password, database),
    max: 1,
  });
  pool.on('error', () => undefined);
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  try {
    return await fn(db);
  } finally {
    await db.destroy();
  }
}

// The context values of ctx1 in an audit_change row.
const CTX1_CHANGE = {
  db_user: 'prb_app',
  actor_id: 'cand-0001',
  actor_role: 'candidate',
  ip: '203.0.113.7',
  device: 'Mozilla/5.0 (Linux; Android 14)',
  request_id: 'req-0001',
  reason: null,
  order_no: null,
};

describe('withAudit', () => {
  // R1-04 Q6 answer (2026-12-07): prb_app has no DELETE on application (drive migration 0004).
  it('TC-R1-03-03 the rights of prb_app and prb_read stay; in withAudit the statements of TC-R1-02-54 work and the delete is refused', async () => {
    const drive = await fresh();
    const both = ['SELECT', 'INSERT'];
    expect(await rights('prb_central')).toEqual({
      prb_app: {
        // R1-65: the run rows of the anchor job (central 0029).
        audit_anchor_run: both,
        audit_chain_check: both,
        audit_change: both,
        audit_copy: both,
        audit_event: both,
        // R1-06 final wave A5: UPDATE only on the columns of the account store, not on the table
        // (TC-R1-06-06 checks the columns).
        // R1-116: INSERT and UPDATE only on columns (TC-R1-06-06 in @prb/db).
        candidate_account: ['SELECT'],
        // R1-08: no UPDATE on a link; column rights on the 2 other tables (TC-R1-08-01 in @prb/db).
        candidate_link: both,
        // R1-12: the same for candidate_profile (TC-R1-12-08 in @prb/db checks the columns).
        candidate_profile: both,
        candidate_summary: ['SELECT', 'INSERT', 'UPDATE'],
        // R1-12: no right on commissionerate. R1-107: only prb_admin has the rights of the master data
        // screens (TC-R1-107-57 and TC-R1-107-67 in @prb/db).
        commissionerate: [],
        // R1-105: each change goes through a state function (TC-R1-105-70 in @prb/db).
        contact_request: ['SELECT'],
        district: ['SELECT'],
        // R1-108: only triggers insert an alert; UPDATE only on processed_at (TC-R1-108-108 in
        // @prb/db).
        drive_config_alert: ['SELECT'],
        // R1-108: only prb_admin has rights on the draft tables (TC-R1-108-05 in @prb/db).
        drive_config_draft: [],
        drive_config_draft_test_set: [],
        drive_config_draft_writer: [],
        // R1-29: UPDATE only on the state columns of the publish and the re-check (TC-R1-29-60 in
        // @prb/db). No write on the test set.
        drive_config_publish: both,
        drive_config_recheck: both,
        drive_config_recheck_item: both,
        // R1-92: only prb_admin (TC-R1-92-11 in @prb/db).
        drive_config_recheck_mark: [],
        // R1-108: only the 2 logins prb_admin and prb_recorder (TC-R1-108-108 in @prb/db).
        drive_config_record_request: [],
        drive_config_test_set: ['SELECT'],
        drive_config_version: ['SELECT'],
        drive_database: ['SELECT'],
        // R1-131: SELECT only on the columns of the public PDF (TC-R1-131-02 in @prb/db).
        drive_official_pdf: [],
        drive_statistic: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
        drive_statistic_run: ['SELECT', 'INSERT', 'UPDATE'],
        duplicate_check_work: both,
        duplicate_entry: both,
        // R1-68: UPDATE only on processed_at (TC-R1-68-15 in @prb/db).
        hold_check_work: both,
        // R1-113 (central 0033): the login reads only the column job_id.
        notification_log: ['INSERT'],
        police_station: ['SELECT'],
        schema_migration: [],
        // R1-07: UPDATE only on some columns of the staff tables (TC-R1-07-07 in @prb/db).
        staff_account: both,
        staff_permission_grant: both,
        staff_recovery_code: both,
        state: ['SELECT'],
        subdivision: ['SELECT'],
      },
      prb_read: {
        audit_anchor_run: [],
        audit_chain_check: [],
        audit_change: [],
        audit_copy: [],
        audit_event: [],
        // R1-06: prb_read has SELECT on each column of candidate_account except password_hash
        // (a column right, not a table right; TC-R1-06-06 in @prb/db).
        candidate_account: [],
        candidate_link: ['SELECT'],
        // R1-12: prb_read has SELECT on each column of candidate_profile except
        // aadhaar_ciphertext (TC-R1-12-08 in @prb/db), and SELECT on the 5 master tables.
        candidate_profile: [],
        // R1-170: the applications of all drives, for a person with SQL access.
        candidate_summary: ['SELECT'],
        commissionerate: ['SELECT'],
        // R1-105: column rights only: no contact value, no proof reference and no free text.
        contact_request: [],
        district: ['SELECT'],
        drive_config_alert: [],
        drive_config_draft: [],
        drive_config_draft_test_set: [],
        drive_config_draft_writer: [],
        drive_config_publish: [],
        drive_config_recheck: [],
        drive_config_recheck_item: [],
        drive_config_recheck_mark: [],
        drive_config_record_request: [],
        drive_config_test_set: [],
        drive_config_version: [],
        drive_database: [],
        drive_official_pdf: [],
        drive_statistic: [],
        drive_statistic_run: [],
        duplicate_check_work: ['SELECT'],
        duplicate_entry: ['SELECT'],
        hold_check_work: ['SELECT'],
        notification_log: [],
        police_station: ['SELECT'],
        schema_migration: [],
        // R1-07: column rights only on the 2 tables with a secret column.
        staff_account: [],
        staff_permission_grant: ['SELECT'],
        staff_recovery_code: [],
        state: ['SELECT'],
        subdivision: ['SELECT'],
      },
    });
    expect(await rights(DRIVE)).toEqual({
      prb_app: {
        application: ['SELECT', 'INSERT', 'UPDATE'],
        // R1-17: the PDF rows of an application; no update, no delete.
        application_document: ['SELECT', 'INSERT'],
        // R1-14: the draft of an application; no delete.
        application_draft: ['SELECT', 'INSERT', 'UPDATE'],
        // R1-153: a draft PDF; UPDATE only on named columns, no delete of a row.
        application_draft_pdf: ['SELECT', 'INSERT'],
        // R1-22: the edit records of an application; no update, no delete.
        application_edit: ['SELECT', 'INSERT'],
        // R1-15: the upload links of a candidate; no delete.
        application_file: ['SELECT', 'INSERT', 'UPDATE'],
        // R1-68: UPDATE only on the 5 decision columns of a hold (TC-R1-68-13 in @prb/db).
        application_hold: both,
        // R1-17: the confirmation rows of an application; no update, no delete.
        application_message: ['SELECT', 'INSERT'],
        audit_change: both,
        audit_copy: both,
        audit_event: both,
        // R1-17 item gate R2: the todo list of the documents sweep; triggers change it.
        document_todo: ['SELECT'],
        drive_column: ['SELECT'],
        schema_migration: [],
        summary_outbox: ['SELECT'],
        v_application: ['SELECT'],
      },
      prb_read: {
        application: [],
        application_document: [],
        application_draft: [],
        application_draft_pdf: [],
        application_edit: [],
        // R1-171: prb_read has SELECT on 9 columns, not on the table (TC-R1-171-01 in @prb/db).
        application_file: [],
        application_hold: ['SELECT'],
        application_message: [],
        audit_change: [],
        audit_copy: [],
        audit_event: [],
        document_todo: [],
        drive_column: [],
        schema_migration: [],
        summary_outbox: [],
        v_application: ['SELECT'],
      },
    });

    const affected = await withAudit(drive, CTX1, async (trx) => {
      const insert =
        await sql`insert into application (application_no, name) values (${'A-0001'}, ${'Rahim Sk'})`.execute(
          trx,
        );
      const select =
        await sql`select * from application where application_no = ${'A-0001'}`.execute(trx);
      const update =
        await sql`update application set payment_state = ${'paid'} where application_no = ${'A-0001'}`.execute(
          trx,
        );
      return [insert.numAffectedRows, select.rows.length, update.numAffectedRows];
    });
    expect(affected).toEqual([1n, 1, 1n]);

    // The delete in its own withAudit: a failed statement ends the transaction. It writes nothing.
    const from = await mark();
    expect(
      await sqlState(
        withAudit(drive, { ...CTX1, action: 'application.delete' }, async (trx) => {
          await sql`delete from application where application_no = ${'A-0001'}`.execute(trx);
        }),
      ),
    ).toBe('42501');
    expect(await application('A-0001')).toMatchObject({ payment_state: 'paid' });
    expect(await changesAfter(from)).toEqual([]);
    expect(await eventsAfter(from)).toEqual([]);
  });

  it('TC-R1-03-05 a new drive column: prb_app can update it, and both changes are in audit_change', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, insertApp('A-0001'));
    const from = await mark();
    await addDriveColumn('drive_a', 'x_height_cm', 'integer', { url: world.migratorUrl });
    await refreshFlatViews('drive_a', ['father_occupation'], { url: world.migratorUrl });

    const updated = await withAudit(drive, CTX1, async (trx) => {
      const result =
        await sql`update application set x_height_cm = ${170} where application_no = ${'A-0001'}`.execute(
          trx,
        );
      return result.numAffectedRows;
    });
    expect(updated).toBe(1n);

    const viewRights = await rights(DRIVE);
    expect(viewRights.prb_app?.v_application).toEqual(['SELECT']);
    expect(viewRights.prb_read?.v_application).toEqual(['SELECT']);

    const rows = await changesAfter(from);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      table_name: 'drive_column',
      operation: 'INSERT',
      new_row: { column_name: 'x_height_cm' },
      db_user: 'prb_migrator',
    });
    expect(rows[1]).toMatchObject({
      table_name: 'application',
      operation: 'UPDATE',
      old_row: { x_height_cm: null },
      new_row: { x_height_cm: 170 },
      db_user: 'prb_app',
      actor_id: 'cand-0001',
    });
  });

  describe('one row: insert, update, delete', () => {
    let drive: Kysely<unknown>;
    let afterUpdate: Row | undefined;

    beforeAll(async () => {
      drive = await fresh();
    });

    it('TC-R1-03-22 an INSERT is in audit_change with the full row and the actor context', async () => {
      const from = await mark();
      const id = await withAudit(drive, CTX1, async (trx) => {
        const result = await sql<{
          id: number;
        }>`insert into application (application_no, name) values (${'A-0001'}, ${'Rahim Sk'}) returning id::int as id`.execute(
          trx,
        );
        return result.rows[0]?.id;
      });
      const full = await application('A-0001');
      expect(full).toMatchObject({ application_no: 'A-0001', name: 'Rahim Sk', extra_fields: {} });

      const rows = await changesAfter(from, DRIVE, 'application');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        table_name: 'application',
        operation: 'INSERT',
        row_key: { id },
        old_row: null,
        new_row: full,
        ...CTX1_CHANGE,
      });
    });

    it('TC-R1-03-23 an UPDATE is in audit_change with the old and the new row', async () => {
      const from = await mark();
      await withAudit(drive, CTX1, async (trx) => {
        await sql`update application set payment_state = ${'paid'} where application_no = ${'A-0001'}`.execute(
          trx,
        );
      });
      const rows = await changesAfter(from, DRIVE, 'application');
      expect(rows).toHaveLength(1);
      const row = rows[0] ?? {};
      expect(row).toMatchObject({ operation: 'UPDATE', ...CTX1_CHANGE });
      const oldRow = row.old_row as Row;
      expect(oldRow.payment_state).toBeNull();
      // R1-04: the version trigger sets summary_version and changed_at.
      const expected: Row = {
        ...oldRow,
        payment_state: 'paid',
        summary_version: 2,
        changed_at: expect.any(String),
      };
      expect(row.new_row).toEqual(expected);
      expect((row.new_row as Row).changed_at).not.toBe(oldRow.changed_at);
      afterUpdate = row.new_row as Row;
    });

    // R1-04 Q6 answer (2026-12-07): prb_app has no DELETE on application. The delete is by
    // prb_migrator. R1-42: the DELETE row has the actor of the context; the outbox INSERT has none.
    it('TC-R1-03-24 a DELETE is in audit_change with the old row', async () => {
      const from = await mark();
      // R1-42 (migration 0005): a privileged delete needs a reason (trigger audit_delete_guard).
      const reason = 'Duplicate row, order PRB/2026/17';
      await asMigrator(DRIVE, (migrator) =>
        withAudit(migrator, { ...CTX1, action: 'application.delete', reason }, async (trx) => {
          await sql`delete from application where application_no = ${'A-0001'}`.execute(trx);
        }),
      );
      const byMigrator = {
        db_user: 'prb_migrator',
        actor_id: null,
        actor_role: null,
        ip: null,
        device: null,
        request_id: null,
        reason: null,
        order_no: null,
      };
      // R1-04 item plan L6: the delete also writes 1 outbox row, in the same transaction.
      const all = await changesAfter(from);
      expect(all.map((r) => [r.table_name, r.operation])).toEqual([
        ['application', 'DELETE'],
        ['summary_outbox', 'INSERT'],
      ]);
      expect(all[1]).toMatchObject({ ...byMigrator, txid: all[0]?.txid });
      const rows = await changesAfter(from, DRIVE, 'application');
      expect(rows).toHaveLength(1);
      // R1-42: the DELETE row has the person of the transaction; the outbox INSERT has none.
      expect(rows[0]).toMatchObject({
        operation: 'DELETE',
        new_row: null,
        ...CTX1_CHANGE,
        db_user: 'prb_migrator',
        reason,
      });
      expect(rows[0]?.old_row).toEqual(afterUpdate);
      expect((rows[0]?.old_row as Row).payment_state).toBe('paid');
      const events = await eventsAfter(from);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        action: 'application.delete',
        db_user: 'prb_migrator',
        actor_id: 'cand-0001',
        actor_role: 'candidate',
        txid: all[0]?.txid,
      });
    });
  });

  it('TC-R1-03-25 one statement on 3 rows gives 3 rows in 1 transaction; a statement on no row gives none', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, async (trx) => {
      for (const no of ['A-0001', 'A-0002', 'A-0003']) await insertApp(no)(trx);
    });
    await world.link(DRIVE);
    const { i, n } = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ i: number; n: number }>(
        'select max(id)::int as i, max(seq)::int as n from audit_change',
      );
      return result.rows[0] ?? { i: -1, n: -1 };
    });
    const ids = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ id: number }>(
        'select id::int as id from application order by id',
      );
      return result.rows.map((r) => r.id);
    });
    expect(ids).toHaveLength(3);

    await withAudit(drive, CTX1, async (trx) => {
      await sql`update application set post = ${'SI'}`.execute(trx);
    });
    const rows = await changesAfter({ event: 0, change: i });
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => (r.row_key as { id: number }).id).sort((a, b) => a - b)).toEqual(ids);
    expect(new Set(rows.map((r) => r.txid)).size).toBe(1);
    expect(rows.map((r) => r.seq)).toEqual([null, null, null]);
    for (const row of rows) expect(row).toMatchObject({ operation: 'UPDATE', ...CTX1_CHANGE });

    await withAudit(drive, CTX1, async (trx) => {
      await sql`update application set post = ${'X'} where false`.execute(trx);
    });
    expect(await changesAfter({ event: 0, change: i })).toHaveLength(3);

    await world.link(DRIVE);
    const linked = await changesAfter({ event: 0, change: i });
    expect(linked.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(linked.map((r) => r.seq)).toEqual([n + 1, n + 2, n + 3]);
  });

  it('TC-R1-03-25 a COPY of 2 lines gives 2 INSERT rows with the actor context', async () => {
    await fresh();
    const from = await mark();
    // psql inside the PostgreSQL container, as prb_app, in one transaction (ruling C16).
    const script = [
      'begin;',
      "select set_config('prb.actor_id', 'cand-0001', true), set_config('prb.actor_role', 'candidate', true), set_config('prb.ip', '203.0.113.7', true), set_config('prb.device', 'Mozilla/5.0 (Linux; Android 14)', true), set_config('prb.request_id', 'req-0001', true), set_config('prb.reason', '', true), set_config('prb.order_no', '', true);",
      'copy application (application_no, name) from stdin;',
      'A-0004\tRahim Sk',
      'A-0005\tRahim Sk',
      '\\.',
      'commit;',
      '',
    ].join('\n');
    const result = await world.psql(APP, DRIVE, script);
    expect(result.exitCode, result.output).toBe(0);

    const rows = await changesAfter(from, DRIVE, 'application');
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => (r.new_row as Row).application_no)).toEqual(['A-0004', 'A-0005']);
    for (const row of rows) {
      expect(row).toMatchObject({ table_name: 'application', operation: 'INSERT', ...CTX1_CHANGE });
    }
  });

  it('TC-R1-03-25 an upsert on an existing row gives 1 UPDATE row', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, insertApp('A-0001'));
    const from = await mark();
    await withAudit(drive, CTX1, async (trx) => {
      await sql`insert into application (application_no, name) values (${'A-0001'}, ${'R'}) on conflict (application_no) do update set name = excluded.name`.execute(
        trx,
      );
    });
    const rows = await changesAfter(from);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ operation: 'UPDATE', new_row: { name: 'R' }, ...CTX1_CHANGE });
  });

  it('TC-R1-03-26 an UPDATE that changes no value is in audit_change', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, insertApp('A-0001'));
    const from = await mark();
    await withAudit(drive, CTX1, async (trx) => {
      await sql`update application set payment_state = payment_state where application_no = ${'A-0001'}`.execute(
        trx,
      );
    });
    const rows = await changesAfter(from);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.operation).toBe('UPDATE');
    expect(rows[0]?.old_row).toEqual(rows[0]?.new_row);
  });

  it('TC-R1-03-32 an error of fn rolls back the change and the audit rows', async () => {
    const drive = await fresh();
    const before = await counts();
    const error = await rejection(
      withAudit(drive, CTX1, async (trx) => {
        await insertApp('A-0005')(trx);
        throw new Error('stop');
      }),
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('stop');
    expect(await counts()).toEqual(before);
  });

  it('TC-R1-03-32 an error of the audit_change insert rolls back the change and the audit_event row', async () => {
    const drive = await fresh();
    const from = await mark();
    await withAdmin(world, DRIVE, async (admin) => {
      await admin.query(
        "alter table audit_change add constraint test_no_application check (table_name <> 'application') not valid",
      );
    });
    try {
      expect(await sqlState(withAudit(drive, CTX1, insertApp('A-0006')))).toBe('23514');
      expect(await application('A-0006')).toBeUndefined();
      expect(await eventsAfter(from)).toEqual([]);
    } finally {
      await withAdmin(world, DRIVE, async (admin) => {
        await admin.query('alter table audit_change drop constraint test_no_application');
      });
    }
  });

  it('TC-R1-03-32 an error of the audit_event insert rolls back the change of fn', async () => {
    const drive = await fresh();
    const from = await mark();
    await withAdmin(world, DRIVE, async (admin) => {
      await admin.query(
        "alter table audit_event add constraint test_no_refused check (action <> 'test.refused') not valid",
      );
    });
    try {
      const context = { ...CTX1, action: 'test.refused' };
      expect(await sqlState(withAudit(drive, context, insertApp('A-0007')))).toBe('23514');
      expect(await application('A-0007')).toBeUndefined();
      expect(await changesAfter(from)).toEqual([]);
    } finally {
      await withAdmin(world, DRIVE, async (admin) => {
        await admin.query('alter table audit_event drop constraint test_no_refused');
      });
    }
  });

  it('TC-R1-03-35 SQL text in the values is stored as text', async () => {
    const drive = await fresh();
    const reason = "x'); delete from audit_change; --";
    const name = "Rahim'); delete from audit_change; --";
    const extra = { note: "'; truncate audit_event; --" };
    const before = await counts();
    const from = await mark();
    await withAudit(drive, { ...CTX1, reason }, async (trx) => {
      await sql`insert into application (application_no, name, extra_fields) values (${'A-0009'}, ${name}, ${JSON.stringify(extra)}::jsonb)`.execute(
        trx,
      );
    });
    const rows = await changesAfter(from, DRIVE, 'application');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.new_row).toMatchObject({ application_no: 'A-0009', name, extra_fields: extra });
    expect(rows[0]?.reason).toBe(reason);
    const events = await eventsAfter(from);
    expect(events.map((e) => e.reason)).toEqual([reason]);
    const after = await counts();
    // R1-04: the row of application and the row of summary_outbox.
    expect(after.audit_change).toBe(before.audit_change + 2);
    expect(after.audit_event).toBeGreaterThan(0);
  });

  it('TC-R1-03-36 1 audit_event row with the values of the context; the audit_change rows have the same context', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, async (trx) => {
      await insertApp('A-0001')(trx);
      await insertApp('A-0002')(trx);
    });
    const from = await mark();
    const clock = async (): Promise<string> =>
      withAdmin(world, DRIVE, async (admin) => {
        const result = await admin.query<{ t: string }>('select clock_timestamp()::text as t');
        return result.rows[0]?.t ?? '';
      });
    const t0 = await clock();
    // fn runs before the audit_event insert: fn sees no audit_event row of its transaction.
    const eventsSeenByFn = await withAudit(drive, CTX1, async (trx) => {
      await sql`update application set payment_state = ${'paid'} where application_no in (${'A-0001'}, ${'A-0002'})`.execute(
        trx,
      );
      const seen = await sql<{
        n: number;
      }>`select count(*)::int as n from audit_event where txid = pg_catalog.txid_current()`.execute(
        trx,
      );
      return seen.rows[0]?.n;
    });
    const t1 = await clock();
    expect(eventsSeenByFn).toBe(0);

    const events = await eventsAfter(from);
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expect(event).toMatchObject({
      actor_id: 'cand-0001',
      actor_role: 'candidate',
      action: 'application.update',
      object_type: 'application',
      object_id: 'A-0001',
      old_value: { payment_state: null },
      new_value: { payment_state: 'paid' },
      ip: '203.0.113.7',
      device: 'Mozilla/5.0 (Linux; Android 14)',
      request_id: 'req-0001',
      db_user: 'prb_app',
      reason: null,
      order_no: null,
      seq: null,
      prev_hash: null,
    });
    const inTime = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ ok: boolean }>(
        'select $1::timestamptz <= recorded_at and recorded_at <= $2::timestamptz as ok from audit_event where id = $3',
        [t0, t1, event.id],
      );
      return result.rows[0]?.ok;
    });
    expect(inTime).toBe(true);

    const rows = await changesAfter(from, DRIVE, 'application');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({ txid: event.txid, ...CTX1_CHANGE });
    }
  });

  it('TC-R1-03-38 reasonRequired: no reason gives reason_required, fn is not called, nothing is written', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, insertApp('A-0001'));
    const spy = vi.fn(async (trx: Trx) => {
      await sql`update application set caste = ${'SC'} where application_no = ${'A-0001'}`.execute(
        trx,
      );
    });
    const refused: AuditContext[] = [
      { ...CTX1, reasonRequired: true },
      { ...CTX1, reasonRequired: true, reason: '' },
      { ...CTX1, reasonRequired: true, reason: '   ' },
    ];
    for (const context of refused) {
      const before = await counts();
      const error = await rejection(withAudit(drive, context, spy));
      expect(error).toBeInstanceOf(AuditError);
      expect((error as AuditError).code).toBe('reason_required');
      expect(spy).not.toHaveBeenCalled();
      expect(await counts()).toEqual(before);
      expect((await application('A-0001'))?.caste).toBeNull();
    }

    let from = await mark();
    await withAudit(
      drive,
      { ...CTX1, reasonRequired: true, reason: 'Correction by board order' },
      spy,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    expect((await application('A-0001'))?.caste).toBe('SC');
    expect(await eventsAfter(from)).toMatchObject([
      { reason: 'Correction by board order', order_no: null },
    ]);
    expect(await changesAfter(from)).toMatchObject([
      { reason: 'Correction by board order', order_no: null },
    ]);

    from = await mark();
    await withAudit(drive, { ...CTX1, reasonRequired: true, orderNo: 'PRB/2026/ORD-17' }, spy);
    expect(await eventsAfter(from)).toMatchObject([{ reason: null, order_no: 'PRB/2026/ORD-17' }]);
    expect(await changesAfter(from)).toMatchObject([{ reason: null, order_no: 'PRB/2026/ORD-17' }]);
  });

  it('TC-R1-03-41 the device is cut to 512 code points and stored as text', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, insertApp('A-0001'));
    const cases: [string, string][] = [
      ['M'.repeat(512), 'M'.repeat(512)],
      ['M'.repeat(600), 'M'.repeat(512)],
      [`${'M'.repeat(511)}কখ`, `${'M'.repeat(511)}ক`],
      ["Mozilla'); delete from audit_event; --", "Mozilla'); delete from audit_event; --"],
    ];
    for (const [device, stored] of cases) {
      const from = await mark();
      await withAudit(drive, { ...CTX1, device }, async (trx) => {
        await sql`update application set post = ${String(device.length)} where application_no = ${'A-0001'}`.execute(
          trx,
        );
      });
      expect(await eventsAfter(from)).toMatchObject([{ device: stored }]);
      expect(await changesAfter(from)).toMatchObject([
        { device: stored, new_row: { post: String(device.length) } },
      ]);
    }
  });

  it('TC-R1-03-42 a recordedAt of the caller has no effect', async () => {
    const drive = await fresh();
    const from = await mark();
    const context = { ...CTX1, recordedAt: '2020-01-01T00:00:00Z' } as AuditContext;
    await withAudit(drive, context, () => Promise.resolve());
    const near = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ near: boolean }>(
        'select abs(extract(epoch from (clock_timestamp() - recorded_at))) < 5 as near from audit_event where id > $1',
        [from.event],
      );
      return result.rows.map((r) => r.near);
    });
    expect(near).toEqual([true]);
  });

  it('TC-R1-03-43 the context of a call does not stay on the pooled connection', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, async (trx) => {
      await insertApp('A-0001')(trx);
      await insertApp('A-0002')(trx);
    });
    const one = world.appDb(DRIVE, 1);
    const from = await mark();
    const pid = async (trx: Trx): Promise<number | undefined> => {
      const result = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
      return result.rows[0]?.pid;
    };
    const first = await withAudit(one, CTX1, async (trx) => {
      await sql`update application set payment_state = ${'paid'} where application_no = ${'A-0001'}`.execute(
        trx,
      );
      return pid(trx);
    });
    const second = await withAudit(
      one,
      {
        actorId: 'staff-7',
        actorRole: 'prb_user',
        action: 'application.update',
        objectType: 'application',
        objectId: 'A-0002',
        ip: '198.51.100.4',
        device: 'X',
        requestId: 'req-0002',
      },
      async (trx) => {
        await sql`update application set payment_state = ${'paid'} where application_no = ${'A-0002'}`.execute(
          trx,
        );
        return pid(trx);
      },
    );
    expect(second).toBe(first);

    const rows = await changesAfter(from, DRIVE, 'application');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      new_row: { application_no: 'A-0002' },
      actor_id: 'staff-7',
      actor_role: 'prb_user',
      ip: '198.51.100.4',
      device: 'X',
      request_id: 'req-0002',
      reason: null,
      order_no: null,
    });

    const settings = await sql<Row>`select pg_backend_pid() as pid,
      current_setting('prb.actor_id', true) as actor_id,
      current_setting('prb.actor_role', true) as actor_role,
      current_setting('prb.ip', true) as ip,
      current_setting('prb.device', true) as device,
      current_setting('prb.request_id', true) as request_id,
      current_setting('prb.reason', true) as reason,
      current_setting('prb.order_no', true) as order_no`.execute(one);
    const row = settings.rows[0] ?? {};
    expect(row.pid).toBe(first);
    for (const name of [
      'actor_id',
      'actor_role',
      'ip',
      'device',
      'request_id',
      'reason',
      'order_no',
    ]) {
      expect(['', null], name).toContain(row[name]);
    }
  });

  it('TC-R1-03-43 no setting stays after a call that sets all 7 values', async () => {
    const drive = await fresh();
    await withAudit(drive, CTX1, insertApp('A-0001'));
    const one = world.appDb(DRIVE, 1);
    const context = { ...CTX1, reason: 'Correction by board order', orderNo: 'PRB/2026/ORD-17' };
    const inside = await withAudit(one, context, async (trx) => {
      await sql`update application set caste = ${'SC'} where application_no = ${'A-0001'}`.execute(
        trx,
      );
      const result = await sql<Row>`select pg_backend_pid() as pid,
        current_setting('prb.reason', true) as reason,
        current_setting('prb.order_no', true) as order_no`.execute(trx);
      return result.rows[0];
    });
    expect(inside).toMatchObject({ reason: context.reason, order_no: context.orderNo });

    const settings = await sql<Row>`select pg_backend_pid() as pid,
      current_setting('prb.actor_id', true) as actor_id,
      current_setting('prb.actor_role', true) as actor_role,
      current_setting('prb.ip', true) as ip,
      current_setting('prb.device', true) as device,
      current_setting('prb.request_id', true) as request_id,
      current_setting('prb.reason', true) as reason,
      current_setting('prb.order_no', true) as order_no`.execute(one);
    const row = settings.rows[0] ?? {};
    expect(row.pid).toBe(inside?.pid);
    for (const name of [
      'actor_id',
      'actor_role',
      'ip',
      'device',
      'request_id',
      'reason',
      'order_no',
    ]) {
      expect(['', null], name).toContain(row[name]);
    }
  });

  it('TC-R1-03-36 a context without oldValue and newValue gives SQL null, not a JSON null', async () => {
    const drive = await fresh();
    const from = await mark();
    const context: AuditContext = {
      actorId: 'staff-7',
      actorRole: 'prb_user',
      action: 'application.view',
      ip: '198.51.100.4',
    };
    await withAudit(drive, context, () => Promise.resolve());
    const nulls = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<Row>(
        'select old_value is null as old_value, new_value is null as new_value, object_type is null as object_type, device is null as device from audit_event where id > $1',
        [from.event],
      );
      return result.rows;
    });
    expect(nulls).toEqual([{ old_value: true, new_value: true, object_type: true, device: true }]);
  });

  it('TC-R1-03-36 an empty optional text of the context is SQL null in audit_event and audit_change', async () => {
    const drive = await fresh();
    const from = await mark();
    const context = {
      ...CTX1,
      actorId: '',
      objectType: '',
      objectId: '',
      device: '',
      requestId: '',
    };
    await withAudit(drive, context, insertApp('A-0001'));
    expect(await eventsAfter(from)).toMatchObject([
      {
        actor_id: null,
        object_type: null,
        object_id: null,
        device: null,
        request_id: null,
        actor_role: 'candidate',
        action: 'application.update',
        ip: '203.0.113.7',
      },
    ]);
    expect(await changesAfter(from, DRIVE, 'application')).toMatchObject([
      { actor_id: null, device: null, request_id: null, new_row: { application_no: 'A-0001' } },
    ]);
  });

  it('TC-R1-03-38 an empty reason and order number without reasonRequired are SQL null', async () => {
    const drive = await fresh();
    const from = await mark();
    await withAudit(drive, { ...CTX1, reason: '', orderNo: '' }, insertApp('A-0001'));
    expect(await application('A-0001')).toMatchObject({ application_no: 'A-0001' });
    expect(await eventsAfter(from)).toMatchObject([{ reason: null, order_no: null }]);
    expect(await changesAfter(from, DRIVE, 'application')).toMatchObject([
      { reason: null, order_no: null },
    ]);
  });

  it('TC-R1-03-38 reasonRequired with an empty reason and an order number is accepted', async () => {
    const drive = await fresh();
    const from = await mark();
    const context = { ...CTX1, reasonRequired: true, reason: '', orderNo: 'PRB/2026/ORD-17' };
    await withAudit(drive, context, insertApp('A-0001'));
    expect(await application('A-0001')).toMatchObject({ application_no: 'A-0001' });
    expect(await eventsAfter(from)).toMatchObject([{ reason: null, order_no: 'PRB/2026/ORD-17' }]);
    expect(await changesAfter(from, DRIVE, 'application')).toMatchObject([
      { reason: null, order_no: 'PRB/2026/ORD-17' },
    ]);
  });

  it('TC-R1-03-38 an old or new value that is not JSON throws before fn is called', async () => {
    const drive = await fresh();
    const spy = vi.fn(insertApp('A-0001'));
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const before = await counts();
    for (const context of [
      { ...CTX1, oldValue: 10n },
      { ...CTX1, newValue: circular },
    ]) {
      expect(await rejection(withAudit(drive, context, spy))).toBeInstanceOf(TypeError);
    }
    expect(spy).not.toHaveBeenCalled();
    expect(await counts()).toEqual(before);
  });

  // Finding N5: JSON.stringify gives null for a function and {} for a Map, with no error. Only plain
  // JSON is accepted: null, a boolean, a finite number, a string, an array or a plain object
  // (prototype Object.prototype or null) of such values.
  it('TC-R1-03-38 (plain JSON) a value that JSON.stringify drops or changes throws before fn is called', async () => {
    const drive = await fresh();
    const spy = vi.fn(insertApp('A-0001'));
    class Point {
      x = 1;
    }
    const before = await counts();
    const refused: [string, unknown][] = [
      ['a function', () => 'x'],
      ['a Map', new Map([['caste', 'SC']])],
      ['a Set', new Set(['SC'])],
      ['a Date', new Date('2026-12-06T00:00:00Z')],
      ['a class instance', new Point()],
      ['undefined in an object', { caste: undefined }],
      ['undefined in an array', [1, undefined]],
      ['a function in an object', { f: () => 'x' }],
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
      ['-Infinity in an array', [Number.NEGATIVE_INFINITY]],
      ['a symbol', Symbol('x')],
    ];
    for (const [label, value] of refused) {
      for (const context of [
        { ...CTX1, oldValue: value },
        { ...CTX1, newValue: value },
      ]) {
        expect(await rejection(withAudit(drive, context, spy)), label).toBeInstanceOf(TypeError);
      }
    }
    expect(spy).not.toHaveBeenCalled();
    expect(await counts()).toEqual(before);

    // Plain JSON is accepted, also an object without a prototype.
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, { caste: 'SC' });
    const from = await mark();
    await withAudit(
      drive,
      { ...CTX1, oldValue: bare, newValue: { a: [1, -0, 0.5, 'x', true, null, {}] } },
      spy,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await eventsAfter(from)).toMatchObject([
      { old_value: { caste: 'SC' }, new_value: { a: [1, 0, 0.5, 'x', true, null, {}] } },
    ]);
  });

  it('TC-R1-03-50 the first row of a new drive is linked with seq 1 and 64 times 0', async () => {
    await world.stateA('drive_n');
    const database = driveDb('drive_n');
    const from = await mark(database);
    expect(from.event).toBe(0);

    await withAudit(world.appDb(database), CTX1, async (trx) => {
      await sql`insert into application (application_no, name) values (${'N-0001'}, ${'Rahim Sk'})`.execute(
        trx,
      );
    });
    expect(await eventsAfter(from, database)).toMatchObject([{ seq: null, prev_hash: null }]);

    await world.link(database);
    expect(await eventsAfter(from, database)).toMatchObject([{ seq: 1, prev_hash: ZERO_HASH }]);
    const first = await changesAfter({ event: 0, change: 0 }, database);
    expect(first[0]).toMatchObject({ seq: 1, prev_hash: ZERO_HASH });
  });

  it('TC-R1-03-103 a link run does not block the inserts of withAudit', async () => {
    const drive = await fresh();
    const start = await mark();
    const n = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ n: number }>(
        'select max(seq)::int as n from audit_change',
      );
      return result.rows[0]?.n ?? -1;
    });
    for (let i = 1; i <= 5; i += 1) {
      await withAudit(drive, CTX1, insertApp(`A-020${String(i)}`));
    }
    expect((await changesAfter(start, DRIVE, 'application')).map((r) => r.seq)).toEqual(
      Array(5).fill(null),
    );
    const from = await mark();
    const numbers = Array.from({ length: 10 }, (_, i) => `A-01${String(i + 1).padStart(2, '0')}`);

    // Session L links the 5 rows and does not commit yet.
    const linker = await world.as(APP.user, APP.password, DRIVE);
    try {
      await linker.query('begin');
      const linked = await linker.query<{ n: number }>(
        "select audit_link('audit_change')::int as n",
      );
      // R1-04: each insert of an application gives 2 audit_change rows (application and
      // summary_outbox), and both are in the chain.
      expect(linked.rows[0]?.n).toBe(10);

      const pools = numbers.map(() => world.appDb(DRIVE, 1));
      for (const pool of pools) await sql`set lock_timeout = '1s'`.execute(pool);
      const results = await Promise.allSettled(
        pools.map((pool, i) => withAudit(pool, CTX1, insertApp(numbers[i] ?? ''))),
      );
      expect(results.filter((r) => r.status === 'rejected')).toEqual([]);

      await linker.query('commit');
    } finally {
      await linker.end();
    }

    const old = await changesAfter(start);
    expect(old.slice(0, 10).map((r) => r.seq)).toEqual(
      Array.from({ length: 10 }, (_, i) => n + 1 + i),
    );
    expect((await changesAfter(from, DRIVE, 'application')).map((r) => r.seq)).toEqual(
      Array(10).fill(null),
    );

    expect(await world.link(DRIVE)).toMatchObject({ audit_change: 20 });
    const rows = await changesAfter(from);
    expect(rows.map((r) => r.seq)).toEqual(Array.from({ length: 20 }, (_, i) => n + 11 + i));
    expect(
      rows
        .filter((r) => r.table_name === 'application')
        .map((r) => (r.new_row as Row).application_no)
        .sort(),
    ).toEqual(numbers);
    expect(
      (await checkAuditChain({ url: world.appUrl, database: DRIVE, table: 'audit_change' })).status,
    ).toBe('ok');
  });

  it('TC-R1-25-42 (isolation) the option repeatable read gives 1 snapshot for the reads of fn', async () => {
    await world.stateA();
    const drive = world.appDb(DRIVE);
    const start = await mark();
    const level = async (trx: Trx): Promise<string | undefined> => {
      const result = await sql<{
        level: string;
      }>`select pg_catalog.current_setting('transaction_isolation') as level`.execute(trx);
      return result.rows[0]?.level;
    };
    expect(await withAudit(drive, CTX1, level, { isolationLevel: 'repeatable read' })).toBe(
      'repeatable read',
    );
    expect((await eventsAfter(start)).map((row) => row.action)).toEqual([CTX1.action]);
  });

  it('TC-R1-03-73 (isolation) the option read committed holds on a database whose default is repeatable read', async () => {
    await world.stateA();
    await withAdmin(world, 'postgres', async (client) => {
      await client.query(
        "alter database prb_drive_drive_a set default_transaction_isolation = 'repeatable read'",
      );
    });
    try {
      const drive = world.appDb(DRIVE);
      const start = await mark();
      const level = async (trx: Trx): Promise<string | undefined> => {
        const result = await sql<{
          level: string;
        }>`select pg_catalog.current_setting('transaction_isolation') as level`.execute(trx);
        return result.rows[0]?.level;
      };

      expect(await withAudit(drive, CTX1, level)).toBe('repeatable read');
      expect(await withAudit(drive, CTX1, level, { isolationLevel: 'read committed' })).toBe(
        'read committed',
      );
      expect(await withAudit(drive, CTX1, level, {})).toBe('repeatable read');
      // Each call writes its audit_event row.
      expect((await eventsAfter(start)).map((row) => row.action)).toEqual([
        CTX1.action,
        CTX1.action,
        CTX1.action,
      ]);
    } finally {
      await withAdmin(world, 'postgres', async (client) => {
        await client.query('alter database prb_drive_drive_a reset default_transaction_isolation');
      });
    }
  });
});
