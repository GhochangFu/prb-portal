// withAudit option newValue: the new_value of the audit_event row comes from the result of fn.
import { CTX1, driveDb, startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAudit } from '../src/index.js';

const DRIVE = driveDb('drive_a');

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

async function fresh(): Promise<Kysely<unknown>> {
  await world.stateA();
  return world.appDb(DRIVE);
}

interface Counts {
  application: number;
  event: number;
  change: number;
}

async function counts(): Promise<Counts> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<Counts>(
      'select (select count(*) from application)::int as application, (select count(*) from audit_event)::int as event, (select count(*) from audit_change)::int as change',
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no row');
    return row;
  });
}

async function lastNewValue(): Promise<unknown> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<{ new_value: unknown }>(
      'select new_value from audit_event order by id desc limit 1',
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no row');
    return row.new_value;
  });
}

describe('withAudit option newValue', () => {
  it('TC-R1-04-20 (withAudit) the option newValue gives new_value from the result of fn', async () => {
    const drive = await fresh();
    const result = await withAudit(
      drive,
      { ...CTX1, newValue: { a: 1 } },
      () => Promise.resolve(6),
      {
        newValue: (n) => ({ processed: n }),
      },
    );
    expect(result).toBe(6);
    expect(await lastNewValue()).toEqual({ processed: 6 });
  });

  it('TC-R1-04-20 (withAudit) without the option, context.newValue is stored as before', async () => {
    const drive = await fresh();
    await withAudit(drive, { ...CTX1, newValue: { a: 1 } }, () => Promise.resolve(6));
    expect(await lastNewValue()).toEqual({ a: 1 });
  });

  it('TC-R1-04-20 (withAudit) a result value that is not JSON rolls back', async () => {
    const drive = await fresh();
    const before = await counts();
    const error: unknown = await withAudit(
      drive,
      CTX1,
      async (trx) => {
        await sql`insert into application (application_no, name) values ('R-0001', 'Rahim Sk')`.execute(
          trx,
        );
        return 1;
      },
      { newValue: () => new Map() },
    ).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(TypeError);
    expect((error as TypeError).message).toBe('audit_value_not_json');
    expect(await counts()).toEqual(before);
  });
});

async function lastObjectId(): Promise<unknown> {
  return withAdmin(world, DRIVE, async (admin) => {
    const result = await admin.query<{ object_id: unknown }>(
      'select object_id from audit_event order by id desc limit 1',
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no row');
    return row.object_id;
  });
}

describe('withAudit option objectId', () => {
  it('R1-16 P8 the object ID of the event can come from the result', async () => {
    const drive = await fresh();
    const result = await withAudit(
      drive,
      { ...CTX1, objectId: 'before' },
      () => Promise.resolve({ id: '42' }),
      { objectId: (r) => r.id },
    );
    expect(result).toEqual({ id: '42' });
    expect(await lastObjectId()).toBe('42');

    await withAudit(drive, { ...CTX1, objectId: 'before' }, () => Promise.resolve({ id: '43' }));
    expect(await lastObjectId()).toBe('before');

    await withAudit(drive, { ...CTX1, objectId: 'before' }, () => Promise.resolve({ id: '44' }), {
      objectId: () => '',
    });
    expect(await lastObjectId()).toBeNull();

    const before = await counts();
    const error: unknown = await withAudit(
      drive,
      { ...CTX1, objectId: 'before' },
      async (trx) => {
        await sql`insert into application (application_no, name) values ('R-0002', 'Rahim Sk')`.execute(
          trx,
        );
        return { id: '45' };
      },
      {
        objectId: () => {
          throw new Error('no id');
        },
      },
    ).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toEqual(new Error('no id'));
    expect(await counts()).toEqual(before);
  });
});
