// R1-152 central migration 0042_account_identity_change: prb_app can change the name and the date
// of birth of an account (and no other new column), and a change adds 1 item of work for the
// duplicate check.
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { a1, insertWith, type Account } from './support/accounts.js';
import { withTestActor } from './support/actor.js';
import { withAdmin, withLogin } from './support/clients.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const APP = { user: 'prb_app', password: APP_PASSWORD };

let world: World;
let account: Account;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

beforeEach(async () => {
  await world.stateC();
  account = a1();
  await withLogin(world, MIGRATOR, CENTRAL, (client) =>
    withTestActor(client, () => insertWith(client, account)),
  );
});

/** 1 statement of prb_app in its own transaction with the test actor. */
function asApp(run: (client: pg.Client) => Promise<unknown>): Promise<unknown> {
  return withLogin(world, APP, CENTRAL, (client) => withTestActor(client, () => run(client)));
}

async function workOf(id: string): Promise<number> {
  return withAdmin(world, CENTRAL, async (client: pg.Client) => {
    const result = await client.query<{ n: number }>(
      'select count(*)::int as n from duplicate_check_work where account_id = $1',
      [id],
    );
    return result.rows[0]?.n ?? -1;
  });
}

describe('the change of the name and the date of birth in the database', () => {
  it('TC-R1-152-01 prb_app gets the update of these 2 columns only', async () => {
    const rights = await withAdmin(world, CENTRAL, async (client: pg.Client) => {
      const result = await client.query<{ role: string; name: string; ok: boolean }>(
        "select r.role, a.attname as name, has_column_privilege(r.role, 'public.candidate_account', a.attname, 'UPDATE') as ok from (values ('prb_app'), ('prb_read')) as r(role) cross join pg_catalog.pg_attribute a where a.attrelid = 'public.candidate_account'::regclass and a.attnum > 0 and not a.attisdropped",
      );
      return result.rows;
    });
    const can = (role: string): string[] =>
      rights
        .filter((row) => row.role === role && row.ok)
        .map((row) => row.name)
        .sort();
    expect(can('prb_app')).toEqual([
      'date_of_birth',
      'email',
      'mobile',
      'name',
      'password_changed_at',
      'password_hash',
      'updated_at',
    ]);
    expect(can('prb_read')).toEqual([]);
  });

  it('TC-R1-152-02 only a real change of the 2 values adds 1 item of work', async () => {
    const { id } = account;
    const both = (): Promise<unknown> =>
      asApp((client) =>
        client.query('update candidate_account set name = $2, date_of_birth = $3 where id = $1', [
          id,
          'ANANYA MONDAL',
          '1999-02-01',
        ]),
      );
    expect(await workOf(id)).toBe(0);
    await asApp((client) =>
      client.query('update candidate_account set name = $2 where id = $1', [id, 'ANANYA MITRA']),
    );
    expect(await workOf(id)).toBe(1);
    await asApp((client) =>
      client.query('update candidate_account set date_of_birth = $2 where id = $1', [
        id,
        '1999-01-31',
      ]),
    );
    expect(await workOf(id)).toBe(2);
    await both();
    expect(await workOf(id)).toBe(3);
    await both();
    await asApp((client) =>
      client.query('update candidate_account set mobile = $2 where id = $1', [id, '9876500099']),
    );
    expect(await workOf(id)).toBe(3);
  });

  it('TC-R1-152-66 the work item says if the identity changed, and prb_app can open an entry again', async () => {
    const { id } = account;
    await asApp((client) =>
      client.query('update candidate_account set name = $2 where id = $1', [id, 'ANANYA MITRA']),
    );
    await asApp((client) =>
      client.query(
        "insert into candidate_profile (account_id, version, father_name) values ($1, 1, 'SUBRATA MITRA')",
        [id],
      ),
    );
    await withAdmin(world, CENTRAL, async (client: pg.Client) => {
      const work = await client.query<{ identity_changed: boolean }>(
        'select identity_changed from duplicate_check_work where account_id = $1 order by id',
        [id],
      );
      expect(work.rows.map((row) => row.identity_changed)).toEqual([true, false]);
      const rights = await client.query<{ name: string }>(
        "select attname as name from pg_catalog.pg_attribute where attrelid = 'public.duplicate_entry'::regclass and attnum > 0 and has_column_privilege('prb_app', 'public.duplicate_entry', attname, 'UPDATE') order by attname",
      );
      expect(rights.rows.map((row) => row.name)).toEqual([
        'decided_at',
        'decided_by',
        'decision_reason',
        'detected_at',
        'match_fields',
        'reopened',
        'score',
        'status',
      ]);
    });
  });
});
