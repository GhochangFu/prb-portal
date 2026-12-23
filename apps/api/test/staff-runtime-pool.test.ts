// R1-28: the staff runtime opens a read pool with the login of the central URL (planner decision
// D2). The URL and the password stay in the runtime.
import { sql, type Kysely } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';
import { D1, useStaffWorld } from './staff-world.js';

const world = useStaffWorld();
const pools: Kysely<unknown>[] = [];

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.destroy()));
});

describe('the read pool of the staff runtime', () => {
  it('R1-28 support: openPool(null) reads the central database as prb_admin', async () => {
    const m = await world().m();
    const pool = m.runtime().openPool(null, 1);
    pools.push(pool);
    const result = await sql<{
      database: string;
      login: string;
    }>`select current_database() as database, session_user as login`.execute(pool);
    expect(result.rows).toEqual([{ database: 'prb_central', login: 'prb_admin' }]);
  });

  it('R1-28 support: openPool of a drive target reads that database', async () => {
    const w = world();
    const m = await w.m();
    const row = await w.central(async (c) => {
      const result = await c.query<{ host: string; port: number; database_name: string }>(
        'select host, port, database_name from public.drive_database where drive_code = $1',
        [D1],
      );
      return result.rows[0];
    });
    if (row === undefined) throw new Error('no drive row');
    const pool = m
      .runtime()
      .openPool({ host: row.host, port: row.port, database: row.database_name }, 2);
    pools.push(pool);
    const result = await sql<{
      database: string;
      login: string;
    }>`select current_database() as database, session_user as login`.execute(pool);
    expect(result.rows).toEqual([{ database: row.database_name, login: 'prb_admin' }]);
  });

  it('R1-28 support: the runtime shows no URL and no password', async () => {
    const w = world();
    const m = await w.m();
    const runtime = m.runtime();
    expect(typeof runtime.openPool).toBe('function');
    // No key of the runtime ends in password (loginLimit and secondFactorTries are stores of the
    // failed tries).
    for (const key of Object.keys(runtime)) {
      expect(key, key).not.toMatch(/url/i);
      expect(key, key).not.toMatch(/password$/i);
    }
    const url = new URL(w.pg.appUrl);
    for (const value of Object.values(runtime)) {
      if (typeof value !== 'string') continue;
      expect(value).not.toContain(w.pg.appUrl);
      expect(value).not.toContain(decodeURIComponent(url.password));
    }
  });
});
