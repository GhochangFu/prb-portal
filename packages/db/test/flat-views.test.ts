import { sql } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, parseConnectionUrl } from '../src/connection.js';
import {
  createDriveDatabase,
  FlatViewError,
  migrateAllDrives,
  migrateCentral,
  refreshFlatViews,
} from '../src/index.js';
import { driveDb, withAdmin, withLogin } from './support/clients.js';
import { rejection, sqlState } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { createLogin } from './support/sql.js';
import {
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  SQL_USER_1,
  startWorld,
  type World,
} from './support/world.js';

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

const SQL_USER = SQL_USER_1;

function v(): { url: string } {
  return { url: world.migratorUrl };
}

interface ViewColumn {
  column_name: string;
  data_type: string;
}

async function columnsOf(code: string, table: string): Promise<ViewColumn[]> {
  return withAdmin(world, driveDb(code), async (client) => {
    const result = await client.query<ViewColumn>(
      "select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
      [table],
    );
    return result.rows;
  });
}

async function viewColumns(code: string): Promise<ViewColumn[]> {
  return columnsOf(code, 'v_application');
}

async function tableColumns(code: string): Promise<string[]> {
  return (await columnsOf(code, 'application')).map((row) => row.column_name);
}

async function viewNames(code: string): Promise<string[]> {
  return (await viewColumns(code)).map((row) => row.column_name);
}

// A login that is a member of prb_read (a person with SQL access).
async function sqlUser(): Promise<void> {
  await withAdmin(world, 'postgres', async (client) => {
    const found = await client.query<{ found: number }>(
      "select 1 as found from pg_roles where rolname = 'sql_user_1'",
    );
    if (found.rows.length === 0) {
      await createLogin(client, SQL_USER, 'prb_read');
    }
    // Fixed text: the tests use drive_a only.
    await client.query('grant connect on database prb_drive_drive_a to sql_user_1');
  });
}

async function asSqlUser<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withLogin(world, SQL_USER, driveDb('drive_a'), fn);
}

// The SQLSTATE of an insert, an update and a delete through v_application as prb_app. The default
// privileges give prb_app data changes on a new view; the rebuild must take them away.
async function appWritesOnView(): Promise<unknown[]> {
  return withLogin(
    world,
    { user: 'prb_app', password: APP_PASSWORD },
    driveDb('drive_a'),
    async (app) => [
      await sqlState(
        app.query("insert into v_application (application_no, name) values ('V-0001', 'V')"),
      ),
      await sqlState(app.query('update v_application set name = name')),
      await sqlState(app.query('delete from v_application')),
    ],
  );
}

async function insertApplication(
  code: string,
  no: string,
  name: string,
  extra: string,
): Promise<void> {
  await withAdmin(world, driveDb(code), async (client) => {
    await client.query(
      'insert into application (application_no, name, extra_fields) values ($1, $2, $3::jsonb)',
      [no, name, extra],
    );
  });
}

async function view61(): Promise<void> {
  await world.drives('drive_a');
  await insertApplication(
    'drive_a',
    'A-0001',
    'Rahim Sk',
    '{"father_occupation": "Farmer", "prev_attempts": 2}',
  );
  await refreshFlatViews('drive_a', ['father_occupation', 'prev_attempts'], v());
}

function codePoints(text: string): (number | undefined)[] {
  const points: (number | undefined)[] = [];
  for (const char of text) points.push(char.codePointAt(0));
  return points;
}

