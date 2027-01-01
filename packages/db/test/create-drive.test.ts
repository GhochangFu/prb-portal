import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDriveDatabase, migrateAllDrives, type DriveDatabase } from '../src/index.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';
import { inTestActor, withTestActor } from './support/actor.js';
import { historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { fileNames } from './support/migration-files.js';
import { insertDriveRows } from './support/registry-rows.js';
import { describeSchema } from './support/schema-description.js';

const DRIVE_DIR = fileURLToPath(new URL('../migrations/drive/', import.meta.url));
const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

function opts(): { url: string } {
  return { url: world.migratorUrl };
}

function driveFiles(): string[] {
  return fileNames(DRIVE_DIR);
}

async function databaseNames(): Promise<string[]> {
  return withAdmin(world, 'postgres', async (client) => {
    const result = await client.query<{ datname: string }>(
      'select datname from pg_database order by 1',
    );
    return result.rows.map((row) => row.datname);
  });
}

async function registryRows(): Promise<Record<string, unknown>[]> {
  return withAdmin(world, 'prb_central', async (client) => {
    const result = await client.query<Record<string, unknown>>(
      'select drive_code, host, port, database_name, state, schema_version from drive_database order by drive_code',
    );
    return result.rows;
  });
}

function codePoints(text: string): (number | undefined)[] {
  return Array.from(text, (c) => c.codePointAt(0));
}

async function describeDrive(code: string): Promise<string> {
  return withAdmin(world, `prb_drive_${code}`, describeSchema);
}

async function columnNames(client: pg.Client, table: string): Promise<string[]> {
  const result = await client.query<{ column_name: string }>(
    "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
    [table],
  );
  return result.rows.map((row) => row.column_name);
}

// An orphan drive database: it has the full schema, its history and the old row O-0001, but the
// registry has no row for it.
async function orphan(code: string): Promise<void> {
  await world.drives(code);
  await withLogin(world, APP, `prb_drive_${code}`, async (app) => {
    await withTestActor(app, () =>
      app.query("insert into application (application_no, name) values ('O-0001', 'Old')"),
    );
  });
  await withAdmin(world, 'prb_central', async (client) => {
    await withTestActor(client, () =>
      client.query('delete from drive_database where drive_code = $1', [code]),
    );
  });
}

// The privileges of a database as text (null when it has the default privileges).
async function databaseAcl(name: string): Promise<string | null> {
  return withAdmin(world, 'postgres', async (client) => {
    const result = await client.query<{ acl: string | null }>(
      'select datacl::text as acl from pg_database where datname = $1',
      [name],
    );
    return result.rows[0]?.acl ?? null;
  });
}

describe('createDriveDatabase', () => {
  it('TC-R1-02-15 creates a drive database from the standard schema', async () => {
    await world.stateC();
    const last = driveFiles().at(-1);

    const created = await createDriveDatabase({ code: 'wbp_constable_2026' }, opts());
    expect(created).toEqual({
      code: 'wbp_constable_2026',
      databaseName: 'prb_drive_wbp_constable_2026',
      state: 'ready',
      schemaVersion: last,
    });

    await withAdmin(world, 'prb_central', async (client) => {
      const database = await client.query(
        "select pg_get_userbyid(datdba) as owner, pg_encoding_to_char(encoding) as encoding, has_database_privilege('prb_app', datname, 'CONNECT') as app_connect from pg_database where datname = 'prb_drive_wbp_constable_2026'",
      );
      expect(database.rows).toEqual([{ owner: 'prb_owner', encoding: 'UTF8', app_connect: true }]);
      const registry = await client.query(
        'select drive_code, host, port, state, schema_version from drive_database',
      );
      expect(registry.rows).toEqual([
        {
          drive_code: 'wbp_constable_2026',
          host: world.host,
          port: world.port,
          state: 'ready',
          schema_version: last,
        },
      ]);
    });

    await withAdmin(world, 'prb_drive_wbp_constable_2026', async (client) => {
      const history = await historyOf(client);
      expect(history.map((row) => row.name)).toEqual(driveFiles());
      for (const row of history) {
        expect(row.applied_by).toBe('prb_migrator');
      }
      const application = await columnNames(client, 'application');
      // R1-170: each column, also the form answers (extra_fields).
      expect(application).toContain('extra_fields');
      expect(await columnNames(client, 'v_application')).toEqual(application);
    });
  });

  it('TC-R1-02-16 the application table has the typed columns and extra_fields', async () => {
    await world.drives('drive_a');
    await withAdmin(world, 'prb_drive_drive_a', async (admin) => {
      const result = await admin.query<{
        column_name: string;
        data_type: string;
        udt_name: string;
        is_nullable: string;
        column_default: string | null;
        numeric_precision: number | null;
        numeric_scale: number | null;
      }>(
        "select column_name, data_type, udt_name, is_nullable, column_default, numeric_precision, numeric_scale from information_schema.columns where table_schema = 'public' and table_name = 'application'",
      );
      const byName = new Map(result.rows.map((row) => [row.column_name, row]));
      const text = ['application_no', 'name'];
      for (const name of text) {
        expect(byName.get(name)).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
      }
      expect(byName.get('dob')).toMatchObject({ data_type: 'date' });
      for (const name of [
        'gender',
        'caste',
        'domicile_state',
        'post',
        'education_level',
        'payment_state',
      ]) {
        expect(byName.get(name)).toMatchObject({ data_type: 'text' });
      }
      for (const name of [
        'is_ex_serviceman',
        'is_civic_volunteer',
        'is_home_guard',
        'is_msp',
        'is_sports',
      ]) {
        expect(byName.get(name)).toMatchObject({ data_type: 'boolean' });
      }
      expect(byName.get('post_preferences')).toMatchObject({
        data_type: 'ARRAY',
        udt_name: '_text',
      });
      expect(byName.get('fee')).toMatchObject({
        data_type: 'numeric',
        numeric_precision: 10,
        numeric_scale: 2,
      });
      expect(byName.get('extra_fields')).toMatchObject({
        data_type: 'jsonb',
        is_nullable: 'NO',
        column_default: "'{}'::jsonb",
      });
    });

    await withLogin(world, APP, 'prb_drive_drive_a', async (app) => {
      const inserted = await withTestActor(app, () =>
        app.query(
          "insert into application (application_no, name) values ('A-0001', 'Rahim Sk') returning extra_fields",
        ),
      );
      expect(inserted.rows).toEqual([{ extra_fields: {} }]);
      expect(
        await rejection(
          withTestActor(app, () =>
            app.query("insert into application (application_no, name) values ('A-0001', 'Again')"),
          ),
        ),
      ).toMatchObject({ code: '23505' });
      expect(
        await rejection(
          withTestActor(app, () =>
            app.query(
              "insert into application (application_no, name, extra_fields) values ('A-0002', 'X', '[1]'::jsonb)",
            ),
          ),
        ),
      ).toMatchObject({ code: '23514' });
    });
  });

  it('TC-R1-02-17 2 drive databases have the same schema', async () => {
    await world.drives('drive_a', 'drive_b');
    const a = await describeDrive('drive_a');
    const b = await describeDrive('drive_b');
    expect(a).toBe(b);
    expect(a).toContain('application');
    expect(a).toContain('v_application');
  });

  it('TC-R1-02-20 refuses a drive code with SQL in it and changes nothing', async () => {
    await world.stateC();
    const before = await databaseNames();
    for (const code of ['x; drop database prb_central', 'x" owner prb_app --']) {
      const error = await rejection(createDriveDatabase({ code }, opts()));
      expect(error).toMatchObject({ name: 'InvalidDriveCodeError', code: 'invalid_drive_code' });
    }
    expect(await databaseNames()).toEqual(before);
    expect(await registryRows()).toEqual([]);
  });

  it('TC-R1-02-21 refuses a drive that exists and keeps its data', async () => {
    await world.drives('drive_a');
    await withLogin(world, APP, 'prb_drive_drive_a', async (app) => {
      await withTestActor(app, () =>
        app.query("insert into application (application_no, name) values ('A-0001', 'Rahim')"),
      );
    });
    const before = await withAdmin(world, 'prb_drive_drive_a', historyOf);

    const error = await rejection(createDriveDatabase({ code: 'drive_a' }, opts()));
    expect(error).toMatchObject({ name: 'DriveExistsError', code: 'drive_exists' });

    await withAdmin(world, 'prb_drive_drive_a', async (client) => {
      const rows = await client.query('select application_no from application');
      expect(rows.rows).toEqual([{ application_no: 'A-0001' }]);
      expect(await historyOf(client)).toEqual(before);
    });
    const registry = await registryRows();
    expect(registry.filter((row) => row.drive_code === 'drive_a')).toHaveLength(1);
  });

  it('TC-R1-02-21 refuses an orphan drive database at each call and keeps its data', async () => {
    await orphan('si26');
    const before = await withAdmin(world, 'prb_drive_si26', historyOf);

    for (let call = 0; call < 2; call += 1) {
      const error = await rejection(createDriveDatabase({ code: 'si26' }, opts()));
      expect(error).toMatchObject({ name: 'DriveExistsError', code: 'drive_exists' });
      const registry = await registryRows();
      expect(registry.filter((row) => row.drive_code === 'si26')).toEqual([]);
    }
    await withAdmin(world, 'prb_drive_si26', async (client) => {
      const rows = await client.query('select application_no from application');
      expect(rows.rows).toEqual([{ application_no: 'O-0001' }]);
      expect(await historyOf(client)).toEqual(before);
    });
  });

  it('TC-R1-02-21 a transient error on an orphan drive database does not open it to the next call', async () => {
    await orphan('si26');
    const before = await withAdmin(world, 'prb_drive_si26', historyOf);
    // The first call cannot connect to the drive database (SQLSTATE 53300): a transient error
    // after the claim and before the emptiness check.
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('alter database prb_drive_si26 connection limit 0');
    });
    const first = await rejection(createDriveDatabase({ code: 'si26' }, opts()));
    expect((first as { code?: unknown }).code).toBe('53300');
    expect((await registryRows()).filter((row) => row.drive_code === 'si26')).toEqual([]);
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('alter database prb_drive_si26 connection limit -1');
    });

    const second = await rejection(createDriveDatabase({ code: 'si26' }, opts()));
    expect(second).toMatchObject({ name: 'DriveExistsError', code: 'drive_exists' });
    expect((await registryRows()).filter((row) => row.drive_code === 'si26')).toEqual([]);
    await withAdmin(world, 'prb_drive_si26', async (client) => {
      const rows = await client.query('select application_no from application');
      expect(rows.rows).toEqual([{ application_no: 'O-0001' }]);
      expect(await historyOf(client)).toEqual(before);
    });
  });

  it('TC-R1-02-21 a refused call does not change the privileges of the database', async () => {
    await world.stateC();
    // A database that an admin made, with a table and no grants (datacl is null).
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_h owner prb_owner');
    });
    await withAdmin(world, 'prb_drive_drive_h', async (client) => {
      await client.query('create table foreign_data (id int)');
    });
    const before = await databaseAcl('prb_drive_drive_h');
    expect(before).toBeNull();

    const error = await rejection(createDriveDatabase({ code: 'drive_h' }, opts()));
    expect(error).toMatchObject({ name: 'DriveExistsError', code: 'drive_exists' });
    expect(await databaseAcl('prb_drive_drive_h')).toEqual(before);
  });

  it('TC-R1-02-22 2 requests at the same time make 1 drive', async () => {
    await world.stateC();
    const results = await Promise.allSettled([
      createDriveDatabase({ code: 'drive_x' }, opts()),
      createDriveDatabase({ code: 'drive_x' }, opts()),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(fulfilled[0]?.value.state).toBe('ready');
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ code: 'drive_exists' });
    expect((await databaseNames()).filter((name) => name === 'prb_drive_drive_x')).toHaveLength(1);
    const registry = await registryRows();
    expect(registry).toHaveLength(1);
    expect(registry[0]).toMatchObject({ drive_code: 'drive_x', state: 'ready' });
  });

  it('TC-R1-02-23 a failed creation leaves an empty database, and a retry completes it', async () => {
    await world.drives('drive_a');
    const dir = await testFolder('drive', { '9101_test_fail': 'select 1/0' });

    const error = await rejection(
      createDriveDatabase({ code: 'drive_f' }, { ...opts(), migrationsDir: dir }),
    );
    expect(error).toMatchObject({
      name: 'DriveCreationError',
      code: 'drive_migration_failed',
      migration: '9101_test_fail',
    });
    const failed = (await registryRows()).find((row) => row.drive_code === 'drive_f');
    expect(failed?.state).toBe('failed');
    await withAdmin(world, 'prb_drive_drive_f', async (client) => {
      const tables = await client.query(
        "select tablename from pg_tables where schemaname = 'public'",
      );
      expect(tables.rows).toEqual([]);
    });

    const created = await createDriveDatabase({ code: 'drive_f' }, opts());
    expect(created.state).toBe('ready');
    expect((await databaseNames()).filter((name) => name === 'prb_drive_drive_f')).toHaveLength(1);
    expect(await describeDrive('drive_f')).toBe(await describeDrive('drive_a'));
  });

  // The schema of the drive committed, but the write of 'ready' in the central database failed.
  async function markFailed(code: string): Promise<void> {
    await withAdmin(world, 'prb_central', async (client) => {
      await client.query(
        "update drive_database set state = 'failed', schema_version = null where drive_code = $1",
        [code],
      );
    });
  }

  it('TC-R1-02-23 a retry completes a drive whose schema committed but whose ready write failed', async () => {
    await world.drives('drive_a');
    await withLogin(world, APP, 'prb_drive_drive_a', async (app) => {
      await withTestActor(app, () =>
        app.query("insert into application (application_no, name) values ('A-0001', 'Rahim')"),
      );
    });
    const before = await withAdmin(world, 'prb_drive_drive_a', historyOf);
    await markFailed('drive_a');

    const created = await createDriveDatabase({ code: 'drive_a' }, opts());
    expect(created).toEqual({
      code: 'drive_a',
      databaseName: 'prb_drive_drive_a',
      state: 'ready',
      schemaVersion: driveFiles().at(-1),
    });
    const row = (await registryRows()).find((r) => r.drive_code === 'drive_a');
    expect(row).toMatchObject({ state: 'ready', schema_version: driveFiles().at(-1) });
    await withAdmin(world, 'prb_drive_drive_a', async (client) => {
      const rows = await client.query('select application_no from application');
      expect(rows.rows).toEqual([{ application_no: 'A-0001' }]);
      expect(await historyOf(client)).toEqual(before);
    });

    expect(await migrateAllDrives(opts())).toEqual({
      status: 'ok',
      drives: [{ code: 'drive_a', applied: [] }],
      skipped: [],
    });
  });

  it('TC-R1-02-23 a retry applies only the pending files of a drive that has its history', async () => {
    await world.drives('drive_a');
    await markFailed('drive_a');
    const dir = await testFolder('drive', {
      '9102_test_retry': 'create table retry_probe (id int)',
    });

    const created = await createDriveDatabase(
      { code: 'drive_a' },
      { ...opts(), migrationsDir: dir },
    );
    expect(created).toMatchObject({ state: 'ready', schemaVersion: '9102_test_retry' });
    const history = await withAdmin(world, 'prb_drive_drive_a', historyOf);
    expect(history.map((r) => r.name)).toEqual([...driveFiles(), '9102_test_retry']);
    const row = (await registryRows()).find((r) => r.drive_code === 'drive_a');
    expect(row).toMatchObject({ state: 'ready', schema_version: '9102_test_retry' });
  });

  it('TC-R1-02-23 a failed write of the failed state does not hide the cause', async () => {
    await world.stateC();
    await withAdmin(world, 'prb_central', async (client) => {
      await client.query(
        "create function block_failed() returns trigger language plpgsql as $$ begin if new.state = 'failed' then raise exception 'test: state write blocked'; end if; return new; end $$",
      );
      await client.query(
        'create trigger block_failed before update on drive_database for each row execute function block_failed()',
      );
    });
    const dir = await testFolder('drive', { '9101_test_fail': 'select 1/0' });

    const error = await rejection(
      createDriveDatabase({ code: 'drive_f' }, { ...opts(), migrationsDir: dir }),
    );
    expect(error).toMatchObject({
      name: 'DriveCreationError',
      code: 'drive_migration_failed',
      migration: '9101_test_fail',
    });
  });

  it('TC-R1-02-23 a central failure of the ready write is thrown, not reported as the drive', async () => {
    await world.stateC();
    // Only the central write of 'ready' fails, with a connection error (SQLSTATE 08006).
    await withAdmin(world, 'prb_central', async (client) => {
      await client.query(
        "create function block_ready() returns trigger language plpgsql as $$ begin if new.state = 'ready' then raise exception 'test: central down' using errcode = '08006'; end if; return new; end $$",
      );
      await client.query(
        'create trigger block_ready before update on drive_database for each row execute function block_ready()',
      );
    });

    const error = await rejection(createDriveDatabase({ code: 'drive_r' }, opts()));
    expect(error).toBeInstanceOf(Error);
    expect((error as { name?: unknown }).name).not.toBe('DriveUnavailableError');
    expect((error as { code?: unknown }).code).toBe('08006');
    const row = (await registryRows()).find((r) => r.drive_code === 'drive_r');
    expect(row?.state).toBe('failed');
    const history = await withAdmin(world, 'prb_drive_drive_r', historyOf);
    expect(history.map((r) => r.name)).toEqual(driveFiles());
  });

  it('TC-R1-02-23 a retry refuses a database with tables but no migration history', async () => {
    await world.stateC();
    await insertDriveRows(world, [['drive_g', 'failed']]);
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_g owner prb_owner');
    });
    await withAdmin(world, 'prb_drive_drive_g', async (client) => {
      await client.query('create table foreign_data (id int)');
      await client.query('insert into foreign_data values (1)');
    });

    const error = await rejection(createDriveDatabase({ code: 'drive_g' }, opts()));
    expect(error).toMatchObject({ name: 'DriveExistsError', code: 'drive_exists' });
    await withAdmin(world, 'prb_drive_drive_g', async (client) => {
      const tables = await client.query<{ tablename: string }>(
        "select tablename from pg_tables where schemaname = 'public' order by 1",
      );
      expect(tables.rows).toEqual([{ tablename: 'foreign_data' }]);
    });
    const row = (await registryRows()).find((r) => r.drive_code === 'drive_g');
    expect(row?.state).toBe('failed');
  });

  it('TC-R1-02-24 keeps Bengali text and spelling variants without change', async () => {
    await world.drives('drive_a');
    const names = ['রহিম শেখ', 'শেখ রহমান', 'Sk.  Rahaman ', 'Shaikh Rahman'];
    await withLogin(world, APP, 'prb_drive_drive_a', async (app) => {
      for (const [index, name] of names.entries()) {
        const extra = index === 0 ? { father_name: 'করিম শেখ' } : {};
        await withTestActor(app, () =>
          app.query(
            'insert into application (application_no, name, extra_fields) values ($1, $2, $3)',
            [`B-000${String(index)}`, name, JSON.stringify(extra)],
          ),
        );
      }
      const encoding = await app.query(
        "select pg_encoding_to_char(encoding) as encoding from pg_database where datname = 'prb_drive_drive_a'",
      );
      expect(encoding.rows).toEqual([{ encoding: 'UTF8' }]);

      for (const [index, name] of names.entries()) {
        const read = await app.query<{ name: string; extra_fields: { father_name?: string } }>(
          'select name, extra_fields from application where application_no = $1',
          [`B-000${String(index)}`],
        );
        const row = read.rows[0];
        expect(row?.name).toBe(name);
        expect(codePoints(row?.name ?? '')).toEqual(codePoints(name));
        if (index === 0) expect(row?.extra_fields.father_name).toBe('করিম শেখ');
      }
      const count = await app.query<{ n: number }>(
        'select count(*)::int as n from application where name = $1',
        ['রহিম শেখ'],
      );
      expect(count.rows).toEqual([{ n: 1 }]);
    });
  });

  it('TC-R1-02-16 the declared type of dob is the runtime type', async () => {
    await world.drives('drive_a');
    const pool = new pg.Pool({
      connectionString: world.urlFor('prb_app', APP_PASSWORD, 'prb_drive_drive_a'),
      max: 1,
    });
    const db = new Kysely<DriveDatabase>({ dialect: new PostgresDialect({ pool }) });
    try {
      await inTestActor(db, (trx) =>
        trx
          .insertInto('application')
          .values({ application_no: 'D-0001', name: 'Rahim', dob: '2000-01-31' })
          .execute(),
      );
      const row = await db
        .selectFrom('application')
        .select(['dob', 'fee', 'id'])
        .where('application_no', '=', 'D-0001')
        .executeTakeFirstOrThrow();
      // The type of `dob` is a Date or null: this line does not compile with `string`.
      const dob: Date | null = row.dob;
      expect(dob).toBeInstanceOf(Date);
      expect(dob?.getFullYear()).toBe(2000);
      expect(typeof row.id).toBe('string');
      expect(row.fee).toBeNull();
    } finally {
      await db.destroy();
    }
  });

  it('TC-R1-02-26 refuses the application login', async () => {
    await world.stateC();
    const before = await databaseNames();
    const error = await rejection(createDriveDatabase({ code: 'drive_p' }, { url: world.appUrl }));
    expect(error).toMatchObject({ code: 'not_migration_login' });
    expect(await databaseNames()).toEqual(before);
    expect(await registryRows()).toEqual([]);
  });

  it('TC-R1-02-27 the drive list has no column for a user or a password', async () => {
    await world.stateC();
    await withLogin(world, MIGRATOR, 'prb_central', async (migrator) => {
      const columns = await columnNames(migrator, 'drive_database');
      expect([...columns].sort()).toEqual([
        'created_at',
        'database_name',
        'drive_code',
        'host',
        'port',
        'schema_version',
        'state',
      ]);
      for (const databaseName of [
        'Server=x;User Id=sa;Password=p',
        'postgres://u:p@h/prb_drive_y',
      ]) {
        const insert = migrator.query(
          "insert into drive_database (drive_code, host, port, database_name, state) values ('y', 'h', 5432, $1, 'ready')",
          [databaseName],
        );
        expect(await rejection(insert)).toMatchObject({ code: '23514' });
      }
    });
  });
});
