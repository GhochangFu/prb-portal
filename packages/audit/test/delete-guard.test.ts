// R1-42: a DELETE and a TRUNCATE in withAudit record the person in audit_change, for prb_app and
// for a privileged login (migration 0005, trigger audit_delete_guard). The hash chain check still
// passes after them.
import {
  MIGRATOR,
  driveDb,
  rejection,
  startAuditWorld,
  withAdmin,
  type AuditWorld,
} from '@prb/test-world';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkAuditChain, withAudit, type AuditContext } from '../src/index.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');
const RS = 'Duplicate row, order PRB/2026/17';

const CTX_A: AuditContext = {
  actorId: 'adm-0007',
  actorRole: 'prb_admin',
  action: 'drive_statistic.delete',
  objectType: 'drive_statistic',
  objectId: 'ds1',
  ip: '203.0.113.9',
  device: 'Mozilla/5.0 (X11; Linux x86_64)',
  requestId: 'req-0042',
  reason: 'Wrong group, order PRB/2026/17',
  orderNo: 'PRB/2026/17',
};
const CTX_S: AuditContext = {
  ...CTX_A,
  actorRole: 'super_admin',
  action: 'application.delete',
  objectType: 'application',
  objectId: 'A-0001',
};
const ACTOR_S = {
  actor_id: 'adm-0007',
  actor_role: 'super_admin',
  ip: '203.0.113.9',
  device: 'Mozilla/5.0 (X11; Linux x86_64)',
  request_id: 'req-0042',
  reason: 'Wrong group, order PRB/2026/17',
  order_no: 'PRB/2026/17',
};

type Row = Record<string, unknown>;

let world: AuditWorld;
const pools: Kysely<unknown>[] = [];

beforeAll(async () => {
  world = await startAuditWorld();
  await world.stateA();
});

afterAll(async () => {
  await Promise.all(pools.map((db) => db.destroy()));
  await world.stop();
});

function migratorDb(database: string): Kysely<unknown> {
  const pool = new pg.Pool({
    connectionString: world.urlFor(MIGRATOR.user, MIGRATOR.password, database),
    max: 1,
  });
  pool.on('error', () => undefined);
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  pools.push(db);
  return db;
}

async function maxId(database: string, table: 'audit_event' | 'audit_change'): Promise<number> {
  return withAdmin(world, database, async (c) => {
    const r =
      table === 'audit_event'
        ? await c.query<{ id: number }>('select coalesce(max(id), 0)::int as id from audit_event')
        : await c.query<{ id: number }>('select coalesce(max(id), 0)::int as id from audit_change');
    return r.rows[0]?.id ?? 0;
  });
}

async function rowsAfter(
  database: string,
  table: 'audit_event' | 'audit_change',
  id: number,
): Promise<Row[]> {
  return withAdmin(world, database, async (c) => {
    const r =
      table === 'audit_event'
        ? await c.query<Row>(
            'select *, host(ip) as ip from audit_event where id > $1 order by id',
            [id],
          )
        : await c.query<Row>(
            'select *, host(ip) as ip from audit_change where id > $1 order by id',
            [id],
          );
    return r.rows;
  });
}

async function statisticId(gender: string): Promise<string> {
  return withAdmin(world, CENTRAL, async (c) => {
    const r = await c.query<{ id: string }>(
      "select id::text as id from drive_statistic where drive_code = 'drive_a' and gender = $1",
      [gender],
    );
    return r.rows[0]?.id ?? '';
  });
}

// G1: 2 statistic rows and 1 run row of drive_a, and the applications A-0001 and A-0002.
async function seed(): Promise<void> {
  const setup = (c: pg.Client): Promise<unknown> =>
    c.query(
      "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
    );
  await withAdmin(world, CENTRAL, async (c) => {
    await c.query('begin');
    await setup(c);
    await c.query('delete from drive_statistic');
    await c.query('delete from drive_statistic_run');
    await c.query(
      "insert into drive_statistic (drive_code, stage, gender, application_count) values ('drive_a', 'applied', 'M', 3), ('drive_a', 'applied', 'F', 2)",
    );
    await c.query(
      "insert into drive_statistic_run (drive_code, calculated_at, application_count, group_count) values ('drive_a', now(), 5, 2)",
    );
    await c.query('commit');
  });
  await withAdmin(world, DRIVE, async (c) => {
    await c.query('begin');
    await setup(c);
    await c.query('delete from application');
    await c.query(
      "insert into application (application_no, name) values ('A-0001', 'Rahim Sk'), ('A-0002', 'রহিম শেখ')",
    );
    await c.query('commit');
  });
}

