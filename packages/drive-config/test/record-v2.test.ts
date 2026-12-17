// Tests of `drive-config record` with the committed `v2` files of the 2024 drives (R1-61): the
// record of a second version, its refusals and the repeat (design §8.4 items 3 and 5).
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ACTOR, REASON, record, removeTrees } from './support/record.js';
import { REPO_DRIVES_ROOT } from './support/trees.js';
import { startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

let world: ConfigWorld;
const copies: string[] = [];

beforeAll(async () => {
  world = await startConfigWorld();
}, 180_000);

afterAll(async () => {
  await removeTrees();
  for (const root of copies.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
  await world.stop();
});

beforeEach(async () => {
  await world.stateC();
});

interface VersionRow {
  version: number;
  content_hash: string;
  content: string;
  text: string;
}

interface Counts {
  versions: number;
  sets: number;
  changes: number;
  events: number;
}

const KP = 'kp_cons_2024';
const WBP = 'wbp_cons_2024';

function versionRows(code: string): Promise<VersionRow[]> {
  return withClient(world.admin('prb_central'), async (client) => {
    const result = await client.query<VersionRow>(
      'select v.version, v.content_hash, v.content, row_to_json(v)::text as text from drive_config_version v where drive_code = $1 order by version',
      [code],
    );
    return result.rows;
  });
}

function counts(): Promise<Counts> {
  return withClient(world.admin('prb_central'), async (client) => {
    const result = await client.query<Counts>(
      'select (select count(*) from drive_config_version)::int as versions, (select count(*) from drive_config_test_set)::int as sets, (select count(*) from audit_change)::int as changes, (select count(*) from audit_event)::int as events',
    );
    const [row] = result.rows;
    if (row === undefined) {
      throw new Error('no count row');
    }
    return row;
  });
}

/** A copy of the committed drives root with 1 help text of `kp_cons_2024/v2.json` changed. */
async function changedCopy(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'prb-v2-'));
  copies.push(root);
  await cp(REPO_DRIVES_ROOT, root, { recursive: true });
  const path = join(root, KP, 'v2.json');
  const config = JSON.parse(await readFile(path, 'utf8')) as {
    rules: { form: { fields: { id: string; help?: { en: string } }[] } };
  };
  const field = config.rules.form.fields.find((entry) => entry.help !== undefined);
  if (field?.help === undefined) {
    throw new Error('no field with a help text');
  }
  field.help.en = `${field.help.en} (changed)`;
  await writeFile(path, JSON.stringify(config, null, 2));
  return root;
}

describe('drive-config record of v2 (R1-61)', () => {
  it('TC-R1-61-79 v2 is recorded after v1 and v1 does not change', async () => {
    const first = await record(world.migratorUrl, REPO_DRIVES_ROOT, KP, 1);
    expect(first.code).toBe(0);
    const [v1] = await versionRows(KP);
    expect(v1?.version).toBe(1);
    const before = await counts();

    const run = await cli(world.migratorUrl);
    expect(run.code).toBe(0);
    expect(run.err).toEqual([]);
    expect(run.out).toEqual(['drive kp_cons_2024 version 2: recorded']);

    const rows = await versionRows(KP);
    expect(rows.map((row) => row.version)).toEqual([1, 2]);
    expect(rows[0]?.text).toBe(v1?.text);
    expect(rows[0]?.content_hash).toBe(v1?.content_hash);
    expect(rows[0]?.content).toBe(v1?.content);
    const contentHash = rows[1]?.content_hash ?? '';
    expect(contentHash).not.toBe('');

    const events = await withClient(world.admin('prb_central'), async (client) => {
      const recorded = await client.query(
        "select actor_id, reason, object_id, new_value from audit_event where action = 'drive_config.recorded' and object_id = 'kp_cons_2024/2'",
      );
      const sets = await client.query(
        "select row_key ->> 'version' as version from audit_change where table_name = 'drive_config_test_set' order by id",
      );
      return { recorded: recorded.rows, sets: sets.rows };
    });
    expect(events.recorded).toHaveLength(1);
    expect(events.recorded[0]).toMatchObject({
      actor_id: ACTOR,
      reason: REASON,
      object_id: 'kp_cons_2024/2',
    });
    expect((events.recorded[0] as { new_value: unknown }).new_value).toEqual({
      driveCode: KP,
      version: 2,
      contentHash,
    });
    // The test set of a new version is stored with the version row (the audit_event
    // `drive_config.test_set_recorded` is written only by the backfill of an older version).
    expect(events.sets).toEqual([{ version: '1' }, { version: '2' }]);
    const after = await counts();
    expect(after.versions).toBe(before.versions + 1);
    expect(after.sets).toBe(before.sets + 1);
  });

  it('TC-R1-61-80 record refusals and the repeat of v2', async () => {
    // (a) a database with no wbp_cons_2024 version: the first insert fails (as TC-R1-10-53), so
    // the drive exists with 0 versions; v2 is a gap.
    await withClient(world.admin('prb_central'), async (client) => {
      await client.query('create sequence test_record_insert');
      await client.query(
        "create function test_record_insert_fails() returns trigger language plpgsql security definer as $$ begin if nextval('test_record_insert') = 1 then raise exception 'test_insert_failure'; end if; return new; end $$",
      );
      await client.query(
        'create trigger test_record_insert_fails before insert on drive_config_version for each row execute function test_record_insert_fails()',
      );
    });
    const failed = await record(world.migratorUrl, REPO_DRIVES_ROOT, WBP, 1);
    expect(failed.code).toBe(1);
    const before = await counts();
    expect(before.versions).toBe(0);
    const gap = await record(world.migratorUrl, REPO_DRIVES_ROOT, WBP, 2);
    expect(gap.code).toBe(1);
    expect(gap.out).toEqual([]);
    expect(gap.err).toEqual(['drive wbp_cons_2024 version 2: version_gap (expected 1)']);
    expect(await counts()).toEqual(before);

    // (b) the same v2 again: exit 0, not recorded again.
    expect((await record(world.migratorUrl, REPO_DRIVES_ROOT, KP, 1)).code).toBe(0);
    expect((await record(world.migratorUrl, REPO_DRIVES_ROOT, KP, 2)).code).toBe(0);
    const recorded = await counts();
    const rows = await versionRows(KP);
    const again = await record(world.migratorUrl, REPO_DRIVES_ROOT, KP, 2);
    expect(again.code).toBe(0);
    expect(again.err).toEqual([]);
    expect(again.out).toEqual(['drive kp_cons_2024 version 2: already recorded']);
    expect(await counts()).toEqual(recorded);

    // (c) v2 with 1 help text changed: version_conflict, no row changes.
    const root = await changedCopy();
    const conflict = await record(world.migratorUrl, root, KP, 2);
    expect(conflict.code).toBe(1);
    expect(conflict.out).toEqual([]);
    expect(conflict.err).toEqual(['drive kp_cons_2024 version 2: version_conflict']);
    expect(await counts()).toEqual(recorded);
    expect((await versionRows(KP)).map((row) => row.text)).toEqual(rows.map((row) => row.text));
  });
});

function cli(url: string): ReturnType<typeof record> {
  return record(url, REPO_DRIVES_ROOT, KP, 2);
}
