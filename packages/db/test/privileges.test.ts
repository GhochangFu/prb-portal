import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogin } from './support/sql.js';
import { APP_PASSWORD, PROBE, startWorld, type World } from './support/world.js';
import { withTestActor } from './support/actor.js';
import { historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection, sqlState } from './support/errors.js';
import { ROLE_ATTRIBUTES } from './support/roles.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const DRIVE = 'prb_drive_drive_a';

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
});

afterAll(async () => {
  await world.stop();
});

async function isMember(admin: pg.Client, member: string, role: string): Promise<boolean> {
  const result = await admin.query<{ ok: boolean }>("select pg_has_role($1, $2, 'MEMBER') as ok", [
    member,
    role,
  ]);
  return result.rows[0]?.ok === true;
}

describe('privileges', () => {
  it('TC-R1-02-51 prb_app, prb_read, prb_otp_dir and prb_recorder are members of no other project role', async () => {
    await withAdmin(world, DRIVE, async (admin) => {
      for (const role of ['prb_owner', 'prb_migrator', 'prb_read']) {
        expect(await isMember(admin, 'prb_app', role)).toBe(false);
      }
      for (const role of ['prb_owner', 'prb_migrator', 'prb_app']) {
        expect(await isMember(admin, 'prb_read', role)).toBe(false);
      }
      // R1-06: the login of the recipient directory is a member of no project role.
      for (const role of ['prb_owner', 'prb_migrator', 'prb_app', 'prb_read']) {
        expect(await isMember(admin, 'prb_otp_dir', role)).toBe(false);
      }
      // R1-108: nor is the login of the process that records a version.
      for (const role of ['prb_owner', 'prb_migrator', 'prb_app', 'prb_read']) {
        expect(await isMember(admin, 'prb_recorder', role)).toBe(false);
      }
      const row = await admin.query(
        "select rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls from pg_roles where rolname = 'prb_app'",
      );
      expect(row.rows).toEqual(ROLE_ATTRIBUTES.filter((r) => r.rolname === 'prb_app'));
    });
  });

  it('TC-R1-02-52 prb_app cannot become the owner or the migration login', async () => {
    await withLogin(world, APP, DRIVE, async (app) => {
      expect(await sqlState(app.query('set role prb_owner'))).toBe('42501');
      expect(await sqlState(app.query('set role prb_migrator'))).toBe('42501');
    });
  });

  it('TC-R1-02-53 prb_owner owns each object', async () => {
    for (const database of ['prb_central', DRIVE]) {
      await withAdmin(world, database, async (admin) => {
        const db = await admin.query<{ owner: string }>(
          'select pg_get_userbyid(datdba) as owner from pg_database where datname = current_database()',
        );
        expect(db.rows).toEqual([{ owner: 'prb_owner' }]);

        const schemas = await admin.query<{ owner: string }>(
          "select pg_get_userbyid(nspowner) as owner from pg_namespace where nspname not like 'pg\\_%' and nspname <> 'information_schema'",
        );
        expect(schemas.rows.length).toBeGreaterThanOrEqual(1);
        for (const row of schemas.rows) {
          expect(['prb_owner', 'pg_database_owner']).toContain(row.owner);
        }

        const classes = await admin.query<{ owner: string }>(
          "select pg_get_userbyid(c.relowner) as owner from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','v','S')",
        );
        expect(classes.rows.length).toBeGreaterThanOrEqual(1);
        const procs = await admin.query<{ owner: string }>(
          "select pg_get_userbyid(p.proowner) as owner from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'",
        );
        for (const row of [...schemas.rows, ...classes.rows, ...procs.rows, ...db.rows]) {
          expect(['prb_owner', 'pg_database_owner']).toContain(row.owner);
          expect(['prb_app', 'prb_read', 'prb_migrator']).not.toContain(row.owner);
        }
        for (const row of [...classes.rows, ...procs.rows]) {
          expect(row.owner).toBe('prb_owner');
        }
      });
    }
  });

  // R1-04 Q6 answer (2026-12-07): no delete feature for an application. The drive migration 0004
  // removes the DELETE right of prb_app on application.
  it('TC-R1-02-54 prb_app can insert, select and update an application, and cannot delete it', async () => {
    await withLogin(world, APP, DRIVE, async (app) => {
      const insert = await withTestActor(app, () =>
        app.query("insert into application (application_no, name) values ('A-0001', 'Rahim')"),
      );
      expect(insert.rowCount).toBe(1);
      const select = await app.query("select * from application where application_no = 'A-0001'");
      expect(select.rowCount).toBe(1);
      const update = await withTestActor(app, () =>
        app.query("update application set payment_state = 'paid' where application_no = 'A-0001'"),
      );
      expect(update.rowCount).toBe(1);
      expect(
        await sqlState(
          withTestActor(app, () =>
            app.query("delete from application where application_no = 'A-0001'"),
          ),
        ),
      ).toBe('42501');
      const kept = await app.query("select * from application where application_no = 'A-0001'");
      expect(kept.rowCount).toBe(1);
    });
  });

  it('TC-R1-02-55 prb_app cannot change the schema', async () => {
    type Attempt = [label: string, run: (app: pg.Client) => Promise<unknown>];
    // Each statement is a literal. Each runs in its own transaction.
    const inDrive: Attempt[] = [
      ['create table', (app) => app.query('create table t (x int)')],
      ['create schema', (app) => app.query('create schema s')],
      ['add column', (app) => app.query('alter table application add column y int')],
      ['create index', (app) => app.query('create index i on application (name)')],
      ['drop table', (app) => app.query('drop table application')],
      ['truncate', (app) => app.query('truncate application')],
      ['drop view', (app) => app.query('drop view v_application')],
    ];
    const inCentral: Attempt[] = [
      ['add column', (app) => app.query('alter table drive_database add column y int')],
      ['drop table', (app) => app.query('drop table drive_database')],
    ];
    const check = async (app: pg.Client, attempts: Attempt[]): Promise<void> => {
      for (const [label, run] of attempts) {
        await app.query('begin');
        try {
          expect(await sqlState(run(app)), label).toBe('42501');
        } finally {
          await app.query('rollback');
        }
      }
    };
    await withLogin(world, APP, DRIVE, async (app) => {
      await check(app, inDrive);
      // These 2 cannot run in a transaction block (create database) or need no table.
      expect(await sqlState(app.query('create database x'))).toBe('42501');
      expect(await sqlState(app.query('create role x'))).toBe('42501');

      // PostgreSQL gives a warning only, and the public privilege does not change.
      await app.query('grant select on application to public');
      const has = await app.query<{ has: boolean }>(
        "select has_table_privilege('public', 'application', 'SELECT') as has",
      );
      expect(has.rows).toEqual([{ has: false }]);
    });
    await withLogin(world, APP, 'prb_central', (app) => check(app, inCentral));
  });

  it('TC-R1-02-56 prb_app cannot read or change the migration history', async () => {
    const databases = ['prb_central', DRIVE];
    const before = new Map<string, unknown[]>();
    for (const database of databases) {
      before.set(database, await withAdmin(world, database, historyOf));
    }
    for (const database of databases) {
      await withLogin(world, APP, database, async (app) => {
        const attempts: [string, () => Promise<unknown>][] = [
          [
            'insert',
            () => app.query("insert into schema_migration (name, checksum) values ('x', 'x')"),
          ],
          ['update', () => app.query("update schema_migration set checksum = 'x'")],
          ['delete', () => app.query('delete from schema_migration')],
          ['truncate', () => app.query('truncate schema_migration')],
        ];
        for (const [label, run] of attempts) {
          expect(await sqlState(run()), `${database}: ${label}`).toBe('42501');
        }
      });
      expect(await withAdmin(world, database, historyOf)).toEqual(before.get(database));
    }
  });

  it('TC-R1-02-58 a login without grants cannot connect', async () => {
    await withAdmin(world, 'postgres', async (admin) => {
      await createLogin(admin, PROBE);
    });
    try {
      for (const database of [DRIVE, 'prb_central']) {
        const error = await rejection(world.as(PROBE.user, PROBE.password, database));
        expect(error).toMatchObject({ code: '42501' });
      }
    } finally {
      await withAdmin(world, 'postgres', async (admin) => {
        await admin.query('drop role prb_probe');
      });
    }
  });
});