describe('R1-42 withAudit and the delete guard', () => {
  beforeEach(seed);

  it('TC-R1-42-13 prb_app deletes in withAudit and audit_change has the actor', async () => {
    const ds1 = await statisticId('M');
    const change = await maxId(CENTRAL, 'audit_change');
    const event = await maxId(CENTRAL, 'audit_event');
    await withAudit(world.appDb(CENTRAL), CTX_A, async (trx) => {
      const r = await sql`delete from drive_statistic where id = ${ds1}::bigint`.execute(trx);
      expect(Number(r.numAffectedRows)).toBe(1);
    });
    const rows = await rowsAfter(CENTRAL, 'audit_change', change);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ...ACTOR_S,
      actor_role: 'prb_admin',
      table_name: 'drive_statistic',
      operation: 'DELETE',
      row_key: { id: Number(ds1) },
      old_row: expect.objectContaining({ gender: 'M' }) as unknown,
      new_row: null,
      db_user: 'prb_app',
    });
    const events = await rowsAfter(CENTRAL, 'audit_event', event);
    expect(events.map((e) => e.action)).toEqual(['drive_statistic.delete']);
  });

  it('TC-R1-42-14 prb_app with the role system and no actor deletes in withAudit', async () => {
    const ds2 = await statisticId('F');
    const change = await maxId(CENTRAL, 'audit_change');
    await withAudit(
      world.appDb(CENTRAL),
      { actorId: null, actorRole: 'system', ip: null, action: 'drive_statistic.delete' },
      async (trx) => {
        await sql`delete from drive_statistic where id = ${ds2}::bigint`.execute(trx);
      },
    );
    const rows = await rowsAfter(CENTRAL, 'audit_change', change);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      operation: 'DELETE',
      db_user: 'prb_app',
      actor_role: 'system',
      actor_id: null,
      reason: null,
    });
  });

  it('TC-R1-42-15 prb_migrator deletes an application in withAudit and the person is recorded', async () => {
    const change = await maxId(DRIVE, 'audit_change');
    const event = await maxId(DRIVE, 'audit_event');
    await withAudit(migratorDb(DRIVE), CTX_S, async (trx) => {
      const r = await sql`delete from application where application_no = ${'A-0001'}`.execute(trx);
      expect(Number(r.numAffectedRows)).toBe(1);
    });
    const rows = await rowsAfter(DRIVE, 'audit_change', change);
    expect(rows.map((r) => [r.table_name, r.operation])).toEqual([
      ['application', 'DELETE'],
      ['summary_outbox', 'INSERT'],
    ]);
    expect(rows[0]).toMatchObject({
      ...ACTOR_S,
      old_row: expect.objectContaining({ application_no: 'A-0001' }) as unknown,
      db_user: 'prb_migrator',
    });
    expect(rows[1]).toMatchObject({
      db_user: 'prb_migrator',
      actor_id: null,
      actor_role: null,
      ip: null,
      device: null,
      request_id: null,
      reason: null,
      order_no: null,
    });
    const events = await rowsAfter(DRIVE, 'audit_event', event);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: 'application.delete', db_user: 'prb_migrator' });
  });

  it('TC-R1-42-18 prb_migrator truncates in withAudit and the person is recorded', async () => {
    const change = await maxId(CENTRAL, 'audit_change');
    const event = await maxId(CENTRAL, 'audit_event');
    await withAudit(migratorDb(CENTRAL), CTX_S, async (trx) => {
      await sql`truncate drive_statistic_run`.execute(trx);
    });
    const left = await withAdmin(world, CENTRAL, (c) =>
      c.query('select 1 from drive_statistic_run'),
    );
    expect(left.rows).toEqual([]);
    const rows = await rowsAfter(CENTRAL, 'audit_change', change);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ...ACTOR_S,
      table_name: 'drive_statistic_run',
      operation: 'TRUNCATE',
      db_user: 'prb_migrator',
    });
    expect(await rowsAfter(CENTRAL, 'audit_event', event)).toHaveLength(1);
  });

  it('TC-R1-42-03 withAudit cannot give prb_app a TRUNCATE', async () => {
    const event = await maxId(CENTRAL, 'audit_event');
    const error = (await rejection(
      withAudit(world.appDb(CENTRAL), CTX_A, async (trx) => {
        await sql`truncate drive_statistic`.execute(trx);
      }),
    )) as pg.DatabaseError;
    expect(error.code).toBe('42501');
    expect(error.message).toBe('permission denied for table drive_statistic');
    expect(await rowsAfter(CENTRAL, 'audit_event', event)).toEqual([]);
  });

  it('TC-R1-42-66 the chain check passes after privileged deletes and truncates', async () => {
    await withAudit(migratorDb(DRIVE), CTX_S, async (trx) => {
      await sql`delete from application where application_no = ${'A-0001'}`.execute(trx);
    });
    await withAdmin(world, DRIVE, async (c) => {
      await c.query('begin');
      await c.query(
        "select set_config('prb.actor_id', 'adm-0007', true), set_config('prb.actor_role', 'super_admin', true), set_config('prb.reason', $1, true)",
        [RS],
      );
      // R1-16 (review fix 6): application_draft has a foreign key to application. R1-17:
      // application_document and application_message also have one. R1-68: application_hold also.
      // R1-22: application_edit also.
      await c.query(
        'truncate application, application_document, application_draft, application_edit, application_hold, application_message',
      );
      await c.query('commit');
    });
    await withAdmin(world, CENTRAL, async (c) => {
      await c.query('begin');
      await c.query(
        "select set_config('prb.actor_id', 'adm-0008', true), set_config('prb.actor_role', 'prb_admin', true), set_config('prb.reason', $1, true)",
        [RS],
      );
      await c.query("delete from drive_statistic where drive_code = 'drive_a'");
      await c.query('commit');
    });
    await world.link();
    for (const database of [CENTRAL, DRIVE]) {
      for (const table of ['audit_event', 'audit_change'] as const) {
        const result = await checkAuditChain({ url: world.appUrl, database, table });
        expect(result.status, `${database} ${table}`).toBe('ok');
      }
      const unlinked = await withAdmin(world, database, (c) =>
        c.query("select 1 from audit_change where seq is null and actor_id like 'adm-%'"),
      );
      expect(unlinked.rows).toEqual([]);
    }
  });
});
