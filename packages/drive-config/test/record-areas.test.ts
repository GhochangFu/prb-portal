// R1-87 planner decision P3: `drive-config record` checks each code of `rules.profileAreas`
// against the master tables of prb_central, after the login check and before the drive database
// is made. A refused file writes no row (design §8.4, §14, §16).
import { readFileSync } from 'node:fs';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { loadDriveConfig } from '@prb/drives';
import { loadMasters } from '@prb/profile';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { expectSafeOutput, record, removeTrees, tree } from './support/record.js';
import { configPath } from './support/trees.js';
import type { JsonObject } from './support/trees.js';
import { MIGRATOR_PASSWORD, startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

const AREA_DRIVE = 't_area_2024';

let world: ConfigWorld;

beforeAll(async () => {
  world = await startConfigWorld();
}, 180_000);

afterAll(async () => {
  await removeTrees();
  await world.stop();
});

/** A small masters text: the state IN-WB, the district 8, the subdivisions 55 and 57. */
function mastersText(active55 = true): string {
  return JSON.stringify({
    states: [{ code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true }],
    commissionerates: [],
    districts: [{ code: '8', nameEn: 'Darjeeling', nameBn: 'Darjeeling', active: true }],
    subdivisions: [
      {
        code: '55',
        districtCode: '8',
        nameEn: 'Darjeeling',
        nameBn: 'দার্জিলিং',
        active: active55,
      },
      { code: '57', districtCode: '8', nameEn: 'Siliguri', nameBn: 'Siliguri', active: true },
    ],
    policeStations: [
      { code: '427', subdivisionCode: '55', nameEn: 'Sadar', nameBn: 'Sadar', active: true },
      {
        code: '433',
        subdivisionCode: '57',
        nameEn: 'Khoribari',
        nameBn: 'Khoribari',
        active: true,
      },
    ],
  });
}

async function seedMasters(text: string): Promise<void> {
  const db = openDatabase<unknown>(parseConnectionUrl(world.migratorUrl), 1);
  try {
    await loadMasters(db, { fileText: text, reason: 'R1-87 test' });
  } finally {
    await db.destroy();
  }
}

beforeEach(async () => {
  await world.stateC();
  await seedMasters(mastersText());
});

/** The exam 32 copy `t_area_2024` with a yes_no field `hill_area` and the given subdivisions. */
function areaTree(subdivisions: string[]): Promise<string> {
  return tree([
    {
      code: AREA_DRIVE,
      edit: (config: JsonObject) => {
        const rules = config.rules as JsonObject;
        const form = rules.form as { sections: { id: string }[]; fields: unknown[] };
        form.fields.push({
          id: 'hill_area',
          section: form.sections[0]?.id ?? 'personal',
          type: 'yes_no',
          required: false,
          label: { en: 'Permanent address in a hill area', bn: 'স্থায়ী ঠিকানা পার্বত্য এলাকায়' },
        });
        rules.profileAreas = [{ field: 'hill_area', districts: [], subdivisions }];
      },
    },
  ]);
}

function databases(name: string): Promise<string[]> {
  return withClient(world.admin('postgres'), async (client) => {
    const result = await client.query<{ datname: string }>(
      'select datname from pg_database where datname = $1',
      [name],
    );
    return result.rows.map((row) => row.datname);
  });
}

describe('R1-87 P3 drive-config record and the master tables', () => {
  it('R1-87 P3 record refuses a code that is not in the master tables', async () => {
    const before = await world.counts();
    const run = await record(world.migratorUrl, await areaTree(['55', '999']), AREA_DRIVE);
    expect(run.code).toBe(1);
    expect(run.out).toStrictEqual([]);
    expect(run.err).toStrictEqual(['rules.profileAreas[0].subdivisions[1]: unknown_code']);
    const after = await world.counts();
    expect(after.registryRows).toBe(before.registryRows);
    expect(after.versionRows).toBe(before.versionRows);
    expect(after.auditEvents).toBe(before.auditEvents);
    expect(after.auditChanges).toBe(before.auditChanges);
    expect(await databases(`prb_drive_${AREA_DRIVE}`)).toStrictEqual([]);
  });

  it('R1-87 P3 record accepts known codes and writes the audit row', async () => {
    const root = await areaTree(['55']);
    const run = await record(world.migratorUrl, root, AREA_DRIVE);
    expect(run.code).toBe(0);
    const path = configPath(root, AREA_DRIVE);
    const loaded = loadDriveConfig(new Uint8Array(readFileSync(path)), path);
    if (!loaded.ok) {
      expect.fail(JSON.stringify(loaded.errors));
    }
    const rows = await withClient(world.admin('prb_central'), async (client) => {
      const versions = await client.query<{ n: number }>(
        'select count(*)::int as n from drive_config_version where drive_code = $1',
        [AREA_DRIVE],
      );
      const events = await client.query<{ new_value: Record<string, unknown> }>(
        "select new_value from audit_event where action = 'drive_config.recorded'",
      );
      return { versions: versions.rows[0]?.n, events: events.rows };
    });
    expect(rows.versions).toBe(1);
    expect(rows.events).toHaveLength(1);
    expect(rows.events[0]?.new_value.contentHash).toBe(loaded.contentHash);
  });

  it('R1-87 P3 a code that is not active is a known code', async () => {
    await seedMasters(mastersText(false));
    const run = await record(world.migratorUrl, await areaTree(['55']), AREA_DRIVE);
    expect(run.code).toBe(0);
  });

  it('R1-87 P3 the output of a refused record has no secret and no SQL text', async () => {
    const run = await record(world.migratorUrl, await areaTree(['55', '999']), AREA_DRIVE);
    expect(run.code).toBe(1);
    expectSafeOutput(run, [MIGRATOR_PASSWORD]);
  });
});