describe('flat views', () => {
  it('TC-R1-02-61 shows JSONB keys as normal columns', async () => {
    await view61();
    const rows = await withAdmin(world, driveDb('drive_a'), async (client) => {
      const result = await client.query<Record<string, string>>(
        "select application_no, name, father_occupation, prev_attempts from v_application where father_occupation = 'Farmer'",
      );
      return result.rows;
    });
    expect(rows).toEqual([
      {
        application_no: 'A-0001',
        name: 'Rahim Sk',
        father_occupation: 'Farmer',
        prev_attempts: '2',
      },
    ]);
    const columns = await viewColumns('drive_a');
    expect(columns.map((row) => row.column_name)).toEqual([
      ...(await tableColumns('drive_a')),
      'father_occupation',
      'prev_attempts',
    ]);
    expect(columns.slice(-2).map((row) => row.data_type)).toEqual(['text', 'text']);
  });

  it('TC-R1-02-62 a key that a row does not have gives NULL', async () => {
    await view61();
    await insertApplication('drive_a', 'A-0002', 'b', '{}');
    await insertApplication('drive_a', 'A-0003', 'c', '{"father_occupation": null}');
    await insertApplication('drive_a', 'A-0004', 'd', '{"father_occupation": {"a": 1}}');
    const rows = await withAdmin(world, driveDb('drive_a'), async (client) => {
      const result = await client.query<{
        application_no: string;
        father_occupation: string | null;
      }>(
        "select application_no, father_occupation from v_application where application_no in ('A-0002','A-0003','A-0004') order by application_no",
      );
      return result.rows;
    });
    expect(rows.map((row) => row.father_occupation)).toEqual([null, null, '{"a": 1}']);
  });

  it('TC-R1-02-63 the view keeps Bengali text and spaces', async () => {
    await world.drives('drive_a');
    await refreshFlatViews('drive_a', ['father_name'], v());
    const inserted = [
      ['B-0001', 'রহিম শেখ', 'করিম শেখ'],
      ['B-0002', 'Sk.  Rahaman ', 'Sk.  Karim'],
    ] as const;
    for (const [no, name, father] of inserted) {
      await insertApplication('drive_a', no, name, JSON.stringify({ father_name: father }));
    }
    const rows = await withAdmin(world, driveDb('drive_a'), async (client) => {
      const result = await client.query<{ name: string; father_name: string }>(
        'select name, father_name from v_application order by application_no collate "C"',
      );
      return result.rows;
    });
    expect(rows).toHaveLength(2);
    for (const [index, [, name, father]] of inserted.entries()) {
      const row = rows[index];
      expect(row?.name).toBe(name);
      expect(row?.father_name).toBe(father);
      expect(codePoints(row?.name ?? '')).toEqual(codePoints(name));
      expect(codePoints(row?.father_name ?? '')).toEqual(codePoints(father));
    }
  });

  it('TC-R1-02-64 accepts a key of 63 characters', async () => {
    await world.drives('drive_a');
    const key = 'k' + 'a'.repeat(62);
    await insertApplication('drive_a', 'L-0001', 'long', JSON.stringify({ [key]: 'long' }));
    await refreshFlatViews('drive_a', [key], v());
    expect((await viewNames('drive_a')).filter((name) => name === key)).toEqual([key]);
    const db = openDatabase<unknown>(
      parseConnectionUrl(world.urlFor('prb_migrator', MIGRATOR_PASSWORD, driveDb('drive_a'))),
      1,
    );
    try {
      const result = await sql<{
        value: string;
      }>`select ${sql.id(key)} as value from v_application`.execute(db);
      expect(result.rows).toEqual([{ value: 'long' }]);
    } finally {
      await db.destroy();
    }
  });

  it('TC-R1-02-65 refuses a bad or a taken column name and changes nothing', async () => {
    await view61();
    const before = await viewColumns('drive_a');
    const bad: string[][] = [
      ['Father Occupation'],
      ['father-occupation'],
      ['পিতার_নাম'],
      ['x"; drop table application; --'],
      [''],
      ['k' + 'a'.repeat(63)],
      ['a', 'a'],
    ];
    const taken: string[][] = [['name'], ['application_no']];
    const cases: [string[], string][] = [
      ...bad.map((keys): [string[], string] => [keys, 'invalid_view_column']),
      ...taken.map((keys): [string[], string] => [keys, 'view_column_conflict']),
    ];
    for (const [keys, code] of cases) {
      const error = await rejection(refreshFlatViews('drive_a', keys, v()));
      expect(error).toBeInstanceOf(FlatViewError);
      expect(error).toMatchObject({ code });
      expect(await viewColumns('drive_a')).toEqual(before);
      expect(await tableColumns('drive_a')).toContain('application_no');
    }
  });

  it('TC-R1-02-66 a refresh changes one drive only', async () => {
    await world.drives('drive_a', 'drive_b');
    const other = await viewColumns('drive_b');
    await refreshFlatViews('drive_a', ['father_occupation'], v());
    expect(await viewNames('drive_a')).toContain('father_occupation');
    expect(await viewColumns('drive_b')).toEqual(other);
  });

  it('TC-R1-02-69 a stored generated column with the name of a key is not a conflict', async () => {
    await world.drives('drive_a');
    await insertApplication('drive_a', 'A-0001', 'Rahim Sk', '{"father_occupation": "Farmer"}');
    const dir = await testFolder('drive', {
      '9205_test_gen_father_occupation':
        "alter table application add column father_occupation text generated always as (extra_fields ->> 'father_occupation') stored; create index application_father_occupation_idx on application (father_occupation);",
    });
    const result = await migrateAllDrives({ ...v(), migrationsDir: dir });
    expect(result.status).toBe('ok');
    await expect(refreshFlatViews('drive_a', ['father_occupation'], v())).resolves.toBeUndefined();
    expect(
      (await viewNames('drive_a')).filter((name) => name === 'father_occupation'),
    ).toHaveLength(1);
    const rows = await withAdmin(world, driveDb('drive_a'), async (client) => {
      const found = await client.query<{ father_occupation: string }>(
        "select father_occupation from v_application where application_no = 'A-0001'",
      );
      return found.rows;
    });
    expect(rows).toEqual([{ father_occupation: 'Farmer' }]);
  });

  it('TC-R1-02-70 a member of prb_read can only select from the view', async () => {
    await view61();
    await sqlUser();
    await asSqlUser(async (client) => {
      expect((await client.query('select * from v_application')).rows).toHaveLength(1);
      // R1-170: each form answer, also one that is no column of the view.
      expect(
        (await client.query("select extra_fields ->> 'prev_attempts' as answer from v_application"))
          .rows,
      ).toEqual([{ answer: '2' }]);
      expect(
        await sqlState(
          client.query("insert into v_application (application_no, name) values ('Z-1', 'z')"),
        ),
      ).toBe('42501');
      expect(await sqlState(client.query("update v_application set name = 'z'"))).toBe('42501');
      expect(await sqlState(client.query('delete from v_application'))).toBe('42501');
      expect(await sqlState(client.query('select * from application'))).toBe('42501');
    });
  });

  it('TC-R1-02-71 a repeated refresh gives the same view and keeps the grant', async () => {
    await view61();
    await sqlUser();
    const before = await viewColumns('drive_a');
    await refreshFlatViews('drive_a', ['father_occupation', 'prev_attempts'], v());
    await refreshFlatViews('drive_a', ['father_occupation', 'prev_attempts'], v());
    expect(await viewColumns('drive_a')).toEqual(before);
    await asSqlUser(async (client) => {
      await expect(client.query('select * from v_application')).resolves.toBeDefined();
    });
    expect(await appWritesOnView()).toEqual(['42501', '42501', '42501']);
  });

  it('TC-R1-02-72 a refresh removes a key that the list does not have', async () => {
    await view61();
    await sqlUser();
    await refreshFlatViews('drive_a', ['father_occupation'], v());
    const names = await viewNames('drive_a');
    expect(names).toContain('father_occupation');
    expect(names).not.toContain('prev_attempts');
    await asSqlUser(async (client) => {
      await expect(client.query('select * from v_application')).resolves.toBeDefined();
    });
  });

  it('TC-R1-02-73 2 refreshes at the same time leave one complete view', async () => {
    await world.drives('drive_a');
    await sqlUser();
    await expect(
      Promise.all([
        refreshFlatViews('drive_a', ['a', 'b'], v()),
        refreshFlatViews('drive_a', ['c'], v()),
      ]),
    ).resolves.toBeDefined();
    const table = await tableColumns('drive_a');
    const keys = (await viewNames('drive_a')).filter((name) => !table.includes(name));
    expect([['a', 'b'], ['c']]).toContainEqual(keys);
    await asSqlUser(async (client) => {
      await expect(client.query('select * from v_application')).resolves.toBeDefined();
    });
  });

  it('TC-R1-02-74 a migration can change a column that the view uses, and the view comes back', async () => {
    await view61();
    await sqlUser();
    const before = await viewNames('drive_a');
    const dir = await testFolder('drive', {
      '9203_test_alter_post': 'alter table application alter column post type varchar(100)',
    });
    const result = await migrateAllDrives({ ...v(), migrationsDir: dir });
    expect(result.status).toBe('ok');
    const post = await withAdmin(world, driveDb('drive_a'), async (client) => {
      const found = await client.query<{ type: string }>(
        "select format_type(atttypid, atttypmod) as type from pg_attribute where attrelid = 'application'::regclass and attname = 'post'",
      );
      return found.rows[0]?.type;
    });
    expect(post).toBe('character varying(100)');
    expect(await viewNames('drive_a')).toEqual(before);
    expect(before).toEqual(expect.arrayContaining(['father_occupation', 'prev_attempts']));
    await asSqlUser(async (client) => {
      await expect(client.query('select * from v_application')).resolves.toBeDefined();
    });
    expect(await appWritesOnView()).toEqual(['42501', '42501', '42501']);
  });

  it('TC-R1-02-59 the migration login needs no superuser', async () => {
    await world.stateR();
    const isSuper = await withAdmin(world, 'postgres', async (client) => {
      const found = await client.query<{ rolsuper: boolean }>(
        "select rolsuper from pg_roles where rolname = 'prb_migrator'",
      );
      return found.rows[0]?.rolsuper;
    });
    expect(isSuper).toBe(false);
    await expect(migrateCentral(v())).resolves.toBeDefined();
    await expect(createDriveDatabase({ code: 'drive_m' }, v())).resolves.toBeDefined();
    await expect(refreshFlatViews('drive_m', ['father_occupation'], v())).resolves.toBeUndefined();
    const result = await migrateAllDrives(v());
    expect(result.status).toBe('ok');
    const state = await withAdmin(world, 'prb_central', async (client) => {
      const found = await client.query<{ state: string }>(
        "select state from drive_database where drive_code = 'drive_m'",
      );
      return found.rows[0]?.state;
    });
    expect(state).toBe('ready');
  });
});
