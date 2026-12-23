// R1-107 central migration 0034_master_manage: the rights of the application login on the 5 master
// tables (TC-R1-107-57). A right to write is a column right: no right to remove a row, and none to
// change a code, a parent or the time of the first write. packages/db has no API: the rows are
// made by SQL with the test actor.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTestActor } from './support/actor.js';
import { withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const APP = { user: 'prb_app', password: APP_PASSWORD };
const TABLES = ['state', 'commissionerate', 'district', 'subdivision', 'police_station'] as const;
type Table = (typeof TABLES)[number];

// The exact column rights of prb_app, each list in the order of the alphabet.
const NAMES = ['active', 'code', 'name_bn', 'name_en'];
const INSERT_COLUMNS: Record<Table, string[]> = {
  state: NAMES,
  commissionerate: NAMES,
  district: NAMES,
  subdivision: ['active', 'code', 'district_code', 'name_bn', 'name_en'],
  police_station: [
    'active',
    'code',
    'commissionerate_code',
    'name_bn',
    'name_en',
    'subdivision_code',
  ],
};
const CHANGES = ['active', 'name_bn', 'name_en', 'updated_at'];
const UPDATE_COLUMNS: Record<Table, string[]> = {
  state: CHANGES,
  commissionerate: CHANGES,
  district: CHANGES,
  subdivision: CHANGES,
  police_station: ['active', 'commissionerate_code', 'name_bn', 'name_en', 'updated_at'],
};

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

// Some rows of M0: at least 1 row in each table.
async function seedMasters(): Promise<void> {
  await withLogin(world, MIGRATOR, CENTRAL, (client) =>
    withTestActor(client, async () => {
      await client.query(
        "insert into state (code, name_en, name_bn, active) values ('IN-WB', 'West Bengal', 'পশ্চিমবঙ্গ', true)",
      );
      await client.query(
        "insert into commissionerate (code, name_en, name_bn, active) values ('17', 'Test Commissionerate Seventeen', 'পরীক্ষা কমিশনারেট সতেরো', true)",
      );
      await client.query(
        "insert into district (code, name_en, name_bn, active) values ('TD1', 'Paschim Bardhaman', 'পশ্চিম বর্ধমান', true), ('TD2', 'Nadia', 'নদিয়া', true)",
      );
      await client.query(
        "insert into subdivision (code, district_code, name_en, name_bn, active) values ('TS11', 'TD1', 'Asansol Sadar', 'আসানসোল সদর', true)",
      );
      await client.query(
        "insert into police_station (code, subdivision_code, commissionerate_code, name_en, name_bn, active) values ('TP111', 'TS11', '17', 'Asansol (North)', 'আসানসোল (উত্তর)', true)",
      );
    }),
  );
}

// Each row of the 5 tables (also the 2 times) and the number of rows of audit_change.
async function snapshot(): Promise<unknown> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<{ rows: unknown }>(
      "select jsonb_build_object( 'state', (select jsonb_agg(to_jsonb(t) order by t.code) from state t), 'commissionerate', (select jsonb_agg(to_jsonb(t) order by t.code) from commissionerate t), 'district', (select jsonb_agg(to_jsonb(t) order by t.code) from district t), 'subdivision', (select jsonb_agg(to_jsonb(t) order by t.code) from subdivision t), 'police_station', (select jsonb_agg(to_jsonb(t) order by t.code) from police_station t), 'audit_change', (select count(*) from audit_change)) as rows",
    );
    return result.rows[0]?.rows;
  });
}

// The table of the right, and the statement.
const REFUSED: [Table, string, (client: pg.Client) => Promise<unknown>][] = [
  ['state', 'delete', (c) => c.query('delete from state')],
  ['state', 'truncate', (c) => c.query('truncate state cascade')],
  ['state', 'update code', (c) => c.query("update state set code = 'X1'")],
  ['state', 'update created_at', (c) => c.query('update state set created_at = now()')],
  ['commissionerate', 'delete', (c) => c.query('delete from commissionerate')],
  ['commissionerate', 'truncate', (c) => c.query('truncate commissionerate cascade')],
  ['commissionerate', 'update code', (c) => c.query("update commissionerate set code = 'X1'")],
  [
    'commissionerate',
    'update created_at',
    (c) => c.query('update commissionerate set created_at = now()'),
  ],
  ['district', 'delete', (c) => c.query('delete from district')],
  ['district', 'truncate', (c) => c.query('truncate district cascade')],
  ['district', 'update code', (c) => c.query("update district set code = 'X1'")],
  ['district', 'update created_at', (c) => c.query('update district set created_at = now()')],
  ['subdivision', 'delete', (c) => c.query('delete from subdivision')],
  ['subdivision', 'truncate', (c) => c.query('truncate subdivision cascade')],
  ['subdivision', 'update code', (c) => c.query("update subdivision set code = 'X1'")],
  ['subdivision', 'update created_at', (c) => c.query('update subdivision set created_at = now()')],
  ['police_station', 'delete', (c) => c.query('delete from police_station')],
  ['police_station', 'truncate', (c) => c.query('truncate police_station cascade')],
  ['police_station', 'update code', (c) => c.query("update police_station set code = 'X1'")],
  [
    'police_station',
    'update created_at',
    (c) => c.query('update police_station set created_at = now()'),
  ],
  [
    'subdivision',
    'update district_code',
    (c) => c.query("update subdivision set district_code = 'TD2'"),
  ],
  [
    'police_station',
    'update subdivision_code',
    (c) => c.query("update police_station set subdivision_code = 'TS11'"),
  ],
];

