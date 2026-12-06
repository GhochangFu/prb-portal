import { ConfigError } from '@prb/config';
import { sql } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DriveNotFoundError,
  DriveNotReadyError,
  DriveUnavailableError,
  InvalidDriveCodeError,
  createDriveConnections,
  createDriveDatabase,
  loadDriveConnectionsConfig,
  type DriveConnections,
} from '../src/index.js';
import { inTestActor, setTestActorIn } from './support/actor.js';
import { driveSessions, waitForSleeper, withAdmin } from './support/clients.js';
import { startResetProxy } from './support/reset-proxy.js';
import { rejection } from './support/errors.js';
import { insertDriveRows } from './support/registry-rows.js';
import { startWorld, type World } from './support/world.js';

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

function connect(env: Record<string, string> = {}): DriveConnections {
  return createDriveConnections(
    loadDriveConnectionsConfig({ CENTRAL_DATABASE_URL: world.appUrl, ...env }),
  );
}

async function activity(client: pg.Client, datname: string): Promise<number> {
  const result = await client.query<{ n: number }>(
    "select count(*)::int as n from pg_stat_activity where datname = $1 and usename = 'prb_app'",
    [datname],
  );
  return result.rows[0]?.n ?? -1;
}

async function applicationNos(db: Awaited<ReturnType<DriveConnections['get']>>): Promise<string[]> {
  const rows = await db
    .selectFrom('application')
    .select('application_no')
    .orderBy(
      (eb) => eb.ref('application_no').$castTo<string>(),
      (ob) => ob.collate('C'),
    )
    .execute();
  return rows.map((r) => r.application_no);
}

