import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootstrapRoles } from '../src/index.js';
import { startWorld, type World } from './support/world.js';

const ROLE_ATTRIBUTES = [
  {
    rolname: 'prb_app',
    rolcanlogin: true,
    rolsuper: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false,
  },
  {
    rolname: 'prb_migrator',
    rolcanlogin: true,
    rolsuper: false,
    rolcreatedb: true,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false,
  },
  {
    rolname: 'prb_owner',
    rolcanlogin: false,
    rolsuper: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false,
  },
  {
    rolname: 'prb_read',
    rolcanlogin: false,
    rolsuper: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false,
  },
];

async function roleRows(admin: pg.Client): Promise<unknown[]> {
  const result = await admin.query(
    `select rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
       from pg_roles where rolname like 'prb\\_%' order by rolname`,
  );
  return result.rows;
}

describe('bootstrapRoles', () => {
  let world: World;

  beforeAll(async () => {
    world = await startWorld();
  });

  afterAll(async () => {
    await world.stop();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('TC-R1-02-01 makes the 4 roles and the central database on a new server', async () => {
    // Given: a new server. Remove any state of another test, then check no project role exists.
    await world.reset();
    const admin = await world.admin('postgres');
    try {
      for (const role of ['prb_migrator', 'prb_app', 'prb_owner', 'prb_read']) {
        await admin.query(`drop role if exists ${role}`);
      }
      const before = await admin.query("select rolname from pg_roles where rolname like 'prb\\_%'");
      expect(before.rows).toEqual([]);

      await bootstrapRoles(world.adminUrl, {
        PRB_MIGRATOR_PASSWORD: 'mig-Test-Pw1',
        PRB_APP_PASSWORD: 'app-Test-Pw2',
      });

      expect(await roleRows(admin)).toEqual(ROLE_ATTRIBUTES);
      const member = await admin.query(
        "select pg_has_role('prb_migrator', 'prb_owner', 'MEMBER') as m",
      );
      expect(member.rows).toEqual([{ m: true }]);
      const db = await admin.query(
        "select pg_get_userbyid(datdba) as owner, pg_encoding_to_char(encoding) as enc from pg_database where datname = 'prb_central'",
      );
      expect(db.rows).toEqual([{ owner: 'prb_owner', enc: 'UTF8' }]);
      const app = await world.as('prb_app', 'app-Test-Pw2', 'prb_central');
      try {
        const who = await app.query('select current_user as u');
        expect(who.rows).toEqual([{ u: 'prb_app' }]);
      } finally {
        await app.end();
      }
    } finally {
      await admin.end();
    }
  });

  it('TC-R1-02-02 runs again, changes the password, and shows no password', async () => {
    await world.stateR();
    const output: string[] = [];
    const record = (...args: unknown[]): void => {
      for (const arg of args) output.push(typeof arg === 'string' ? arg : JSON.stringify(arg));
    };
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown) => {
        record(chunk instanceof Uint8Array ? Buffer.from(chunk).toString() : chunk);
        return true;
      }) as typeof stream.write);
    }
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation(record);
    }

    const first = await bootstrapRoles(world.adminUrl, {
      PRB_MIGRATOR_PASSWORD: 'mig-Test-Pw1',
      PRB_APP_PASSWORD: 'app-Test-Pw2',
    });
    const second = await bootstrapRoles(world.adminUrl, {
      PRB_MIGRATOR_PASSWORD: 'mig-Test-Pw1',
      PRB_APP_PASSWORD: 'app-Test-Pw3',
    });
    record(JSON.stringify(first ?? null), JSON.stringify(second ?? null));
    vi.restoreAllMocks();

    const admin = await world.admin('postgres');
    try {
      expect(await roleRows(admin)).toEqual(ROLE_ATTRIBUTES);
    } finally {
      await admin.end();
    }
    const app = await world.as('prb_app', 'app-Test-Pw3', 'prb_central');
    try {
      const who = await app.query('select current_user as u');
      expect(who.rows).toEqual([{ u: 'prb_app' }]);
    } finally {
      await app.end();
    }
    await expect(world.as('prb_app', 'app-Test-Pw2', 'prb_central')).rejects.toMatchObject({
      code: '28P01',
    });

    const text = output.join('\n');
    for (const secret of ['mig-Test-Pw1', 'app-Test-Pw2', 'app-Test-Pw3']) {
      expect(text).not.toContain(secret);
    }
  });
});
