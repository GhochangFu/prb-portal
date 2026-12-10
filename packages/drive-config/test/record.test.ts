// Tests of `drive-config record` on a real PostgreSQL server: the drive creation, the version
// record and its audit rows (design §8.3, §8.4 points 4 and 5, §14).
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { checkAuditChain } from '@prb/audit';
import { loadDriveConfig } from '@prb/drives';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACTOR,
  REASON,
  cli,
  corrigendum,
  createdLines,
  expectSafeOutput,
  record,
  reformatted,
  removeTrees,
  thirdVersion,
  tree,
} from './support/record.js';
import { CODE, configPath } from './support/trees.js';
import type { JsonObject } from './support/trees.js';
import { MIGRATOR_PASSWORD, startConfigWorld, withClient } from './support/world.js';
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

interface VersionRow {
  drive_code: string;
  version: number;
  content_hash: string;
  content: string;
  rules_version: string;
  recorded_at: Date;
  recorded_by: string;
  text: string;
}

/** The rows of drive_config_version in key order; `text` is the row as JSON text. */
function versionRows(): Promise<VersionRow[]> {
  return withClient(world.admin('prb_central'), async (client) => {
    const result = await client.query<VersionRow>(
      'select v.*, row_to_json(v)::text as text from drive_config_version v order by drive_code, version',
    );
    return result.rows;
  });
}

/** The loader result of the configuration file of a tree. */
function loaded(root: string, code = CODE, version = 1): { canonicalText: string; hash: string } {
  const path = configPath(root, code, version);
  const result = loadDriveConfig(new Uint8Array(readFileSync(path)), path);
  if (!result.ok) {
    throw new Error('the test configuration does not load');
  }
  return { canonicalText: result.canonicalText, hash: result.contentHash };
}

/** The first record of exam 32 version 1 in a new tree; the test checks its result. */
async function firstRecord(): Promise<{ root: string; hash: string }> {
  const root = await tree();
  const run = await record(world.migratorUrl, root);
  expect(run.code).toBe(0);
  expect(run.out).toEqual(createdLines(CODE));
  return { root, hash: loaded(root).hash };
}

