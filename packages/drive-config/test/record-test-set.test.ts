// Tests of the test candidate file that `drive-config record` stores with a version, in the
// insert-only table drive_config_test_set (R1-29, design §8.4 point 2).
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACTOR,
  FULL_FEE_16000,
  REASON,
  record,
  removeTrees,
  sampleWithFee,
  setFullFee,
  tree,
} from './support/record.js';
import { CODE, configPath, testPoint } from './support/trees.js';
import { startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

let world: ConfigWorld;

beforeAll(async () => {
  world = await startConfigWorld();
}, 180_000);

afterAll(async () => {
  await removeTrees();
  await world.stop();
});

beforeEach(async () => {
  await world.stateC();
});

interface SetRow {
  drive_code: string;
  version: number;
  candidates: string;
  open_points: string | null;
  text: string;
}

interface SetCounts {
  sets: number;
  setChanges: number;
  setEvents: number;
}

const POINTS = [testPoint('O1')];

function setRows(): Promise<SetRow[]> {
  return withClient(world.admin('prb_central'), async (client) => {
    const result = await client.query<SetRow>(
      'select s.*, row_to_json(s)::text as text from drive_config_test_set s order by drive_code, version',
    );
    return result.rows;
  });
}

function setCounts(): Promise<SetCounts> {
  return withClient(world.admin('prb_central'), async (client) => {
    const result = await client.query<SetCounts>(
      'select (select count(*) from drive_config_test_set)::int as sets, (select count(*) from audit_change where table_name = \'drive_config_test_set\')::int as "setChanges", (select count(*) from audit_event where action = \'drive_config.test_set_recorded\')::int as "setEvents"',
    );
    const [row] = result.rows;
    if (row === undefined) {
      throw new Error('no count row');
    }
    return row;
  });
}

function candidateFile(root: string): string {
  return readFileSync(configPath(root).replace(/\.json$/, '.candidates.json'), 'utf8');
}

describe('drive-config record and the test set', () => {
  it('TC-R1-29-20 (record) the record stores the candidate file text with the version', async () => {
    const root = await tree([{}], POINTS);
    const run = await record(world.migratorUrl, root, 'kp_cons_2024', 1);
    expect(run.code).toBe(0);
    const rows = await setRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ drive_code: CODE, version: 1 });
    expect(rows[0]?.candidates).toBe(candidateFile(root));
    expect(rows[0]?.open_points).toBe(readFileSync(`${root}/open-points.json`, 'utf8'));

    const ids = await withClient(world.admin('prb_central'), async (client) => {
      const result = await client.query<{ table_name: string; txid: string }>(
        "select table_name, txid::text from audit_change where table_name in ('drive_config_version', 'drive_config_test_set')",
      );
      const events = await client.query<{ txid: string }>(
        "select txid::text from audit_event where action = 'drive_config.recorded'",
      );
      return { changes: result.rows, events: events.rows };
    });
    expect(ids.events).toHaveLength(1);
    expect(ids.changes.map((row) => row.table_name).sort()).toEqual([
      'drive_config_test_set',
      'drive_config_version',
    ]);
    for (const change of ids.changes) {
      expect(change.txid).toBe(ids.events[0]?.txid);
    }
  });

  it('TC-R1-29-20 (record, no open points) the open points column is null', async () => {
    const root = await tree();
    expect((await record(world.migratorUrl, root)).code).toBe(0);
    const rows = await setRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.candidates).toBe(candidateFile(root));
    expect(rows[0]?.open_points).toBeNull();
  });

  it('TC-R1-29-20 (record again) a second record of the same version writes nothing', async () => {
    const root = await tree([{}], POINTS);
    expect((await record(world.migratorUrl, root)).code).toBe(0);
    const before = { all: await world.counts(), set: await setCounts(), rows: await setRows() };
    const again = await record(world.migratorUrl, root);
    expect(again.code).toBe(0);
    expect(again.out).toEqual(['drive kp_cons_2024 version 1: already recorded']);
    expect(await world.counts()).toEqual(before.all);
    expect(await setCounts()).toEqual(before.set);
    expect(await setRows()).toEqual(before.rows);
  });

  it('TC-R1-29-20 (backfill) a version with no stored set gets it at the next record', async () => {
    const root = await tree([{}], POINTS);
    expect((await record(world.migratorUrl, root)).code).toBe(0);
    const [stored] = await setRows();
    const versionBefore = await withClient(world.admin('prb_central'), async (client) => {
      await client.query('set session_replication_role = replica');
      await client.query('delete from drive_config_test_set');
      const result = await client.query<{ text: string }>(
        'select row_to_json(v)::text as text from drive_config_version v',
      );
      return result.rows;
    });
    expect(await setRows()).toEqual([]);
    const before = await world.counts();

    const run = await record(world.migratorUrl, root);
    expect(run.code).toBe(0);
    expect(run.out).toEqual(['drive kp_cons_2024 version 1: already recorded']);
    const rows = await setRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.candidates).toBe(stored?.candidates);
    expect(rows[0]?.open_points).toBe(stored?.open_points);
    const after = await world.counts();
    expect(after.auditEvents).toBe(before.auditEvents + 1);
    expect(after.recordEvents).toBe(before.recordEvents);
    expect(after.versionRows).toBe(before.versionRows);
    const events = await withClient(world.admin('prb_central'), async (client) => {
      const result = await client.query<{
        object_id: string;
        actor_id: string;
        actor_role: string;
        reason: string;
      }>(
        "select object_id, actor_id, actor_role, reason from audit_event where action = 'drive_config.test_set_recorded'",
      );
      const version = await client.query<{ text: string }>(
        'select row_to_json(v)::text as text from drive_config_version v',
      );
      return { events: result.rows, version: version.rows };
    });
    expect(events.events).toEqual([
      { object_id: 'kp_cons_2024/1', actor_id: ACTOR, actor_role: 'system', reason: REASON },
    ]);
    expect(events.version).toEqual(versionBefore);
  });

  it('TC-R1-29-20 (backfill, other content) the R1-10 error stays and no set row is written', async () => {
    const root = await tree([{}], POINTS);
    expect((await record(world.migratorUrl, root)).code).toBe(0);
    await withClient(world.admin('prb_central'), async (client) => {
      await client.query('set session_replication_role = replica');
      await client.query('delete from drive_config_test_set');
    });
    const other = await tree([
      {
        edit: (config) => {
          setFullFee(config, 16000);
        },
        candidates: [sampleWithFee(FULL_FEE_16000)],
      },
    ]);
    const before = await world.counts();
    const run = await record(world.migratorUrl, other);
    expect(run.code).toBe(1);
    expect(run.err).toEqual(['drive kp_cons_2024 version 1: version_conflict']);
    expect(await setRows()).toEqual([]);
    expect(await world.counts()).toEqual(before);
  });

  it('TC-R1-29-20 (failure) a failed insert of the set leaves no version row', async () => {
    // The loader refuses a candidate file of 8388609 bytes before any connection, so the test
    // makes the insert fail with a trigger that the superuser adds to the table.
    await withClient(world.admin('prb_central'), async (client) => {
      await client.query(
        "create function fail_set() returns trigger language plpgsql as $$ begin raise exception 'set_failed'; end $$",
      );
      await client.query(
        'create trigger fail_set before insert on drive_config_test_set for each row execute function fail_set()',
      );
    });
    const root = await tree();
    const before = await world.counts();
    const run = await record(world.migratorUrl, root);
    expect(run.code).toBe(1);
    expect(run.err).toEqual(['drive kp_cons_2024 version 1: record_failed (SQLSTATE P0001)']);
    expect(await setRows()).toEqual([]);
    const after = await world.counts();
    expect(after.versionRows).toBe(before.versionRows);
    expect(after.versionChanges).toBe(before.versionChanges);
    expect(after.recordEvents).toBe(before.recordEvents);
  });

  it('TC-R1-29-20 (open points not UTF-8) the record refuses the run and writes nothing', async () => {
    const root = await tree([{}], POINTS);
    // 1 byte that is not UTF-8 in the open point list.
    await writeFile(join(root, 'open-points.json'), Uint8Array.from([0x7b, 0xff, 0x7d]));
    const before = await world.counts();
    const run = await record(world.migratorUrl, root);
    expect(run.code).toBe(1);
    expect(run.err).toEqual(['openPoints: invalid_encoding']);
    expect(await setRows()).toEqual([]);
    expect(await setCounts()).toEqual({ sets: 0, setChanges: 0, setEvents: 0 });
    expect(await world.counts()).toEqual(before);
  });
});
