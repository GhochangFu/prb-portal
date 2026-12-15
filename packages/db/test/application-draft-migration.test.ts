// R1-14 drive migration 0007: the table application_draft (lead decision L1). 1 row for each
// candidate. prb_app has SELECT, INSERT and UPDATE, no DELETE. The runner adds the audit triggers.
// @prb/db cannot use @prb/test-world (it depends on @prb/db): the world of this package gives the
// state A of the plan (prb_central and the drive drive_a with all files).
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { sqlState } from './support/errors.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const DRIVE = driveDb('drive_a');

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
});

afterAll(async () => {
  await world.stop();
});

// column, type, not null, default, identity (in the order of the table)
const COLUMNS: [string, string, boolean, string | null, boolean][] = [
  ['id', 'bigint', true, null, true],
  ['candidate_id', 'text', true, null, false],
  ['config_version', 'integer', true, null, false],
  ['rules_version', 'text', true, null, false],
  ['field_values', 'jsonb', true, "'{}'::jsonb", false],
  ['saved_sections', 'text[]', true, "'{}'::text[]", false],
  ['version', 'integer', true, '1', false],
  ['created_at', 'timestamp with time zone', true, 'now()', false],
  ['updated_at', 'timestamp with time zone', true, 'now()', false],
  // R1-60 drive file 0010 (lead decision L1).
  ['declarations', 'jsonb', true, "'{}'::jsonb", false],
  // R1-16 (drive file 0011): the lock of a submitted draft and the place of R1-60.
  ['submitted_at', 'timestamp with time zone', false, null, false],
  ['application_id', 'bigint', false, null, false],
  ['upload_declarations', 'jsonb', false, null, false],
];

// 1 draft row: candidate_id, config_version, field_values (JSON text).
function insertDraft(client: pg.Client, values: [string, number, string]): Promise<unknown> {
  return client.query(
    "insert into application_draft (candidate_id, config_version, rules_version, field_values) values ($1, $2, 'wbp_cons_2024.v1', $3::jsonb)",
    values,
  );
}

describe('R1-14 the drive table application_draft', () => {
  it('TC-R1-14-48 (migration) the table has the columns of L1', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const columns = await client.query<{
        name: string;
        type: string;
        not_null: boolean;
        default_value: string | null;
        identity: boolean;
      }>(
        "select a.attname as name, format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as not_null, pg_get_expr(d.adbin, d.adrelid) as default_value, a.attidentity = 'a' as identity from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = 'public.application_draft'::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum",
      );
      expect(
        columns.rows.map((r) => [r.name, r.type, r.not_null, r.default_value, r.identity]),
      ).toEqual(COLUMNS);
    });
  });

  it('TC-R1-14-48 (migration) the checks refuse bad rows', async () => {
    await withLogin(world, APP, DRIVE, async (client) => {
      await withTestActor(client, () => insertDraft(client, ['cand-48', 1, '{}']));
      const refused = (values: [string, number, string]): Promise<unknown> =>
        sqlState(withTestActor(client, () => insertDraft(client, values)));
      expect(await refused(['cand-48', 1, '{}']), 'same candidate_id').toBe('23505');
      expect(await refused(['', 1, '{}']), "candidate_id ''").toBe('23514');
      expect(await refused(['cand-48b', 0, '{}']), 'config_version 0').toBe('23514');
      expect(await refused(['cand-48c', 1, '[]']), "field_values '[]'").toBe('23514');
      // The size limit of field_values: 64 KiB of JSON text (review nit 2).
      const big = (length: number): string => JSON.stringify({ name: 'x'.repeat(length) });
      expect(await refused(['cand-48e', 1, big(65_536)]), 'field_values > 64 KiB').toBe('23514');
      await withTestActor(client, () => insertDraft(client, ['cand-48f', 1, big(65_000)]));
      const version0 = sqlState(
        withTestActor(client, () =>
          client.query(
            "insert into application_draft (candidate_id, config_version, rules_version, version) values ('cand-48d', 1, 'r', 0)",
          ),
        ),
      );
      expect(await version0, 'version 0').toBe('23514');
    });
  });

  it('TC-R1-14-43 (rights) prb_app has select, insert and update only', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      for (const [privilege, expected] of [
        ['SELECT', true],
        ['INSERT', true],
        ['UPDATE', true],
        ['DELETE', false],
        ['TRUNCATE', false],
      ] as const) {
        const result = await client.query<{ has: boolean }>(
          "select has_table_privilege('prb_app', 'public.application_draft', $1) as has",
          [privilege],
        );
        expect(result.rows[0]?.has, privilege).toBe(expected);
      }
    });
    await withLogin(world, APP, DRIVE, async (client) => {
      await withTestActor(client, () => insertDraft(client, ['cand-43', 1, '{}']));
      await withTestActor(client, () =>
        client.query(
          "update application_draft set version = version + 1 where candidate_id = 'cand-43'",
        ),
      );
      expect(
        await sqlState(
          withTestActor(client, () =>
            client.query("delete from application_draft where candidate_id = 'cand-43'"),
          ),
        ),
      ).toBe('42501');
      const rows = await client.query<{ version: number }>(
        "select version from application_draft where candidate_id = 'cand-43'",
      );
      expect(rows.rows).toEqual([{ version: 2 }]);
    });
  });

  it('TC-R1-14-47 (triggers) the audit triggers are on the table', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
    });
    const before = await withAdmin(world, DRIVE, async (client) => {
      const r = await client.query<{ n: number }>(
        "select count(*)::int as n from audit_change where table_name = 'application_draft'",
      );
      return r.rows[0]?.n ?? -1;
    });
    await withLogin(world, MIGRATOR, DRIVE, async (client) => {
      await insertDraft(client, ['cand-47', 1, '{}']);
    });
    await withAdmin(world, DRIVE, async (client) => {
      const r = await client.query<{ operation: string; db_user: string }>(
        "select operation, db_user from audit_change where table_name = 'application_draft' order by id offset $1",
        [before],
      );
      expect(r.rows).toEqual([{ operation: 'INSERT', db_user: 'prb_migrator' }]);
    });
  });

  it('TC-R1-14-48 (migration) the migration history of the drive has 0007_application_draft after 0006_audit_redaction', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const names = (await historyOf(client)).map((r) => r.name);
      expect(names).toContain('0007_application_draft');
      expect(names.indexOf('0007_application_draft')).toBeGreaterThan(
        names.indexOf('0006_audit_redaction'),
      );
    });
  });
});
