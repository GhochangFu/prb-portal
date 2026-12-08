// The support functions of the test world: state U, the logins of the test-case file, psql in the
// container, the copies of the migration folders, the error helpers and the second server.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  APP,
  driveDb,
  rejection,
  SQL_USER_1,
  SQL_WRITER_1,
  sqlState,
  startAuditWorld,
  startSecondServer,
  testFolder,
  withAdmin,
  withLogin,
  type AuditWorld,
} from './index.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

async function history(database: string): Promise<string[]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<{ name: string }>(
      'select name from schema_migration order by name collate "C"',
    );
    return result.rows.map((r) => r.name);
  });
}

describe('the support of the test world', () => {
  it('TC-R1-03-51 (world support) containerDatabase is the database the container was made with', async () => {
    // The health check of the container (pg_isready) connects to this database.
    const admin = await world.admin(world.containerDatabase);
    try {
      const result = await admin.query<{ db: string }>('select current_database() as db');
      expect(result.rows[0]?.db).toBe(world.containerDatabase);
    } finally {
      await admin.end();
    }
    expect(world.containerDatabase).not.toMatch(/^(postgres|prb_)/);
  });

  it('TC-R1-03-51 (world support) state U has only the files 0001', async () => {
    await world.stateU();
    expect(await history(CENTRAL)).toEqual(['0001_platform']);
    expect(await history(DRIVE)).toEqual(['0001_standard_schema']);
    const databases = await withAdmin(world, 'postgres', async (admin) => {
      const result = await admin.query<{ datname: string }>(
        "select datname from pg_database where datname like 'prb\\_%' order by datname",
      );
      return result.rows.map((r) => r.datname);
    });
    expect(databases).toEqual([CENTRAL, DRIVE]);
    const audit = await withAdmin(world, DRIVE, async (admin) => {
      const result = await admin.query<{ t: string | null }>(
        "select to_regclass('public.audit_change')::text as t",
      );
      return result.rows[0]?.t;
    });
    expect(audit).toBeNull();
  });

  it('TC-R1-03-51 (world support) state A has all files; link() without a database links each one', async () => {
    await world.stateA();
    expect(await history(CENTRAL)).toEqual([
      '0001_platform',
      '0002_audit_log',
      '0003_outbox_summary',
      '0004_notification_log',
      '0005_audit_delete_guard',
      '0006_audit_redaction',
    ]);
    expect(await history(DRIVE)).toEqual([
      '0001_standard_schema',
      '0002_audit_log',
      '0003_outbox_summary',
      '0004_no_application_delete',
      '0005_audit_delete_guard',
      '0006_audit_redaction',
    ]);
    expect(await world.link()).toEqual({
      'prb_central.audit_event': 0,
      'prb_central.audit_change': 0,
      'prb_drive_drive_a.audit_event': 0,
      'prb_drive_drive_a.audit_change': 0,
      'prb_drive_drive_b.audit_event': 0,
      'prb_drive_drive_b.audit_change': 0,
    });
    expect(await world.link(DRIVE)).toEqual({ audit_event: 0, audit_change: 0 });
  });

  it('TC-R1-03-51 (world support) sql_user_1 and sql_writer_1 have the rights of the test-case file', async () => {
    await world.stateA();
    // Twice: the roles stay on the server; the second call only grants again.
    for (let i = 0; i < 2; i += 1) {
      await world.sqlUser1();
      await world.sqlWriter1();
    }
    await withLogin(world, SQL_USER_1, CENTRAL, async (client) => {
      expect((await client.query('select 1')).rowCount).toBe(1);
    });
    await withLogin(world, SQL_USER_1, DRIVE, async (client) => {
      expect((await client.query('select * from v_application')).rowCount).toBe(0);
      expect(await sqlState(client.query('select * from application'))).toBe('42501');
    });
    await withLogin(world, SQL_WRITER_1, DRIVE, async (client) => {
      expect((await client.query('select * from application')).rowCount).toBe(0);
      expect(
        await sqlState(
          client.query("insert into application (application_no, name) values ('A-0001', 'R')"),
        ),
      ).toBe('42501');
    });
    expect(
      await sqlState(world.as(SQL_WRITER_1.user, SQL_WRITER_1.password, 'prb_drive_drive_b')),
    ).toBe('42501');
  });

  it('TC-R1-03-51 (world support) psql runs a script in the container as the login', async () => {
    await world.stateA();
    const ok = await world.psql(APP, DRIVE, 'select current_user;\n');
    expect(ok.exitCode).toBe(0);
    expect(ok.output).toContain('prb_app');
    const failed = await world.psql(APP, DRIVE, 'select 1 / 0;\nselect 2;\n');
    expect(failed.exitCode).not.toBe(0);
    expect(failed.output).toContain('division by zero');
  });

  it('TC-R1-03-51 (world support) appDb with a pool of 1 uses one connection as prb_app', async () => {
    await world.stateA();
    const db = world.appDb(DRIVE, 1);
    const read = async (): Promise<unknown> =>
      (
        await sql<{
          pid: number;
          user: string;
        }>`select pg_backend_pid() as pid, current_user as user`.execute(db)
      ).rows[0];
    const first = await read();
    expect(first).toMatchObject({ user: 'prb_app' });
    expect(await read()).toEqual(first);
    expect(world.appUrl).toContain('/prb_central');
    expect(world.urlFor('u', 'p', 'd')).toMatch(/^postgres(ql)?:\/\/u:p@.+\/d$/);
  });

  it('TC-R1-03-51 (world support) testFolder copies a migration folder with extra and edited files', async () => {
    const all = await testFolder(
      'drive',
      { '9001_test': 'select 1;' },
      { name: '0001_standard_schema', change: (text) => `${text}\n-- edited\n` },
    );
    expect((await readdir(all)).sort()).toEqual([
      '0001_standard_schema.sql',
      '0002_audit_log.sql',
      '0003_outbox_summary.sql',
      '0004_no_application_delete.sql',
      '0005_audit_delete_guard.sql',
      '0006_audit_redaction.sql',
      '9001_test.sql',
    ]);
    expect(await readFile(join(all, '0001_standard_schema.sql'), 'utf8')).toMatch(/-- edited\n$/);
    const only = await testFolder('central', {}, undefined, { only: ['0001_platform'] });
    expect(await readdir(only)).toEqual(['0001_platform.sql']);
  });

  it('TC-R1-03-51 (world support) rejection and sqlState', async () => {
    expect(await rejection(Promise.reject(new Error('x')))).toEqual(new Error('x'));
    expect(await rejection(rejection(Promise.resolve()))).toEqual(
      new Error('the call did not reject'),
    );
    expect(await sqlState(Promise.reject(new Error('x')))).toBeUndefined();
    await withAdmin(world, 'postgres', async (admin) => {
      expect(await sqlState(admin.query('select 1 / 0'))).toBe('22012');
    });
  });

  it('TC-R1-03-51 (world support) a second server keeps its address after stop and start', async () => {
    const second = await startSecondServer();
    const ping = async (): Promise<unknown> => {
      const client = new pg.Client({ connectionString: second.adminUrl });
      client.on('error', () => undefined);
      await client.connect();
      try {
        return (await client.query<{ one: number }>('select 1 as one')).rows[0]?.one;
      } finally {
        await client.end();
      }
    };
    try {
      expect(new URL(second.adminUrl).port).toBe(String(second.port));
      expect(await ping()).toBe(1);
      await second.stop();
      expect(await rejection(ping())).toBeInstanceOf(Error);
      await second.start();
      expect(await ping()).toBe(1);
    } finally {
      await second.remove();
    }
  });
});
