// R1-84 and R1-86 the migrations 0039_summary_edit_count (central and drive): the edit count and the
// config version of an application in the candidate summary and in the payload of its outbox row.
// All values are invented test data.
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDriveDatabase, migrateAllDrives, migrateCentral } from '../src/index.js';
import { withTestActor } from './support/actor.js';
import { driveDb, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const DRIVE = driveDb('drive_a');
const MIGRATION = '0039_summary_edit_count';
const OLD_KEYS = [
  'application_id',
  'application_no',
  'application_state',
  'candidate_id',
  'changed_at',
  'current_stage',
  'deleted',
  'payment_state',
  'version',
];

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

async function filesBefore(kind: 'central' | 'drive'): Promise<string[]> {
  const dir = fileURLToPath(new URL(`../migrations/${kind}/`, import.meta.url));
  return (await readdir(dir))
    .filter((file) => file.endsWith('.sql'))
    .map((file) => file.slice(0, -'.sql'.length))
    .filter((name) => name < MIGRATION)
    .sort();
}

async function failure(promise: Promise<unknown>): Promise<{ code: unknown; constraint: unknown }> {
  const error = (await rejection(promise)) as { code?: unknown; constraint?: unknown };
  return { code: error.code, constraint: error.constraint };
}

let counter = 0;

// A submitted application (the submit columns of 0011).
async function insertApplication(client: pg.Client): Promise<string> {
  counter += 1;
  const n = String(counter).padStart(6, '0');
  const result = await client.query<{ id: string }>(
    'insert into application (application_no, name, candidate_id, state, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at) values ($1, \'Test Name\', $2, \'submitted\', 0, \'not_required\', 1, \'t_edit_2024.v1\', \'{"name":"x"}\'::jsonb, \'Kolkata\', \'{"set":"constable2024","items":["a"]}\'::jsonb, \'["name"]\'::jsonb, \'{"photo":{"textVersion":1},"signature":{"textVersion":1}}\'::jsonb, now()) returning id',
    [`TS${n}`, `cand-84-${n}`],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('no row');
  return id;
}

function asApp<T>(database: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withLogin(world, APP, database, (client) => withTestActor(client, () => fn(client)));
}

interface Outbox {
  id: number;
  version: number;
  payload: Record<string, unknown>;
}

async function outboxOf(applicationId: string): Promise<Outbox[]> {
  return withAdmin(world, DRIVE, async (client) => {
    const result = await client.query<Outbox>(
      'select id::int as id, version::int as version, payload from summary_outbox where application_id = $1 order by id',
      [applicationId],
    );
    return result.rows;
  });
}

async function applicationRow(id: string): Promise<unknown> {
  return withAdmin(world, DRIVE, async (client) => {
    const result = await client.query('select * from application where id = $1', [id]);
    return result.rows[0] as unknown;
  });
}

describe('R1-84 the central migration 0039_summary_edit_count', () => {
  it('TC-R1-84-01 the summary has edit_count and config_version; an old row has null; the checks; no new right', async () => {
    await world.stateR();
    const before = await testFolder('central', {}, undefined, {
      only: await filesBefore('central'),
    });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: before });
    await withAdmin(world, 'prb_central', (client) =>
      withTestActor(client, async () => {
        await client.query(
          "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_z', 'localhost', 5432, 'prb_drive_drive_z', 'ready')",
        );
        await client.query(
          "insert into candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, changed_at, version) values ('drive_z', 1, 'cand-1', 'TS1', 'submitted', now(), 3)",
        );
      }),
    );
    const read = () =>
      withAdmin(world, 'prb_central', async (client) => {
        const result = await client.query<Record<string, unknown>>(
          'select * from candidate_summary',
        );
        return result.rows;
      });
    const old = await read();
    await migrateCentral({ url: world.migratorUrl });
    expect(await read()).toEqual([{ ...old[0], edit_count: null, config_version: null }]);
    const setCount = (value: number) =>
      asApp('prb_central', (client) =>
        client.query('update candidate_summary set edit_count = $1', [value]),
      );
    const setVersion = (value: number) =>
      asApp('prb_central', (client) =>
        client.query('update candidate_summary set config_version = $1', [value]),
      );
    for (const count of [-1, 11]) {
      expect(await failure(setCount(count)), String(count)).toEqual({
        code: '23514',
        constraint: 'candidate_summary_edit_count_check',
      });
    }
    expect(await failure(setVersion(0))).toEqual({
      code: '23514',
      constraint: 'candidate_summary_config_version_check',
    });
    await setCount(0);
    await setCount(10);
    await setVersion(1);
    await withAdmin(world, 'prb_central', async (client) => {
      const rights = await client.query<{ right: string }>(
        "select privilege_type as right from information_schema.role_table_grants where grantee = 'prb_app' and table_name = 'candidate_summary' order by 1",
      );
      expect(rights.rows.map((row) => row.right)).toEqual(['INSERT', 'SELECT', 'UPDATE']);
      const problems = await client.query('select * from audit_trigger_problems()');
      expect(problems.rows).toEqual([]);
    });
  });
});

