import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDriveColumn,
  DriveColumnError,
  migrateAllDrives,
  refreshFlatViews,
} from '../src/index.js';
import { withTestActor } from './support/actor.js';
import { driveDb, withAdmin, withLogin, withMigratorDefault } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { insertDriveRows } from './support/registry-rows.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

const APP_LOGIN = { user: 'prb_app', password: APP_PASSWORD };

function m(): { url: string } {
  return { url: world.migratorUrl };
}

interface ColumnInfo {
  column_name: string;
  data_type: string;
}

async function columnsOf(code: string): Promise<ColumnInfo[]> {
  return withAdmin(world, driveDb(code), async (client) => {
    const result = await client.query<ColumnInfo>(
      "select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = 'application' order by ordinal_position",
    );
    return result.rows;
  });
}

// Two drives, a row in drive_a, the column x_height_cm in drive_a, and the value 170 set by prb_app.
async function state67(): Promise<number | null> {
  await world.drives('drive_a', 'drive_b');
  await withAdmin(world, driveDb('drive_a'), async (client) => {
    await client.query(
      "insert into application (application_no, name) values ('A-0001', 'Rahim Sk')",
    );
  });
  await addDriveColumn('drive_a', 'x_height_cm', 'integer', m());
  return withLogin(world, APP_LOGIN, driveDb('drive_a'), async (client) => {
    const result = await withTestActor(client, () =>
      client.query("update application set x_height_cm = 170 where application_no = 'A-0001'"),
    );
    return result.rowCount;
  });
}