describe('DriveConnections', () => {
  it('TC-R1-02-28 each drive gets its own database', async () => {
    await world.drives('drive_a', 'drive_b');
    const c = connect();
    try {
      const a = await c.get('drive_a');
      const b = await c.get('drive_b');
      await inTestActor(a, (trx) =>
        trx.insertInto('application').values({ application_no: 'A-0001', name: 'A' }).execute(),
      );
      await inTestActor(b, (trx) =>
        trx.insertInto('application').values({ application_no: 'B-0001', name: 'B' }).execute(),
      );
      expect(await applicationNos(a)).toEqual(['A-0001']);
      expect(await applicationNos(b)).toEqual(['B-0001']);
    } finally {
      await c.destroyAll();
    }
  });

  it('TC-R1-02-30 refuses an unknown drive and a drive code with SQL in it', async () => {
    await world.drives('drive_a');
    // The database exists, so a wrong connect would work and count a session.
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_no_such_drive owner prb_owner');
    });
    const before = await driveSessions(world);
    expect(Object.keys(before)).toContain('prb_drive_no_such_drive');
    const c = connect();
    try {
      const unknown = await rejection(c.get('no_such_drive'));
      expect(unknown).toBeInstanceOf(DriveNotFoundError);
      expect((unknown as DriveNotFoundError).code).toBe('drive_not_found');
      const injected = await rejection(c.get('x; drop table application'));
      expect(injected).toBeInstanceOf(InvalidDriveCodeError);
      expect((injected as InvalidDriveCodeError).code).toBe('invalid_drive_code');
      expect(await driveSessions(world)).toEqual(before);
      await withAdmin(world, 'prb_drive_drive_a', async (client) => {
        const table = await client.query<{ n: number }>(
          "select count(*)::int as n from pg_tables where schemaname = 'public' and tablename = 'application'",
        );
        expect(table.rows[0]?.n).toBe(1);
      });
    } finally {
      await c.destroyAll();
    }
  });

  it('TC-R1-02-31 refuses a drive that is not ready', async () => {
    await world.stateC();
    await insertDriveRows(world, [
      ['drive_c1', 'creating'],
      ['drive_f1', 'failed'],
    ]);
    // The databases exist, so a wrong connect would work and count a session.
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_c1 owner prb_owner');
      await client.query('create database prb_drive_drive_f1 owner prb_owner');
    });
    const before = await driveSessions(world);
    expect(Object.keys(before)).toEqual(['prb_drive_drive_c1', 'prb_drive_drive_f1']);
    const c = connect();
    try {
      for (const code of ['drive_c1', 'drive_f1']) {
        const error = await rejection(c.get(code));
        expect(error).toBeInstanceOf(DriveNotReadyError);
        expect((error as DriveNotReadyError).code).toBe('drive_not_ready');
      }
      expect(await driveSessions(world)).toEqual(before);
    } finally {
      await c.destroyAll();
    }
  });

  it('TC-R1-02-32 the drive connection uses the login of the setting', async () => {
    await world.drives('drive_a');
    const c = connect();
    try {
      const result = await sql<{
        current_user: string;
        session_user: string;
      }>`select current_user, session_user`.execute(await c.get('drive_a'));
      expect(result.rows).toEqual([{ current_user: 'prb_app', session_user: 'prb_app' }]);
    } finally {
      await c.destroyAll();
    }
  });

  it('TC-R1-02-33 a connection lost inside a transaction gives DriveUnavailableError', async () => {
    await world.stateC();
    // drive_p is reached through a proxy, which resets the connection while it is in use.
    const proxy = await startResetProxy(world);
    try {
      await createDriveDatabase(
        { code: 'drive_p', host: proxy.host, port: proxy.port },
        { url: world.migratorUrl },
      );
      const c = connect();
      try {
        const db = await c.get('drive_p');
        const run = rejection(
          db.transaction().execute(async (trx) => {
            await sql`select pg_sleep(30)`.execute(trx);
          }),
        );
        await waitForSleeper(world, 'prb_app');
        proxy.resetAll();
        expect(await run).toBeInstanceOf(DriveUnavailableError);
      } finally {
        await waitForSleeper(world, 'prb_app', true).catch(() => undefined);
        await c.destroyAll();
      }
    } finally {
      await proxy.close();
    }
  });

  it('TC-R1-02-34 a drive pool has DRIVE_POOL_MAX connections at most', async () => {
    expect(loadDriveConnectionsConfig({ CENTRAL_DATABASE_URL: world.appUrl }).drivePoolMax).toBe(5);
    for (const value of ['0', '51', 'x']) {
      const error = await rejection(
        Promise.resolve().then(() =>
          loadDriveConnectionsConfig({ CENTRAL_DATABASE_URL: world.appUrl, DRIVE_POOL_MAX: value }),
        ),
      );
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).variables).toEqual(['DRIVE_POOL_MAX']);
    }

    await world.drives('drive_a');
    const c = connect({ DRIVE_POOL_MAX: '2' });
    try {
      const db = await c.get('drive_a');
      let largest = 0;
      await withAdmin(world, 'postgres', async (client) => {
        const state = { running: true };
        const sampler = (async () => {
          while (state.running) {
            largest = Math.max(largest, await activity(client, 'prb_drive_drive_a'));
            await new Promise((r) => setTimeout(r, 50));
          }
        })();
        try {
          const queries = Array.from({ length: 5 }, () => sql`select pg_sleep(0.3)`.execute(db));
          const results = await Promise.all(queries);
          expect(results).toHaveLength(5);
        } finally {
          state.running = false;
          await sampler;
        }
      });
      expect(largest).toBeGreaterThanOrEqual(1);
      expect(largest).toBeLessThanOrEqual(2);
    } finally {
      await c.destroyAll();
    }
  });

  it('TC-R1-02-35 destroyAll closes each connection', async () => {
    await world.drives('drive_a', 'drive_b');
    const c = connect();
    try {
      await sql`select 1`.execute(await c.get('drive_a'));
      await sql`select 1`.execute(await c.get('drive_b'));
    } finally {
      await c.destroyAll();
    }
    await new Promise((r) => setTimeout(r, 2000));
    await withAdmin(world, 'postgres', async (client) => {
      expect(await activity(client, 'prb_drive_drive_a')).toBe(0);
      expect(await activity(client, 'prb_drive_drive_b')).toBe(0);
    });
  });

  it('TC-R1-02-36 a new drive is usable with no restart', async () => {
    await world.stateC();
    const c = connect();
    try {
      await createDriveDatabase({ code: 'drive_new' }, { url: world.migratorUrl });
      const db = await c.get('drive_new');
      const row = await db
        .selectFrom('application')
        .select((eb) => eb.fn.countAll<string>().as('n'))
        .executeTakeFirstOrThrow();
      expect(Number(row.n)).toBe(0);
    } finally {
      await c.destroyAll();
    }
  });

  it('TC-R1-02-37 values with SQL text in them stay values', async () => {
    await world.drives('drive_a');
    const c = connect();
    try {
      const db = await c.get('drive_a');
      const name = "Rahim'); drop table application; --";
      const extra = { note: "'; delete from application; --" };
      await inTestActor(db, (trx) =>
        trx
          .insertInto('application')
          .values({ application_no: 'A-0009', name, extra_fields: extra })
          .execute(),
      );
      const rows = await db
        .selectFrom('application')
        .select(['application_no', 'name', 'extra_fields'])
        .execute();
      expect(rows).toEqual([{ application_no: 'A-0009', name, extra_fields: extra }]);
    } finally {
      await c.destroyAll();
    }
  });
  it('TC-R1-02-28 a drive instance supports savepoints in a controlled transaction', async () => {
    await world.drives('drive_a');
    const c = connect();
    try {
      const db = await c.get('drive_a');
      const trx = await db.startTransaction().execute();
      await setTestActorIn(trx);
      await trx.insertInto('application').values({ application_no: 'A-0001', name: 'A' }).execute();
      const inner = await trx.savepoint('sp1').execute();
      await inner
        .insertInto('application')
        .values({ application_no: 'A-0002', name: 'B' })
        .execute();
      await inner.rollbackToSavepoint('sp1').execute();
      await inner.releaseSavepoint('sp1').execute();
      await inner.commit().execute();
      expect(await applicationNos(db)).toEqual(['A-0001']);
    } finally {
      await c.destroyAll();
    }
  });

  it('TC-R1-02-28 an abort signal cancels a running query on a drive instance', async () => {
    await world.drives('drive_a');
    const c = connect();
    try {
      const db = await c.get('drive_a');
      const controller = new AbortController();
      setTimeout(() => {
        controller.abort(new Error('stop'));
      }, 300);
      const started = Date.now();
      const error = await rejection(
        sql`select pg_sleep(20)`.execute(db, {
          signal: controller.signal,
          inflightQueryAbortStrategy: 'cancel query',
        }),
      );
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('stop');
      expect(Date.now() - started).toBeLessThan(5000);
      // The server stops the query: no pg_sleep stays active.
      await withAdmin(world, 'postgres', async (client) => {
        let active = 1;
        for (let i = 0; i < 40 && active > 0; i += 1) {
          const result = await client.query<{ n: number }>(
            "select count(*)::int as n from pg_stat_activity where datname = 'prb_drive_drive_a' and state = 'active' and query like 'select pg_sleep%'",
          );
          active = result.rows[0]?.n ?? -1;
          if (active > 0) await new Promise((r) => setTimeout(r, 100));
        }
        expect(active).toBe(0);
      });
    } finally {
      await c.destroyAll();
    }
  });
});
