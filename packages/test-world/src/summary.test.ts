// Tests of the R1-04 support: state P, the fixtures F1 and F2, the helpers.
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { driveDb, withAdmin } from './clients.js';
import {
  addUnreadyDrives,
  auditCounts,
  CTX_C,
  F1,
  F2,
  GROUPS,
  insertApplications,
  type AuditedChange,
} from './summary.js';
import { startAuditWorld, type AuditWorld } from './world.js';

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

async function migrations(database: string): Promise<string[]> {
  return withAdmin(world, database, async (client) => {
    const found = await client.query<{ name: string }>(
      'select name from schema_migration order by name',
    );
    return found.rows.map((r) => r.name);
  });
}

describe('R1-04 test world support', () => {
  it('TC-R1-04-04 (world support) state P has only the files 0001 and 0002', async () => {
    await world.stateP();

    expect(await migrations('prb_central')).toEqual(['0001_platform', '0002_audit_log']);
    expect(await migrations(driveDb('drive_a'))).toEqual([
      '0001_standard_schema',
      '0002_audit_log',
    ]);
    const databases = await withAdmin(world, 'postgres', async (client) => {
      const found = await client.query<{ datname: string }>(
        "select datname from pg_database where datname like 'prb\\_%'",
      );
      return found.rows.map((r) => r.datname);
    });
    expect(databases).not.toContain(driveDb('drive_b'));
  });

  it('TC-R1-04-04 (world support) F1 and F2 are the rows of the test-case file', () => {
    expect(F1).toHaveLength(6);
    expect(F2).toHaveLength(2);
    expect(F1[3]?.district).toBe('পূর্ব মেদিনীপুর');
    expect(F1[4]).toMatchObject({ caste: null, gender: null, district: null, post: null });
    expect(GROUPS.G4).toEqual(['application', 'draft', null, null, null, null]);
  });

  it('TC-R1-04-04 (world support) addUnreadyDrives and auditCounts', async () => {
    await world.stateA();
    await addUnreadyDrives(world);

    const registry = await withAdmin(world, 'prb_central', async (client) => {
      const found = await client.query<{ drive_code: string; state: string }>(
        "select drive_code, state from drive_database where drive_code in ('drive_c1', 'drive_f1') order by drive_code",
      );
      return found.rows;
    });
    expect(registry).toEqual([
      { drive_code: 'drive_c1', state: 'creating' },
      { drive_code: 'drive_f1', state: 'failed' },
    ]);
    const counts = await auditCounts(world);
    expect(Object.keys(counts).sort()).toEqual([
      'prb_central',
      'prb_drive_drive_a',
      'prb_drive_drive_b',
    ]);
    for (const value of Object.values(counts)) {
      expect(typeof value.event).toBe('number');
      expect(typeof value.change).toBe('number');
    }
  });

  it('TC-R1-04-09 (world support) insertApplications makes 1 audited insert for each row', async () => {
    await world.stateA();
    // The 7 set_config calls of CTX_C (no device, no reason, no order number) in 1 transaction.
    const change: AuditedChange = (database, _objectId, fn) =>
      world
        .appDb(database)
        .transaction()
        .execute(async (trx) => {
          await sql`select set_config('prb.actor_id', ${CTX_C.actorId}, true), set_config('prb.actor_role', ${CTX_C.actorRole}, true), set_config('prb.ip', ${CTX_C.ip}, true), set_config('prb.device', ${''}, true), set_config('prb.request_id', ${CTX_C.requestId}, true), set_config('prb.reason', ${''}, true), set_config('prb.order_no', ${''}, true)`.execute(
            trx,
          );
          await fn(trx);
        });

    await insertApplications(change, driveDb('drive_a'), F1);

    const rows = await withAdmin(world, driveDb('drive_a'), async (client) => {
      const found = await client.query<{ id: number; name: string }>(
        'select id::int as id, name from application order by id',
      );
      return found.rows;
    });
    expect(rows).toEqual([1, 2, 3, 4, 5, 6].map((id) => ({ id, name: `Test A-000${String(id)}` })));
    const outbox = await withAdmin(world, driveDb('drive_a'), async (client) => {
      const found = await client.query<{ n: number }>(
        'select count(*)::int as n from summary_outbox',
      );
      return found.rows;
    });
    expect(outbox).toEqual([{ n: 6 }]);
  });
});
