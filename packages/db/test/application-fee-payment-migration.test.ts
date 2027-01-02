// R1-69 drive migration 0012 (lead decision L2, planner decisions P2 and P3): a submitted
// application has the fee 0 exactly when its payment state is 'not_required'. The check is
// null-safe. On a database with a submitted row that does not agree, the migration stops and
// changes no row. @prb/db cannot use @prb/test-world: the world of this package gives the states.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDriveDatabase, migrateAllDrives } from '../src/index.js';
import { withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const DRIVE = driveDb('drive_a');
const CHECK = { code: '23514', constraint: 'application_fee_payment_check' };

// The drive files before R1-69.
const UP_TO_0011 = [
  '0001_standard_schema',
  '0002_audit_log',
  '0003_outbox_summary',
  '0004_no_application_delete',
  '0005_audit_delete_guard',
  '0006_audit_redaction',
  '0007_application_draft',
  '0008_application_file',
  '0009_audit_read_index',
  '0010_draft_declarations',
  '0011_application_submit',
];

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
});

afterAll(async () => {
  await world.stop();
});

// The columns of 1 application row that the tests change.
interface Row {
  fee: string | null;
  paymentState: string | null;
  state: string;
  submittedAt: boolean;
  name?: string;
}

let counter = 0;

// Inserts a row with each submit column of 0011 (as application-submit-migration.test.ts).
async function insertRow(
  client: pg.Client,
  r: Row,
): Promise<{ id: string; no: string; candidate: string }> {
  counter += 1;
  const n = String(counter).padStart(6, '0');
  const no = `TN${n}`;
  const candidate = `cand-69-${n}`;
  const result = await client.query<{ id: string }>(
    'insert into application (application_no, name, candidate_id, state, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at) values ($1, $2, $3, $4, $5::numeric, $6, 1, \'t_nofee_2024.v1\', \'{"name":"x"}\'::jsonb, \'Kolkata\', \'{"set":"constable2024","items":["a"]}\'::jsonb, \'["name"]\'::jsonb, \'{"photo":{"textVersion":1},"signature":{"textVersion":1}}\'::jsonb, case when $7::boolean then now() end) returning id',
    [no, r.name ?? 'Test Name', candidate, r.state, r.fee, r.paymentState, r.submittedAt],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('no row');
  return { id, no, candidate };
}

const submitted = (fee: string | null, paymentState: string | null, name?: string): Row => ({
  fee,
  paymentState,
  state: 'submitted',
  submittedAt: true,
  ...(name === undefined ? {} : { name }),
});

// The SQLSTATE and the constraint name of a rejected query.
async function failure(promise: Promise<unknown>): Promise<{ code: unknown; constraint: unknown }> {
  const error = await rejection(promise);
  const record = (typeof error === 'object' && error !== null ? error : {}) as Record<
    string,
    unknown
  >;
  return { code: record.code, constraint: record.constraint };
}

// The rows of application as JSON, by id.
async function rowsOf(): Promise<unknown[]> {
  return withAdmin(world, DRIVE, async (client) => {
    const result = await client.query<{ row: unknown }>(
      'select to_jsonb(a) as row from application a order by id',
    );
    return result.rows.map((r) => r.row);
  });
}

// The rows of audit_change of the data tables (the runner writes the history row of
// schema_migration, and its trigger records it) and the rows of summary_outbox.
async function countsOf(): Promise<{ audit: number; outbox: number }> {
  return withAdmin(world, DRIVE, async (client) => {
    const result = await client.query<{ audit: number; outbox: number }>(
      "select (select count(*) from audit_change where table_name <> 'schema_migration')::int as audit, (select count(*) from summary_outbox)::int as outbox",
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no counts');
    return row;
  });
}

describe('R1-69 the drive migration 0012_application_fee_payment', () => {
  it('R1-69 L2 the migration 0012 is in the history after 0011', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const names = (await historyOf(client)).map((r) => r.name);
      expect(names).toContain('0012_application_fee_payment');
      expect(names.indexOf('0012_application_fee_payment')).toBe(
        names.indexOf('0011_application_submit') + 1,
      );
    });
  });

  it('TC-R1-69-12 the check refuses a wrong pair', async () => {
    const { d, e } = await withLogin(world, APP, DRIVE, async (client) => {
      const insert = (r: Row) => withTestActor(client, () => insertRow(client, r));
      expect(await failure(insert(submitted('0.00', 'pending'))), '(a)').toEqual(CHECK);
      expect(await failure(insert(submitted('170.00', 'not_required'))), '(b)').toEqual(CHECK);
      expect(await failure(insert(submitted('0.00', 'paid'))), '(c)').toEqual(CHECK);
      const rowD = await insert(submitted('0.00', 'not_required'));
      const rowE = await insert(submitted('170.00', 'pending'));
      await insert(submitted('170.00', 'paid'));
      const toPending = withTestActor(client, () =>
        client.query("update application set payment_state = 'pending' where id = $1", [rowD.id]),
      );
      expect(await failure(toPending), '(g)').toEqual(CHECK);
      const toZero = withTestActor(client, () =>
        client.query('update application set fee = 0 where id = $1', [rowE.id]),
      );
      expect(await failure(toZero), '(h)').toEqual(CHECK);
      // P2: the check is null-safe.
      expect(await failure(insert(submitted(null, 'not_required'))), '(i)').toEqual(CHECK);
      expect(await failure(insert(submitted('0.00', null))), '(j)').toEqual(CHECK);
      await insert(submitted('170.00', null));
      return { d: rowD.id, e: rowE.id };
    });
    await withAdmin(world, DRIVE, async (client) => {
      const update = withTestActor(client, () =>
        client.query("update application set payment_state = 'pending' where id = $1", [d]),
      );
      expect(await failure(update), '(g) as the superuser').toEqual(CHECK);
      const rows = await client.query<{ fee: string; payment_state: string }>(
        'select fee::text as fee, payment_state from application where id = any($1::bigint[]) order by id',
        [[d, e]],
      );
      expect(rows.rows).toEqual([
        { fee: '0.00', payment_state: 'not_required' },
        { fee: '170.00', payment_state: 'pending' },
      ]);
    });
  });

  it('TC-R1-69-13 rows that are not submitted are not checked', async () => {
    await withLogin(world, APP, DRIVE, async (client) => {
      const insert = (r: Row) => withTestActor(client, () => insertRow(client, r));
      const draft = { fee: '0.00', paymentState: 'pending', state: 'draft', submittedAt: false };
      expect((await insert(draft)).id).toMatch(/^\d+$/);
      // A row of the R1-04 tests: the state 'submitted' and no submitted_at.
      const old = { ...draft, state: 'submitted' };
      expect((await insert(old)).id).toMatch(/^\d+$/);
      expect((await insert({ ...old, paymentState: 'p1' })).id).toMatch(/^\d+$/);
      expect((await insert(submitted(null, 'pending'))).id).toMatch(/^\d+$/);
    });
  });

  it('R1-69 the audit triggers are complete', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const problems = await client.query('select * from audit_trigger_problems()');
      expect(problems.rows).toEqual([]);
    });
  });
});