const renameTd2 = (client: pg.Client): Promise<unknown> =>
  client.query("update district set name_en = 'x' where code = 'TD2'");
const addTd3 = (client: pg.Client): Promise<unknown> =>
  client.query(
    "insert into district (code, name_en, name_bn, active) values ('TD3', 'Test Three', 'পরীক্ষা তিন', true)",
  );

// The columns of a table on which a role has a right, in the order of the alphabet.
async function columnsWith(
  client: pg.Client,
  role: string,
  table: Table,
  right: 'INSERT' | 'UPDATE' | 'SELECT',
): Promise<string[]> {
  const result = await client.query<{ name: string }>(
    "select a.attname::text as name from pg_attribute a where a.attrelid = ('public.' || $2)::regclass and a.attnum > 0 and not a.attisdropped and has_column_privilege($1, a.attrelid, a.attnum, $3)",
    [role, table, right],
  );
  return result.rows.map((row) => row.name).sort();
}

async function tableRights(client: pg.Client, role: string, table: Table): Promise<string[]> {
  const result = await client.query<{ name: string }>(
    "select r.name from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) with ordinality as r (name, n) where has_table_privilege($1, 'public.' || $2, r.name) order by r.n",
    [role, table],
  );
  return result.rows.map((row) => row.name);
}

describe('rights on the master tables', () => {
  it('TC-R1-107-57 prb_app has only the rights of the migration on the 5 master tables', async () => {
    await world.stateC();
    await seedMasters();
    const before = await snapshot();

    await withLogin(world, APP, CENTRAL, async (app) => {
      // A good audit context: the right refuses the statement, not the audit trigger.
      for (const [table, label, statement] of REFUSED) {
        const error = await rejection(withTestActor(app, () => statement(app)));
        expect(error, `${table} ${label}`).toMatchObject({
          code: '42501',
          message: `permission denied for table ${table}`,
        });
      }
      // No audit context: the right permits the statement, and the audit trigger refuses it.
      for (const statement of [renameTd2, addTd3]) {
        const error = await rejection(statement(app));
        expect(error, statement === addTd3 ? 'insert TD3' : 'update TD2').toMatchObject({
          code: '42501',
          message: 'audit_context_missing',
        });
      }
    });
    expect(await snapshot()).toEqual(before);

    // The positive control: the same 2 writes with a good audit context, and the read.
    await withLogin(world, APP, CENTRAL, async (app) => {
      await withTestActor(app, async () => {
        await addTd3(app);
        await renameTd2(app);
      });
      expect((await app.query('select code, name_en from district order by code')).rows).toEqual([
        { code: 'TD1', name_en: 'Paschim Bardhaman' },
        { code: 'TD2', name_en: 'x' },
        { code: 'TD3', name_en: 'Test Three' },
      ]);
      expect((await app.query('select * from commissionerate')).rows).toHaveLength(1);
    });

    // The rights catalogue.
    await withAdmin(world, CENTRAL, async (client) => {
      for (const table of TABLES) {
        expect(await tableRights(client, 'prb_app', table), table).toEqual(['SELECT']);
        expect(await columnsWith(client, 'prb_app', table, 'INSERT'), table).toEqual(
          INSERT_COLUMNS[table],
        );
        expect(await columnsWith(client, 'prb_app', table, 'UPDATE'), table).toEqual(
          UPDATE_COLUMNS[table],
        );
        expect(await tableRights(client, 'prb_read', table), table).toEqual(['SELECT']);
        expect(await columnsWith(client, 'prb_read', table, 'INSERT'), table).toEqual([]);
        expect(await columnsWith(client, 'prb_read', table, 'UPDATE'), table).toEqual([]);
        expect(await tableRights(client, 'prb_otp_dir', table), table).toEqual([]);
        for (const right of ['SELECT', 'INSERT', 'UPDATE'] as const) {
          expect(await columnsWith(client, 'prb_otp_dir', table, right), table).toEqual([]);
        }
      }
    });
  });
});
