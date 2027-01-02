// R1-22 drive migration 0018_application_edit (planner decisions P7, P18, P19 and P20 of the item
// plan): the edit count of an application, the table application_edit (1 row for each saved
// edit), the edit number of a document and of a message, the todo rows of an edit and the
// summary version of an edit. @prb/db cannot use @prb/test-world: the world of this package gives
// the states. All values are invented test data.
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_LOGIN_DRIVE_MIGRATION } from '../src/audit-triggers.js';
import { createDriveDatabase, migrateAllDrives } from '../src/index.js';
import { withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const DRIVE = driveDb('drive_a');
const MIGRATION = '0018_application_edit';
// R1-84: the last drive file.
const SUMMARY_COUNT = '0039_summary_edit_count';
const DRAFT_PDF = '0043_application_draft_pdf';
const READ_VIEW = '0045_read_view_answers';
const READ_FILES = '0046_read_file_records';
const DRIVE_DIR = fileURLToPath(new URL('../migrations/drive/', import.meta.url));

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
});

afterAll(async () => {
  await world.stop();
});

// The names (without .sql) of the drive files before the given file.
async function filesBefore(migration: string): Promise<string[]> {
  return (await readdir(DRIVE_DIR))
    .filter((file) => file.endsWith('.sql'))
    .map((file) => file.slice(0, -'.sql'.length))
    .filter((name) => name < migration)
    .sort();
}

// The SQLSTATE and the constraint name of a rejected query.
async function failure(promise: Promise<unknown>): Promise<{ code: unknown; constraint: unknown }> {
  const error = await rejection(promise);
  const record = (typeof error === 'object' && error !== null ? error : {}) as Record<
    string,
    unknown
  >;
  return { code: record.code, constraint: record.constraint };
}

let counter = 0;

// Inserts a submitted application (the submit columns of 0011, the fee pair of 0012).
async function insertApplication(
  client: pg.Client,
  paymentState: 'pending' | 'not_required' = 'not_required',
): Promise<string> {
  counter += 1;
  const n = String(counter).padStart(6, '0');
  const result = await client.query<{ id: string }>(
    'insert into application (application_no, name, candidate_id, state, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at) values ($1, \'Test Name\', $2, \'submitted\', $3::numeric, $4, 1, \'t_edit_2024.v1\', \'{"name":"x"}\'::jsonb, \'Kolkata\', \'{"set":"constable2024","items":["a"]}\'::jsonb, \'["name"]\'::jsonb, \'{"photo":{"textVersion":1},"signature":{"textVersion":1}}\'::jsonb, now()) returning id',
    [`TE${n}`, `cand-22-${n}`, paymentState === 'not_required' ? '0' : '170.00', paymentState],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('no row');
  return id;
}

// As insertApplication, as prb_app with the test actor.
function newApplication(paymentState: 'pending' | 'not_required' = 'not_required') {
  return withLogin(world, APP, DRIVE, (client) =>
    withTestActor(client, () => insertApplication(client, paymentState)),
  );
}

interface Edit {
  applicationId: string;
  editNo: number;
  fromVersion: number;
  toVersion: number;
}

function insertEdit(client: pg.Client, e: Edit): Promise<unknown> {
  return client.query(
    "insert into application_edit (application_id, edit_no, from_version, to_version, config_version, old_values, new_values, edited_by, edited_at) values ($1, $2, $3, $4, 1, '{\"service_years\":3}'::jsonb, '{\"service_years\":5}'::jsonb, 'cand-22-x', now())",
    [e.applicationId, e.editNo, e.fromVersion, e.toVersion],
  );
}

let documentCounter = 0;

// A unique key part of 26 characters of the set a-z, 2-7 for the counter n.
function id26(n: number): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz234567';
  const a = letters.charAt(Math.floor(n / 32) % 32);
  const b = letters.charAt(n % 32);
  return `${a}${b}`.repeat(13);
}

function insertDocument(
  client: pg.Client,
  applicationId: string,
  editNo: number,
): Promise<unknown> {
  documentCounter += 1;
  return client.query(
    "insert into application_document (application_id, kind, source_digest, template_code, template_version, language, object_key, size_bytes, sha256, made_at, edit_no) values ($1, 'application_pdf', $2, 'application_pdf_standard', 1, 'en', $3, 1000, $4, now(), $5)",
    [
      applicationId,
      (1000 + documentCounter).toString(16).padStart(64, '0'),
      `documents/drive_a/${id26(200 + documentCounter)}`,
      'B'.repeat(43) + '=',
      editNo,
    ],
  );
}