describe('addDriveColumn', () => {
  it('TC-R1-02-67 adds a typed column to one drive only', async () => {
    expect(await state67()).toBe(1);
    const a = await columnsOf('drive_a');
    expect(a.filter((c) => c.column_name === 'x_height_cm')).toEqual([
      { column_name: 'x_height_cm', data_type: 'integer' },
    ]);
    const b = await columnsOf('drive_b');
    expect(b.map((c) => c.column_name)).not.toContain('x_height_cm');
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      const view = await client.query<{ x_height_cm: number }>(
        "select x_height_cm from v_application where application_no = 'A-0001'",
      );
      expect(view.rows).toEqual([{ x_height_cm: 170 }]);
      const record = await client.query<{
        column_name: string;
        data_type: string;
        added_by: string;
      }>('select column_name, data_type, added_by from drive_column');
      expect(record.rows).toEqual([
        { column_name: 'x_height_cm', data_type: 'integer', added_by: 'prb_migrator' },
      ]);
    });
  });

  it('TC-R1-02-67 turns a view key into a typed column of the same name', async () => {
    await world.drives('drive_a');
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      await client.query(
        "insert into application (application_no, name, extra_fields) values ('A-0001', 'Rahim Sk', '{\"x_height_cm\": \"150\"}'::jsonb)",
      );
    });
    await refreshFlatViews('drive_a', ['x_height_cm'], m());
    await addDriveColumn('drive_a', 'x_height_cm', 'integer', m());
    await withLogin(world, APP_LOGIN, driveDb('drive_a'), async (client) => {
      await withTestActor(client, () =>
        client.query("update application set x_height_cm = 170 where application_no = 'A-0001'"),
      );
    });
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      const view = await client.query<{ x_height_cm: number }>(
        'select x_height_cm from v_application',
      );
      expect(view.rows).toEqual([{ x_height_cm: 170 }]);
      const columns = await client.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_name = 'v_application' and column_name = 'x_height_cm'",
      );
      expect(columns.rows).toHaveLength(1);
      const record = await client.query<{ column_name: string }>(
        'select column_name from drive_column',
      );
      expect(record.rows).toEqual([{ column_name: 'x_height_cm' }]);
    });
  });

  it('TC-R1-02-67 keeps the value of a key that becomes a typed column', async () => {
    await world.drives('drive_a');
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      await client.query(
        "insert into application (application_no, name, extra_fields) values ('A-0001', 'Rahim Sk', '{\"x_height_cm\": \"170\"}'::jsonb)",
      );
    });
    await refreshFlatViews('drive_a', ['x_height_cm'], m());
    await addDriveColumn('drive_a', 'x_height_cm', 'integer', m());
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      const view = await client.query<{ x_height_cm: number }>(
        "select x_height_cm from v_application where application_no = 'A-0001'",
      );
      expect(view.rows).toEqual([{ x_height_cm: 170 }]);
      const table = await client.query<{ x_height_cm: number; key: string }>(
        "select x_height_cm, extra_fields ->> 'x_height_cm' as key from application where application_no = 'A-0001'",
      );
      expect(table.rows).toEqual([{ x_height_cm: 170, key: '170' }]);
    });
  });

  it('TC-R1-02-67 a key value that cannot be cast stops the call and changes nothing', async () => {
    await world.drives('drive_a');
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      await client.query(
        "insert into application (application_no, name, extra_fields) values ('A-0001', 'Rahim Sk', '{\"x_height_cm\": \"abc\"}'::jsonb)",
      );
    });
    await refreshFlatViews('drive_a', ['x_height_cm'], m());
    const before = await columnsOf('drive_a');

    const error = await rejection(addDriveColumn('drive_a', 'x_height_cm', 'integer', m()));
    expect((error as { code?: unknown }).code).toBe('22P02');
    expect(await columnsOf('drive_a')).toEqual(before);
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      const record = await client.query('select column_name from drive_column');
      expect(record.rows).toEqual([]);
      const view = await client.query<{ x_height_cm: string }>(
        "select x_height_cm from v_application where application_no = 'A-0001'",
      );
      expect(view.rows).toEqual([{ x_height_cm: 'abc' }]);
    });
  });

  it('TC-R1-02-67 the cast of a date key does not change with the DateStyle of the role', async () => {
    await world.drives('drive_a');
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      await client.query(
        "insert into application (application_no, name, extra_fields) values ('A-0001', 'Rahim Sk', '{\"x_birth_date\": \"05/08/2000\"}'::jsonb)",
      );
    });
    await refreshFlatViews('drive_a', ['x_birth_date'], m());
    const before = await columnsOf('drive_a');
    // The cast reads dates as 'ISO, YMD', which refuses 05/08/2000 (22008). With the role
    // DateStyle 'ISO, DMY' the value would be read as 2000-08-05, with 'ISO, MDY' as 2000-05-08.
    const error = await withMigratorDefault(world, 'datestyle ISO, DMY', () =>
      rejection(addDriveColumn('drive_a', 'x_birth_date', 'date', m())),
    );
    expect((error as { code?: unknown }).code).toBe('22008');
    expect(await columnsOf('drive_a')).toEqual(before);
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      const record = await client.query('select column_name from drive_column');
      expect(record.rows).toEqual([]);
    });
  });

  it('TC-R1-02-68 refuses a bad name, a bad type, a column that exists and the application login', async () => {
    await state67();
    const before = await columnsOf('drive_a');
    const bad: [string, string][] = [
      ['height_cm', 'integer'],
      ['x_Height', 'integer'],
      ['x_height cm', 'integer'],
      ['x_' + 'a'.repeat(62), 'integer'],
      ['x_weight_kg', 'text; drop table application'],
      ['x_weight_kg', 'json'],
    ];
    for (const [name, type] of bad) {
      const error = await rejection(addDriveColumn('drive_a', name, type, m()));
      expect(error).toBeInstanceOf(DriveColumnError);
      expect((error as DriveColumnError).code).toBe('invalid_drive_column');
    }
    const exists = await rejection(addDriveColumn('drive_a', 'x_height_cm', 'integer', m()));
    expect(exists).toBeInstanceOf(DriveColumnError);
    expect((exists as DriveColumnError).code).toBe('drive_column_exists');
    const login = await rejection(
      addDriveColumn('drive_a', 'x_weight_kg', 'integer', { url: world.appUrl }),
    );
    expect((login as { code?: string }).code).toBe('not_migration_login');
    expect(await columnsOf('drive_a')).toEqual(before);
  });

  it('TC-R1-02-68 refuses a drive that is not in the registry and a drive that is not ready', async () => {
    await world.drives('drive_a');
    await insertDriveRows(world, [['drive_c1', 'creating']]);
    const unknown = await rejection(addDriveColumn('no_such_drive', 'x_height_cm', 'integer', m()));
    expect((unknown as { code?: string }).code).toBe('drive_not_found');
    const creating = await rejection(addDriveColumn('drive_c1', 'x_height_cm', 'integer', m()));
    expect((creating as { code?: string }).code).toBe('drive_not_ready');
  });

  it('TC-R1-02-46 a migration to all drives keeps the column of one drive', async () => {
    await state67();
    const dir = await testFolder('drive', {
      '9201_test_add_probe': 'alter table application add column probe text',
    });
    const result = await migrateAllDrives({ ...m(), migrationsDir: dir });
    expect(result.status).toBe('ok');
    const a = (await columnsOf('drive_a')).map((c) => c.column_name);
    expect(a).toContain('x_height_cm');
    expect(a).toContain('probe');
    await withAdmin(world, driveDb('drive_a'), async (client) => {
      const rows = await client.query<{ x_height_cm: number }>(
        "select x_height_cm from application where application_no = 'A-0001'",
      );
      expect(rows.rows).toEqual([{ x_height_cm: 170 }]);
    });
    const b = (await columnsOf('drive_b')).map((c) => c.column_name);
    expect(b).toContain('probe');
    expect(b).not.toContain('x_height_cm');
  });
});
