// R1-68 (planner decision D6): a transaction can write more than 1 audit_event row.
// addAuditEvent writes 1 more event in the transaction of withAudit or withAuditContext, with its
// own actor. withAuditContext sets the actor of the transaction and writes no event itself. The
// tests have the IDs of the test cases that need the 2 functions (TC-R1-68-17, -38, -41).
import { CTX1, driveDb, startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditError, addAuditEvent, withAudit, withAuditContext } from '../src/index.js';

const DRIVE = driveDb('drive_a');

type Row = Record<string, unknown>;

let world: AuditWorld;
let db: Kysely<unknown>;

beforeAll(async () => {
  world = await startAuditWorld();
  await world.stateA();
  db = world.appDb(DRIVE);
});

afterAll(async () => {
  await world.stop();
});

interface Counts {
  event: number;
  change: number;
}

async function counts(): Promise<Counts> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<Counts>(
      'select (select count(*) from audit_event)::int as event, (select count(*) from audit_change)::int as change',
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no row');
    return row;
  });
}

async function maxIds(): Promise<Counts> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<Counts>(
      'select (select coalesce(max(id), 0) from audit_event)::int as event, (select coalesce(max(id), 0) from audit_change)::int as change',
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no row');
    return row;
  });
}

async function eventsAfter(from: Counts): Promise<Row[]> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<Row>(
      'select txid::text as txid, actor_id, actor_role, action, object_type, object_id, old_value, new_value, ip, request_id from audit_event where id > $1 order by id',
      [from.event],
    );
    return result.rows;
  });
}

async function changesAfter(from: Counts): Promise<Row[]> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<Row>(
      "select txid::text as txid, table_name, operation, actor_id, actor_role from audit_change where id > $1 and table_name = 'application' order by id",
      [from.change],
    );
    return result.rows;
  });
}

let counter = 0;
function nextNo(): string {
  counter += 1;
  return `AC-${String(counter).padStart(4, '0')}`;
}

const SECOND = {
  actorId: null,
  actorRole: 'system',
  ip: null,
  action: 'a.two',
  objectType: 't',
  objectId: '7',
  oldValue: { s: 1 },
  newValue: { s: 2 },
  requestId: 'req-1',
} as const;

describe('R1-68 addAuditEvent and withAuditContext', () => {
  it('TC-R1-68-17 (audit) addAuditEvent writes a second event with its own actor in the transaction of withAudit', async () => {
    const from = await maxIds();
    await withAudit(db, { ...CTX1, action: 'a.one' }, async (trx) => {
      await sql`insert into application (application_no, name) values (${nextNo()}, ${'Test Name'})`.execute(
        trx,
      );
      await addAuditEvent(trx, SECOND);
    });
    const events = await eventsAfter(from);
    expect(events.map((e) => e.action)).toEqual(['a.two', 'a.one']);
    expect(new Set(events.map((e) => e.txid)).size).toBe(1);
    expect(events[0]).toMatchObject({
      actor_role: 'system',
      actor_id: null,
      ip: null,
      request_id: 'req-1',
      object_type: 't',
      object_id: '7',
      old_value: { s: 1 },
      new_value: { s: 2 },
    });
    expect(events[1]).toMatchObject({ actor_role: 'candidate', actor_id: CTX1.actorId });
    const changes = await changesAfter(from);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      txid: events[0]?.txid,
      operation: 'INSERT',
      actor_role: 'candidate',
      actor_id: CTX1.actorId,
    });

    // An error after addAuditEvent rolls back both events.
    const before = await counts();
    await expect(
      withAudit(db, { ...CTX1, action: 'a.one' }, async (trx) => {
        await sql`insert into application (application_no, name) values (${nextNo()}, ${'Test Name'})`.execute(
          trx,
        );
        await addAuditEvent(trx, SECOND);
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await counts()).toEqual(before);
  });

  it('TC-R1-68-38 (audit) withAuditContext writes no event when fn adds none', async () => {
    const before = await counts();
    const result = await withAuditContext(
      db,
      { actorId: null, actorRole: 'system', ip: null },
      async (trx) => (await sql<{ n: number }>`select 1::int as n`.execute(trx)).rows[0]?.n,
    );
    expect(result).toBe(1);
    expect(await counts()).toEqual(before);
  });

  it('TC-R1-68-41 (audit) withAuditContext with 2 events and 1 change: 1 txid, the change has the actor of the transaction', async () => {
    const from = await maxIds();
    await withAuditContext(
      db,
      { actorId: null, actorRole: 'system', ip: null, requestId: null },
      async (trx) => {
        await sql`insert into application (application_no, name) values (${nextNo()}, ${'Test Name'})`.execute(
          trx,
        );
        await addAuditEvent(trx, { ...SECOND, action: 'b.one' });
        await addAuditEvent(trx, { ...SECOND, action: 'b.two' });
      },
      { isolationLevel: 'read committed' },
    );
    const events = await eventsAfter(from);
    expect(events.map((e) => e.action)).toEqual(['b.one', 'b.two']);
    const changes = await changesAfter(from);
    expect(changes).toHaveLength(1);
    expect(new Set([...events, ...changes].map((r) => r.txid)).size).toBe(1);
    expect(changes[0]).toMatchObject({ actor_role: 'system', actor_id: null });
  });

  it('TC-R1-68-17 (audit) a bad context is refused before the insert', async () => {
    const before = await counts();
    await expect(
      withAuditContext(db, { actorId: null, actorRole: 'system', ip: null }, (trx) =>
        addAuditEvent(trx, { ...SECOND, actorRole: 'x' as 'system' }),
      ),
    ).rejects.toStrictEqual(new AuditError('invalid_actor_role'));
    await expect(
      withAuditContext(db, { actorId: null, actorRole: 'system', ip: null }, (trx) =>
        addAuditEvent(trx, { ...SECOND, newValue: new Map([['a', 1]]) }),
      ),
    ).rejects.toThrow(TypeError);
    expect(await counts()).toEqual(before);
  });
});