function insertMessage(
  client: pg.Client,
  applicationId: string,
  kind: string,
  editNo: number,
  channel: 'sms' | 'email',
): Promise<unknown> {
  return client.query(
    "insert into application_message (application_id, kind, channel, state, job_id, template_code, queued_at, edit_no) values ($1, $2, $3, 'skipped', null, 'application_edited_sms_en', now(), $4)",
    [applicationId, kind, channel, editNo],
  );
}

// The todo kinds of 1 application.
async function todoOf(id: string): Promise<string[]> {
  return withAdmin(world, DRIVE, async (client) => {
    const result = await client.query<{ kind: string }>(
      'select kind from document_todo where application_id = $1 order by kind',
      [id],
    );
    return result.rows.map((r) => r.kind);
  });
}

// As prb_app with the test actor.
function asApp<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withLogin(world, APP, DRIVE, (client) => withTestActor(client, () => fn(client)));
}

// An application with its first PDF row and its 2 confirmation rows: no todo row is left.
async function doneApplication(): Promise<string> {
  const id = await newApplication();
  await asApp(async (client) => {
    await insertDocument(client, id, 0);
    await insertMessage(client, id, 'confirmation', 0, 'sms');
    await insertMessage(client, id, 'confirmation', 0, 'email');
  });
  expect(await todoOf(id)).toEqual([]);
  return id;
}