describe('R1-84 the drive migration 0039_summary_edit_count', () => {
  it('TC-R1-84-02 a submit, an edit, a move to a new config version and a delete give 1 payload each with the 2 values', async () => {
    await world.drives('drive_a');
    const id = await asApp(DRIVE, insertApplication);
    const last = async () => (await outboxOf(id)).at(-1);

    expect(await outboxOf(id)).toHaveLength(1);
    expect(Object.keys((await last())?.payload ?? {}).sort()).toEqual(
      [...OLD_KEYS, 'edit_count', 'config_version'].sort(),
    );
    expect(await last()).toMatchObject({
      version: 1,
      payload: { version: 1, edit_count: 0, config_version: 1, deleted: false },
    });
    await asApp(DRIVE, (client) =>
      client.query('update application set edit_count = 1 where id = $1', [id]),
    );
    expect(await last()).toMatchObject({
      version: 2,
      payload: { version: 2, edit_count: 1, config_version: 1 },
    });
    await asApp(DRIVE, (client) =>
      client.query(
        "update application set config_version = 2, rules_version = 't_edit_2024.v2' where id = $1",
        [id],
      ),
    );
    expect(await last()).toMatchObject({
      version: 3,
      payload: { version: 3, edit_count: 1, config_version: 2 },
    });
    // No summary value changes: no row.
    await asApp(DRIVE, (client) =>
      client.query('update application set extra_fields = \'{"note":"x"}\'::jsonb where id = $1', [
        id,
      ]),
    );
    expect(await outboxOf(id)).toHaveLength(3);
    await withAdmin(world, DRIVE, (client) =>
      withTestActor(client, async () => {
        // The other tables of a submit have no row of this application, except its todo rows.
        await client.query('delete from document_todo where application_id = $1', [id]);
        await client.query('delete from application where id = $1', [id]);
      }),
    );
    expect(await outboxOf(id)).toHaveLength(4);
    expect(await last()).toMatchObject({
      version: 4,
      payload: {
        version: 4,
        edit_count: 1,
        config_version: 2,
        candidate_id: null,
        deleted: true,
      },
    });
  });

  it('TC-R1-84-03 the migration adds 1 payload for each old application; an old payload stays valid', async () => {
    await world.stateC();
    const before = await testFolder('drive', {}, undefined, { only: await filesBefore('drive') });
    await createDriveDatabase(
      { code: 'drive_a' },
      { url: world.migratorUrl, migrationsDir: before },
    );
    const plain = await asApp(DRIVE, insertApplication);
    const edited = await asApp(DRIVE, insertApplication);
    await asApp(DRIVE, (client) =>
      client.query('update application set edit_count = 1 where id = $1', [edited]),
    );
    // A row of the time before the migration 0003 (summary_version 0).
    const untouched = await asApp(DRIVE, insertApplication);
    await withAdmin(world, DRIVE, async (client) => {
      await client.query("set session_replication_role = 'replica'");
      await client.query('update application set summary_version = 0 where id = $1', [untouched]);
    });
    const rows = await Promise.all([plain, edited, untouched].map(applicationRow));
    const old = await Promise.all([plain, edited, untouched].map(outboxOf));
    expect(old.map((list) => list.length)).toEqual([1, 2, 1]);

    expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({
      status: 'ok',
      drives: [
        {
          code: 'drive_a',
          applied: [
            MIGRATION,
            '0043_application_draft_pdf',
            '0045_read_view_answers',
            '0046_read_file_records',
          ],
        },
      ],
    });

    const now = await Promise.all([plain, edited, untouched].map(outboxOf));
    expect(now[2], 'version 0: no row').toEqual(old[2]);
    for (const index of [0, 1]) {
      const list = now[index] ?? [];
      const earlier = old[index] ?? [];
      expect(list.slice(0, -1)).toEqual(earlier);
      const latest = earlier.at(-1);
      expect(list.at(-1)).toEqual({
        id: expect.any(Number) as number,
        version: latest?.version,
        payload: { ...latest?.payload, edit_count: index, config_version: 1 },
      });
    }
    expect(await Promise.all([plain, edited, untouched].map(applicationRow))).toEqual(rows);
    expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({
      status: 'ok',
      drives: [{ code: 'drive_a', applied: [] }],
    });
  });

  it('TC-R1-84-14 an application that changes during the migration keeps the 2 values in its last payload', async () => {
    await world.stateC();
    const before = await testFolder('drive', {}, undefined, { only: await filesBefore('drive') });
    await createDriveDatabase(
      { code: 'drive_a' },
      { url: world.migratorUrl, migrationsDir: before },
    );
    const id = await asApp(DRIVE, insertApplication);
    // The number of sessions of the drive database that wait for a lock.
    const waiting = async (count: number) =>
      expect
        .poll(
          () =>
            withAdmin(world, DRIVE, async (client) => {
              const result = await client.query<{ n: number }>(
                'select count(distinct pid)::int as n from pg_locks where not granted and database = (select oid from pg_database where datname = current_database())',
              );
              return result.rows[0]?.n;
            }),
          { timeout: 4000, interval: 25 },
        )
        .toBe(count);

    // A reader of the outbox stops the migration at its change of that table. The edit then comes.
    const { migration, edit } = await withAdmin(world, DRIVE, async (reader) => {
      await reader.query('begin');
      await reader.query('select 1 from summary_outbox limit 1');
      const running = migrateAllDrives({ url: world.migratorUrl });
      await waiting(1);
      const change = asApp(DRIVE, (client) =>
        client.query('update application set edit_count = 1 where id = $1', [id]),
      );
      await waiting(2);
      await reader.query('commit');
      return { migration: await running, edit: await change };
    });
    expect(migration).toMatchObject({
      status: 'ok',
      drives: [
        {
          code: 'drive_a',
          applied: [
            MIGRATION,
            '0043_application_draft_pdf',
            '0045_read_view_answers',
            '0046_read_file_records',
          ],
        },
      ],
    });
    expect(edit.rowCount).toBe(1);
    expect((await outboxOf(id)).at(-1)).toMatchObject({
      version: 2,
      payload: { version: 2, edit_count: 1, config_version: 1 },
    });
  });

  it('TC-R1-84-04 the database refuses a payload with 1 of the 2 new keys or with an unknown key', async () => {
    await world.drives('drive_a');
    const base = {
      application_id: 7,
      application_no: 'TS7',
      candidate_id: 'cand-7',
      application_state: 'submitted',
      payment_state: 'not_required',
      current_stage: null,
      changed_at: '2024-04-08T00:00:00+00:00',
      version: 1,
      deleted: false,
    };
    const insert = (payload: unknown) =>
      withAdmin(world, DRIVE, (client) =>
        withTestActor(client, () =>
          client.query(
            'insert into summary_outbox (application_id, version, payload) values (7, 1, $1::jsonb)',
            [JSON.stringify(payload)],
          ),
        ),
      );
    const refused = { code: '23514', constraint: 'summary_outbox_payload_check' };
    expect(await failure(insert({ ...base, edit_count: 0 }))).toEqual(refused);
    expect(await failure(insert({ ...base, config_version: 1 }))).toEqual(refused);
    expect(await failure(insert({ ...base, edit_count: 0, config_version: 1, name: 'x' }))).toEqual(
      refused,
    );
    expect(
      await failure(insert({ ...base, edit_count: 'one', config_version: 1 })),
      'the count is a number',
    ).toEqual(refused);
    await insert(base);
    await insert({ ...base, edit_count: 0, config_version: 1 });
    await insert({ ...base, edit_count: 0, config_version: null });
  });
});