describe('R1-69 the migration 0012 on a database at 0011', () => {
  // A drive database at 0011 (before R1-69) with 2 submitted rows 170.00 / pending.
  async function at0011(): Promise<void> {
    const dir = await testFolder('drive', {}, undefined, { only: UP_TO_0011 });
    await world.stateC();
    await createDriveDatabase({ code: 'drive_a' }, { url: world.migratorUrl, migrationsDir: dir });
    await withLogin(world, APP, DRIVE, async (client) => {
      for (let i = 0; i < 2; i += 1) {
        await withTestActor(client, () => insertRow(client, submitted('170.00', 'pending')));
      }
    });
  }

  it('TC-R1-69-14 (a) the migration on a database with old rows', async () => {
    await at0011();
    const before = await rowsOf();
    const counts = await countsOf();
    expect(await migrateAllDrives({ url: world.migratorUrl })).toEqual({
      status: 'ok',
      drives: [
        {
          code: 'drive_a',
          applied: [
            '0012_application_fee_payment',
            '0014_draft_summary_outbox',
            '0015_application_document',
            '0016_application_hold',
            '0018_application_edit',
            '0032_admin_drive_login',
            '0039_summary_edit_count',
            '0043_application_draft_pdf',
            '0045_read_view_answers',
            '0046_read_file_records',
          ],
        },
      ],
      skipped: [],
    });
    // R1-22: drive file 0018 adds the edit count, 0 in each old row.
    expect(await rowsOf()).toEqual(before.map((row) => ({ ...(row as object), edit_count: 0 })));
    // R1-84: drive file 0039 adds 1 outbox row, with its audit row, for each application.
    expect(await countsOf()).toEqual({
      audit: counts.audit + before.length,
      outbox: counts.outbox + before.length,
    });
  });

  it('TC-R1-69-14 (b) the migration stops on a bad row; TC-R1-69-35 (migration) the failure has no candidate value', async () => {
    await at0011();
    const bad = await withLogin(world, APP, DRIVE, (client) =>
      withTestActor(client, () => insertRow(client, submitted('0.00', 'pending', 'Rahim Sk'))),
    );
    const before = await rowsOf();
    const failed = await migrateAllDrives({ url: world.migratorUrl });
    expect(failed).toEqual({
      status: 'failed',
      drives: [],
      failedDrive: 'drive_a',
      reason: 'migration_failed',
      migration: '0012_application_fee_payment',
      sqlState: '23514',
      detail: 'application_fee_payment_check: 1 submitted row(s) do not agree',
      migrated: [],
      notStarted: [],
      skipped: [],
    });
    // TC-R1-69-35 (migration): no value of a candidate in the result.
    const text = JSON.stringify(failed);
    expect(text).not.toContain('Rahim');
    expect(text).not.toContain(bad.candidate);
    expect(text).not.toContain(bad.no);
    await withAdmin(world, DRIVE, async (client) => {
      const names = (await historyOf(client)).map((r) => r.name);
      expect(names).not.toContain('0012_application_fee_payment');
      const constraint = await client.query(
        "select 1 from pg_constraint where conname = 'application_fee_payment_check'",
      );
      expect(constraint.rows).toEqual([]);
    });
    expect(await rowsOf()).toEqual(before);

    // The fix of the row (an audited update), then the migration again.
    await withLogin(world, APP, DRIVE, (client) =>
      withTestActor(client, () =>
        client.query("update application set payment_state = 'not_required' where id = $1", [
          bad.id,
        ]),
      ),
    );
    expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({
      status: 'ok',
      drives: [
        {
          code: 'drive_a',
          applied: [
            '0012_application_fee_payment',
            '0014_draft_summary_outbox',
            '0015_application_document',
            '0016_application_hold',
            '0018_application_edit',
            '0032_admin_drive_login',
            '0039_summary_edit_count',
            '0043_application_draft_pdf',
            '0045_read_view_answers',
            '0046_read_file_records',
          ],
        },
      ],
    });
    expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({
      status: 'ok',
      drives: [{ code: 'drive_a', applied: [] }],
    });
  });
});