describe('R1-22 the drive migration 0018_application_edit', () => {
  it('R1-22 P7 a the migration on a database at 0016 gives edit_count 0 to an old row; 11 is refused', async () => {
    await world.stateC();
    const before = await testFolder('drive', {}, undefined, { only: await filesBefore(MIGRATION) });
    await createDriveDatabase(
      { code: 'drive_a' },
      { url: world.migratorUrl, migrationsDir: before },
    );
    const old = await newApplication();
    // The runner accepts the gap of the reserved number 0017 (as the gap of 0013).
    expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({
      status: 'ok',
      drives: [
        {
          code: 'drive_a',
          applied: [
            MIGRATION,
            ADMIN_LOGIN_DRIVE_MIGRATION,
            SUMMARY_COUNT,
            DRAFT_PDF,
            READ_VIEW,
            READ_FILES,
          ],
        },
      ],
    });
    await withAdmin(world, DRIVE, async (client) => {
      const row = await client.query<{ edit_count: number }>(
        'select edit_count from application where id = $1',
        [old],
      );
      expect(row.rows).toEqual([{ edit_count: 0 }]);
      const names = (await historyOf(client)).map((r) => r.name);
      expect(names.slice(-6)).toEqual([
        MIGRATION,
        ADMIN_LOGIN_DRIVE_MIGRATION,
        SUMMARY_COUNT,
        DRAFT_PDF,
        READ_VIEW,
        READ_FILES,
      ]);
    });
    const tooMany = asApp((client) =>
      client.query('update application set edit_count = 11 where id = $1', [old]),
    );
    expect(await failure(tooMany)).toEqual({
      code: '23514',
      constraint: 'application_edit_count_check',
    });
    expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({
      status: 'ok',
      drives: [{ code: 'drive_a', applied: [] }],
    });
  });

  it('R1-22 P7 b prb_app can select and insert an edit row only; the checks and the unique key', async () => {
    await world.drives('drive_a');
    await withAdmin(world, DRIVE, async (client) => {
      for (const [privilege, expected] of [
        ['SELECT', true],
        ['INSERT', true],
        ['UPDATE', false],
        ['DELETE', false],
        ['TRUNCATE', false],
      ] as const) {
        const result = await client.query<{ has: boolean }>(
          'select has_table_privilege($1, $2, $3) as has',
          ['prb_app', 'public.application_edit', privilege],
        );
        expect(result.rows[0]?.has, privilege).toBe(expected);
      }
      const problems = await client.query('select * from audit_trigger_problems()');
      expect(problems.rows).toEqual([]);
      const triggers = await client.query<{ name: string }>(
        "select tgname::text as name from pg_trigger where tgrelid = 'public.application_edit'::regclass and not tgisinternal order by tgname",
      );
      expect(triggers.rows.map((r) => r.name)).toEqual([
        'audit_delete_guard',
        'audit_row',
        'audit_truncate',
      ]);
    });
    const id = await newApplication();
    const edit = { applicationId: id, editNo: 1, fromVersion: 1, toVersion: 2 };
    await asApp((client) => insertEdit(client, edit));
    expect(
      await failure(asApp((client) => insertEdit(client, edit))),
      'same edit_no',
    ).toMatchObject({ code: '23505' });
    expect(
      await failure(asApp((client) => insertEdit(client, { ...edit, editNo: 2, toVersion: 4 }))),
      'to_version not from_version + 1',
    ).toMatchObject({ code: '23514' });
    expect(
      await failure(asApp((client) => insertEdit(client, { ...edit, editNo: 2, fromVersion: 1 }))),
      'from_version not edit_no',
    ).toMatchObject({ code: '23514' });
    expect(
      await failure(
        asApp((client) =>
          insertEdit(client, { ...edit, editNo: 11, fromVersion: 11, toVersion: 12 }),
        ),
      ),
      'edit_no 11',
    ).toMatchObject({ code: '23514' });
    const update = asApp((client) => client.query("update application_edit set edited_by = 'x'"));
    expect(await failure(update)).toMatchObject({ code: '42501' });
    const remove = asApp((client) => client.query('delete from application_edit'));
    expect(await failure(remove)).toMatchObject({ code: '42501' });
    // The audit row of the insert holds the old and the new values (the audit log is the place
    // of the values, design §14).
    await withAdmin(world, DRIVE, async (client) => {
      const audit = await client.query<{ row: Record<string, unknown> }>(
        "select new_row as row from audit_change where table_name = 'application_edit' and operation = 'INSERT'",
      );
      expect(audit.rows).toHaveLength(1);
      expect(audit.rows[0]?.row).toMatchObject({
        old_values: { service_years: 3 },
        new_values: { service_years: 5 },
      });
    });
  });

  it('R1-22 P20 an edit raises the summary version and adds 1 outbox row; a change of extra_fields adds none', async () => {
    const id = await newApplication();
    const state = () =>
      withAdmin(world, DRIVE, async (client) => {
        const result = await client.query<{ version: string; outbox: number }>(
          'select a.summary_version::text as version, (select count(*) from summary_outbox o where o.application_id = a.id)::int as outbox from application a where a.id = $1',
          [id],
        );
        return result.rows[0];
      });
    const start = await state();
    await asApp((client) =>
      client.query('update application set edit_count = edit_count + 1 where id = $1', [id]),
    );
    expect(await state()).toEqual({
      version: String(Number(start?.version) + 1),
      outbox: (start?.outbox ?? 0) + 1,
    });
    const afterEdit = await state();
    await asApp((client) =>
      client.query('update application set extra_fields = \'{"note":"x"}\'::jsonb where id = $1', [
        id,
      ]),
    );
    expect(await state()).toEqual(afterEdit);
  });

  it('R1-22 P18 a an edit adds the todo rows application_pdf and edit_notice; only the PDF of the edit removes the PDF row', async () => {
    const id = await doneApplication();
    await asApp((client) =>
      client.query('update application set edit_count = 1 where id = $1', [id]),
    );
    expect(await todoOf(id)).toEqual(['application_pdf', 'edit_notice']);
    await asApp((client) => insertDocument(client, id, 0));
    expect(await todoOf(id), 'a PDF of edit 0 keeps the row').toEqual([
      'application_pdf',
      'edit_notice',
    ]);
    await asApp((client) => insertDocument(client, id, 1));
    expect(await todoOf(id)).toEqual(['edit_notice']);
    const badNo = asApp((client) => insertDocument(client, id, 11));
    expect(await failure(badNo)).toMatchObject({ code: '23514' });
  });

  it('R1-22 P18 b a PDF job of edit 1 that ends during edit 2 keeps the PDF row of edit 2', async () => {
    const id = await doneApplication();
    await asApp((client) =>
      client.query('update application set edit_count = 1 where id = $1', [id]),
    );
    expect(await todoOf(id)).toContain('application_pdf');
    const edit = await world.as(APP.user, APP.password, DRIVE);
    const job = await world.as(APP.user, APP.password, DRIVE);
    try {
      // Edit 2 is open (not committed) when the job of edit 1 inserts its PDF row.
      await edit.query('begin');
      await edit.query(
        "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true)",
      );
      await edit.query('update application set edit_count = 2 where id = $1', [id]);
      const jobPid = (await job.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]
        ?.pid;
      const inserted = withTestActor(job, () => insertDocument(job, id, 1));
      // Wait until the job waits for the lock of the application row.
      await withAdmin(world, DRIVE, async (client) => {
        for (let i = 0; i < 100; i += 1) {
          const waiting = await client.query(
            "select 1 from pg_stat_activity where pid = $1 and wait_event_type = 'Lock'",
            [jobPid],
          );
          if (waiting.rows.length > 0) return;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw new Error('the job does not wait for the edit');
      });
      await edit.query('commit');
      await inserted;
    } finally {
      await edit.end();
      await job.end();
    }
    expect(await todoOf(id)).toEqual(['application_pdf', 'edit_notice']);
  });

  it('R1-22 P19 a 2 edit messages of the current edit remove the edit_notice row; the keys and the checks', async () => {
    const id = await doneApplication();
    await asApp((client) =>
      client.query('update application set edit_count = 1 where id = $1', [id]),
    );
    await asApp((client) => insertMessage(client, id, 'edit', 1, 'sms'));
    expect(await todoOf(id)).toContain('edit_notice');
    await asApp((client) => insertMessage(client, id, 'edit', 1, 'email'));
    expect(await todoOf(id)).not.toContain('edit_notice');
    expect(
      await failure(asApp((client) => insertMessage(client, id, 'edit', 1, 'sms'))),
      'the same application, kind, edit and channel',
    ).toEqual({ code: '23505', constraint: 'application_message_edit_channel_key' });
    await asApp((client) => insertMessage(client, id, 'edit', 2, 'sms'));
    expect(
      await failure(asApp((client) => insertMessage(client, id, 'confirmation', 1, 'sms'))),
      'a confirmation with an edit number',
    ).toMatchObject({ code: '23514' });
    expect(
      await failure(asApp((client) => insertMessage(client, id, 'edit', 0, 'email'))),
      'an edit message with edit number 0',
    ).toMatchObject({ code: '23514' });
    // The edit adds no confirmation row (the application has its 2 confirmation rows).
    expect(await todoOf(id)).not.toContain('confirmation');
  });

  it('TC-R1-22-41 (direct update) a fee 0 with the payment state pending is refused', async () => {
    const id = await newApplication('pending');
    const toZero = asApp((client) =>
      client.query('update application set fee = 0 where id = $1', [id]),
    );
    expect(await failure(toZero)).toEqual({
      code: '23514',
      constraint: 'application_fee_payment_check',
    });
  });

  it('TC-R1-22-46 (rights) prb_app cannot update or delete a document row', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      for (const privilege of ['UPDATE', 'DELETE', 'TRUNCATE']) {
        const result = await client.query<{ has: boolean }>(
          'select has_table_privilege($1, $2, $3) as has',
          ['prb_app', 'public.application_document', privilege],
        );
        expect(result.rows[0]?.has, privilege).toBe(false);
      }
    });
  });

  it('TC-R1-22-88 (migration) the new drive file is 0018_application_edit, the last file before R1-117, and the only file of the edit', async () => {
    const files = (await readdir(DRIVE_DIR)).filter((file) => file.endsWith('.sql')).sort();
    expect(files.slice(-6)).toEqual(
      [MIGRATION, ADMIN_LOGIN_DRIVE_MIGRATION, SUMMARY_COUNT, DRAFT_PDF, READ_VIEW, READ_FILES].map(
        (name) => `${name}.sql`,
      ),
    );
    expect(files.filter((file) => file.startsWith('0018_'))).toEqual([`${MIGRATION}.sql`]);
    // The number 0017 is reserved for R1-76: no file of this item takes it.
    expect(files.filter((file) => file.startsWith('0017_') && file.includes('edit'))).toEqual([]);
  });
});
