// Tests of the R1-04 support: state P, the fixtures F1 and F2, the helpers. The test of
// insertApplications needs the new columns: Task 5 of R1-04 has it (TC-R1-04-09 world support).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { driveDb, withAdmin } from './clients.js';
import { addUnreadyDrives, auditCounts, F1, F2, GROUPS } from './summary.js';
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
});