describe('drive-config record', () => {
  it('TC-R1-10-38 record makes the drive database and the version record', async () => {
    const root = await tree();
    const { canonicalText, hash } = loaded(root);
    const start = Date.now();
    const run = await record(world.migratorUrl, root);
    const end = Date.now();
    expect(run.code).toBe(0);
    expect(run.err).toEqual([]);
    expect(run.out).toEqual([
      'drive kp_cons_2024: created (prb_drive_kp_cons_2024)',
      'drive kp_cons_2024 version 1: recorded',
    ]);
    expectSafeOutput(run, [MIGRATOR_PASSWORD]);

    const tables = await withClient(world.admin('prb_drive_kp_cons_2024'), async (client) => {
      const result = await client.query<{ found: string | null }>(
        "select to_regclass('public.application')::text as found",
      );
      return result.rows;
    });
    expect(tables).toEqual([{ found: 'application' }]);
    const registry = await withClient(world.admin('prb_central'), async (client) => {
      const result = await client.query<{ state: string; text: string }>(
        'select state, row_to_json(d)::text as text from drive_database d',
      );
      return result.rows;
    });
    expect(registry.map((row) => row.state)).toEqual(['ready']);

    const rows = await versionRows();
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({
      drive_code: CODE,
      version: 1,
      content_hash: hash,
      content: canonicalText,
      rules_version: 'kp_cons_2024.v1',
      recorded_by: 'prb_migrator',
    });
    const recordedAt = row?.recorded_at.getTime() ?? 0;
    // The clock of the container and of the test process: 1 s of tolerance.
    expect(recordedAt).toBeGreaterThanOrEqual(start - 1000);
    expect(recordedAt).toBeLessThanOrEqual(end + 1000);
    for (const text of [row?.text ?? '', ...registry.map((entry) => entry.text)]) {
      expect(text).not.toContain(MIGRATOR_PASSWORD);
      expect(text).not.toContain('postgres://');
      expect(text).not.toContain('postgresql://');
    }
  });

  it('TC-R1-10-39 each version record writes audit rows', async () => {
    const { hash } = await firstRecord();
    await world.link();
    const audit = await withClient(world.admin('prb_central'), async (client) => {
      const problems = await client.query('select * from audit_trigger_problems()');
      const versionChanges = await client.query<{
        operation: string;
        db_user: string;
        actor_id: string | null;
        actor_role: string | null;
        reason: string | null;
        row_key: unknown;
        content_hash: string;
      }>(
        "select operation, db_user, actor_id, actor_role, reason, row_key, new_row ->> 'content_hash' as content_hash from audit_change where table_name = 'drive_config_version' order by id",
      );
      const registryChanges = await client.query<{ operation: string; state: string }>(
        "select operation, new_row ->> 'state' as state from audit_change where table_name = 'drive_database' and row_key ->> 'drive_code' = 'kp_cons_2024' order by id",
      );
      const events = await client.query(
        "select action, actor_id, actor_role, db_user, reason, object_type, object_id, new_value, ip from audit_event where action = 'drive_config.recorded'",
      );
      return {
        problems: problems.rows,
        versionChanges: versionChanges.rows,
        registryChanges: registryChanges.rows,
        events: events.rows,
      };
    });
    expect(audit.problems).toEqual([]);
    expect(audit.versionChanges).toEqual([
      {
        operation: 'INSERT',
        db_user: 'prb_migrator',
        // The trigger takes the actor context only from a prb_app session; for the migration
        // login the row names the login (db_user). The actor is in the audit_event row.
        actor_id: null,
        actor_role: null,
        reason: null,
        row_key: { drive_code: CODE, version: 1 },
        content_hash: hash,
      },
    ]);
    expect(audit.registryChanges).toEqual(
      expect.arrayContaining([
        { operation: 'INSERT', state: 'creating' },
        { operation: 'UPDATE', state: 'ready' },
      ]),
    );
    expect(audit.events).toEqual([
      {
        action: 'drive_config.recorded',
        actor_id: ACTOR,
        // A command-line run with the migration login: the --actor value is not checked until
        // R1-29; the real login is db_user.
        actor_role: 'system',
        db_user: 'prb_migrator',
        reason: REASON,
        object_type: 'drive_config',
        object_id: 'kp_cons_2024/1',
        new_value: { driveCode: CODE, version: 1, contentHash: hash },
        ip: null,
      },
    ]);
    for (const table of ['audit_event', 'audit_change'] as const) {
      const chain = await checkAuditChain({ url: world.appUrl, database: 'prb_central', table });
      expect(chain.status).toBe('ok');
    }

    // A run on a new drive without --actor, and a run without --reason: usage errors.
    const before = await world.counts();
    const root = await tree([{ code: 'test_usage' }]);
    const file = configPath(root, 'test_usage');
    for (const argv of [
      ['record', file, '--root', root, '--reason', REASON],
      ['record', file, '--root', root, '--actor', ACTOR],
    ]) {
      const run = await cli(argv, world.migratorUrl);
      expect(run.code).toBe(1);
      expect(run.out).toEqual([]);
      expect(run.err.some((line) => line.startsWith('usage') || line.includes('usage:'))).toBe(
        true,
      );
      expectSafeOutput(run, [MIGRATOR_PASSWORD]);
    }
    expect(await world.counts()).toEqual(before);
  });

  it('TC-R1-10-40 the same version again is not recorded again', async () => {
    const { root } = await firstRecord();
    const before = await world.counts();
    const rowsBefore = await versionRows();

    // A second tree with the same path names and a reformatted copy of v1.json.
    const second = await tree();
    const path = configPath(second);
    await writeFile(path, reformatted(readFileSync(configPath(root), 'utf8')));
    expect(readFileSync(path, 'utf8')).not.toBe(readFileSync(configPath(root), 'utf8'));

    for (const run of [
      await record(world.migratorUrl, root),
      await record(world.migratorUrl, second),
    ]) {
      expect(run.code).toBe(0);
      expect(run.err).toEqual([]);
      expect(run.out).toEqual(['drive kp_cons_2024 version 1: already recorded']);
    }
    expect(await world.counts()).toEqual(before);
    expect((await versionRows()).map((row) => row.text)).toEqual(rowsBefore.map((row) => row.text));
  });

  it('TC-R1-10-42 a second version is accepted; a gap is refused', async () => {
    await firstRecord();
    const root = await tree([{}, corrigendum(), thirdVersion(), corrigendum(2, 'test_drive_c')]);
    const before = await world.counts();
    const rowsBefore = await versionRows();

    const gap = await record(world.migratorUrl, root, CODE, 3);
    expect(gap.code).toBe(1);
    expect(gap.out).toEqual([]);
    expect(gap.err).toEqual(['drive kp_cons_2024 version 3: version_gap (expected 2)']);
    expect(await world.counts()).toEqual(before);

    const second = await record(world.migratorUrl, root, CODE, 2);
    expect(second.code).toBe(0);
    expect(second.err).toEqual([]);
    expect(second.out).toEqual(['drive kp_cons_2024 version 2: recorded']);
    const rows = await versionRows();
    expect(rows.map((row) => row.version)).toEqual([1, 2]);
    expect(rows[0]?.text).toBe(rowsBefore[0]?.text);
    expect(rows[1]?.content_hash).toBe(loaded(root, CODE, 2).hash);
    expect(await world.counts()).toEqual({
      ...before,
      versionRows: 2,
      versionChanges: before.versionChanges + 1,
      recordEvents: before.recordEvents + 1,
      // The version row and the test set row.
      auditChanges: before.auditChanges + 2,
      auditEvents: before.auditEvents + 1,
    });

    const third = await record(world.migratorUrl, root, CODE, 3);
    expect(third.code).toBe(0);
    expect(third.out).toEqual(['drive kp_cons_2024 version 3: recorded']);
    expect((await versionRows()).map((row) => row.version)).toEqual([1, 2, 3]);

    const afterThird = await world.counts();
    const unknown = await record(world.migratorUrl, root, 'test_drive_c', 2);
    expect(unknown.code).toBe(1);
    expect(unknown.out).toEqual([]);
    expect(unknown.err).toEqual(['drive test_drive_c: drive_not_found']);
    expect(await world.counts()).toEqual(afterThird);
    const found = await withClient(world.admin('prb_central'), async (client) => {
      const databases = await client.query(
        "select 1 from pg_database where datname = 'prb_drive_test_drive_c'",
      );
      const registry = await client.query(
        "select 1 from drive_database where drive_code = 'test_drive_c'",
      );
      return databases.rows.length + registry.rows.length;
    });
    expect(found).toBe(0);
  });

  it('TC-R1-10-53 a failure of the insert leaves no half state, and the retry completes', async () => {
    // A test trigger of the superuser: the first insert into drive_config_version fails (P0001).
    await withClient(world.admin('prb_central'), async (client) => {
      await client.query('create sequence test_record_insert');
      await client.query(
        "create function test_record_insert_fails() returns trigger language plpgsql security definer as $$ begin if nextval('test_record_insert') = 1 then raise exception 'test_insert_failure'; end if; return new; end $$",
      );
      await client.query(
        'create trigger test_record_insert_fails before insert on drive_config_version for each row execute function test_record_insert_fails()',
      );
    });
    const root = await tree();

    const failed = await record(world.migratorUrl, root);
    expect(failed.code).toBe(1);
    expect(failed.out).toEqual(['drive kp_cons_2024: created (prb_drive_kp_cons_2024)']);
    expect(failed.err).toEqual(['drive kp_cons_2024 version 1: record_failed (SQLSTATE P0001)']);
    expectSafeOutput(failed, [MIGRATOR_PASSWORD]);
    const state = await withClient(world.admin('prb_central'), async (client) => {
      const result = await client.query<{ state: string }>(
        "select state from drive_database where drive_code = 'kp_cons_2024'",
      );
      return result.rows;
    });
    expect(state).toEqual([{ state: 'ready' }]);
    expect(await world.counts()).toMatchObject({
      driveDatabases: 1,
      versionRows: 0,
      versionChanges: 0,
      recordEvents: 0,
    });

    await withClient(world.admin('prb_central'), async (client) => {
      await client.query('drop trigger test_record_insert_fails on drive_config_version');
      await client.query('drop function test_record_insert_fails()');
      await client.query('drop sequence test_record_insert');
    });
    const retry = await record(world.migratorUrl, root);
    expect(retry.code).toBe(0);
    expect(retry.err).toEqual([]);
    expect(retry.out).toEqual(['drive kp_cons_2024 version 1: recorded']);
    expect(await world.counts()).toMatchObject({
      driveDatabases: 1,
      registryRows: 1,
      versionRows: 1,
      versionChanges: 1,
      recordEvents: 1,
    });
  });

  it('TC-R1-10-55 (record) Bengali text and SQL text in a label are stored as text', async () => {
    const texts = [
      'কলকাতা পুলিশ কনস্টেবল ২০২৪',
      "Robert'); DROP TABLE drive_config_version; --",
      'EXEC Get_ValidateDOB_SI24',
    ] as const;
    const [bengali, label, help] = texts;
    const root = await tree([
      {
        code: 'test_drive_bn',
        edit: (config) => {
          (config.names as JsonObject).bn = bengali;
          const form = (config.rules as JsonObject).form as JsonObject;
          const [field] = form.fields as JsonObject[];
          if (field === undefined) {
            throw new Error('no field');
          }
          field.label = { en: label, bn: 'নাম' };
          field.help = { en: help, bn: 'সাহায্য' };
        },
      },
    ]);
    const run = await record(world.migratorUrl, root, 'test_drive_bn');
    expect(run.code).toBe(0);
    expect(run.out).toEqual(createdLines('test_drive_bn'));

    const stored = await withClient(world.admin('prb_central'), async (client) => {
      const tables = await client.query<{ version: string | null; registry: string | null }>(
        "select to_regclass('public.drive_config_version')::text as version, to_regclass('public.drive_database')::text as registry",
      );
      const content = await client.query<{ content: string }>(
        "select content from drive_config_version where drive_code = 'test_drive_bn'",
      );
      const audit = await client.query<{ content: string }>(
        "select new_row ->> 'content' as content from audit_change where table_name = 'drive_config_version'",
      );
      return { tables: tables.rows, content: content.rows, audit: audit.rows };
    });
    expect(stored.tables).toEqual([
      { version: 'drive_config_version', registry: 'drive_database' },
    ]);
    expect(stored.content).toHaveLength(1);
    expect(stored.audit).toHaveLength(1);
    for (const value of [stored.content[0]?.content ?? '', stored.audit[0]?.content ?? '']) {
      const bytes = Buffer.from(value, 'utf8');
      for (const text of texts) {
        expect(bytes.includes(Buffer.from(text, 'utf8'))).toBe(true);
      }
    }
  });
});
