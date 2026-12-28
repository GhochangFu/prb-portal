// R1-61 central migration 0024_profile_legacy_fields: the 5 new nullable columns of
// candidate_profile (marital status, husband's name, religion, other religion, community), their
// checks and their rights (TC-R1-61-35, TC-R1-61-52, R1-61 P2). packages/db has no API: the rows
// are made by SQL as prb_migrator with the test actor. The chain check of R1-03 is the same SQL
// compare as in duplicate-check.test.ts.
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateCentral, runCli } from '../src/index.js';
import { a1, insertWith } from './support/accounts.js';
import { withTestActor } from './support/actor.js';
import { recordIo } from './support/cli-io.js';
import { withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const MIGRATION = '0024_profile_legacy_fields';
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const APP = { user: 'prb_app', password: APP_PASSWORD };
const CENTRAL_DIR = fileURLToPath(new URL('../migrations/central/', import.meta.url));
const NEW_COLUMNS = [
  'marital_status',
  'husband_name',
  'religion',
  'religion_other',
  'community',
] as const;

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

// The real central files before the new file (names without .sql).
async function filesBefore(): Promise<string[]> {
  return (await readdir(CENTRAL_DIR))
    .filter((file) => file.endsWith('.sql'))
    .map((file) => file.slice(0, -'.sql'.length))
    .filter((name) => name < MIGRATION)
    .sort();
}

// 1 statement as prb_migrator in its own transaction with the test actor. An error rolls back.
function asMigrator<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  return withLogin(world, MIGRATOR, CENTRAL, (client) => withTestActor(client, () => run(client)));
}

// The SQLSTATE of a rejected query.
async function sqlStateOf(promise: Promise<unknown>): Promise<unknown> {
  const error = await rejection(promise);
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

// The masters of ADDR1 (IN-WB, TD1, TS11, TP111) and the account PA.
async function seedAccountAndMasters(accountId: string): Promise<void> {
  await asMigrator(async (client) => {
    await client.query(
      "insert into state (code, name_en, name_bn, active) values ('IN-WB', 'West Bengal', 'পশ্চিমবঙ্গ', true)",
    );
    await client.query(
      "insert into district (code, name_en, name_bn, active) values ('TD1', 'Paschim Bardhaman', 'পশ্চিম বর্ধমান', true)",
    );
    await client.query(
      "insert into subdivision (code, district_code, name_en, name_bn, active) values ('TS11', 'TD1', 'Asansol Sadar', 'আসানসোল সদর', true)",
    );
    await client.query(
      "insert into police_station (code, subdivision_code, name_en, name_bn, active) values ('TP111', 'TS11', 'Asansol (North)', 'আসানসোল (উত্তর)', true)",
    );
    await insertWith(client, a1({ id: accountId }));
  });
}

// The row OLD: written with the columns of R1-12 only; the education items have no marks key and
// no grade key; version 5.
async function insertOld(accountId: string): Promise<void> {
  await asMigrator((client) =>
    client.query(
      "insert into candidate_profile (account_id, version, father_name, mother_name, gender, category, perm_state_code, perm_line, perm_district_code, perm_subdivision_code, perm_police_station_code, perm_post_office, perm_pin_code, perm_railway_station, comm_same_as_perm, education, languages) values ($1, 5, 'SUBRATA MONDAL', 'MITA MONDAL', 'female', 'OBC', 'IN-WB', '12/3 Station Road, Ushagram', 'TD1', 'TS11', 'TP111', 'Ushagram', '713303', 'Asansol Junction', true, $2::jsonb, $3::jsonb)",
      [
        accountId,
        JSON.stringify([
          { level: 'madhyamik', board: 'WBBSE', year: 2019, rollNumber: null },
          { level: 'higher_secondary', board: 'WBCHSE', year: 2021, rollNumber: null },
        ]),
        JSON.stringify([{ language: 'bengali', ability: 'read_write_speak' }]),
      ],
    ),
  );
}

async function profileJson(accountId: string): Promise<Record<string, unknown>> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<{ row: Record<string, unknown> }>(
      'select to_jsonb(p) as row from candidate_profile p where account_id = $1',
      [accountId],
    );
    const row = result.rows[0]?.row;
    if (row === undefined) throw new Error('no profile row');
    return row;
  });
}

interface ChangeRow {
  operation: string;
  db_user: string;
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
}

async function profileChanges(): Promise<ChangeRow[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<ChangeRow>(
      "select operation, db_user, old_row, new_row from audit_change where table_name = 'candidate_profile' order by id",
    );
    return result.rows;
  });
}

// The chain check of R1-03 in SQL: the number of bad rows of each audit table (0: ok).
async function chainProblems(): Promise<Record<string, number>> {
  await withLogin(world, APP, CENTRAL, async (client) => {
    await client.query("select audit_link('audit_event'), audit_link('audit_change')");
  });
  return withAdmin(world, CENTRAL, async (client) => {
    await client.query("set timezone = 'UTC'");
    const result = await client.query<{ event: number; change: number }>(
      "select (select count(*)::int from (select t.seq, t.hash, t.prev_hash, pg_catalog.lag(t.hash) over (order by t.seq) as before, pg_catalog.row_number() over (order by t.seq) as n, audit_row_hash('audit_event', pg_catalog.to_jsonb(t)) as expected from audit_event t) r where r.seq is null or r.seq <> r.n or r.hash <> r.expected or r.prev_hash <> coalesce(r.before, repeat('0', 64))) as event, (select count(*)::int from (select t.seq, t.hash, t.prev_hash, pg_catalog.lag(t.hash) over (order by t.seq) as before, pg_catalog.row_number() over (order by t.seq) as n, audit_row_hash('audit_change', pg_catalog.to_jsonb(t)) as expected from audit_change t) r where r.seq is null or r.seq <> r.n or r.hash <> r.expected or r.prev_hash <> coalesce(r.before, repeat('0', 64))) as change",
    );
    const row = result.rows[0];
    return { audit_event: row?.event ?? -1, audit_change: row?.change ?? -1 };
  });
}

describe('R1-61 central migration 0024 (the legacy profile fields)', () => {
  it('TC-R1-61-35 the migration keeps the old rows', async () => {
    await world.stateR();
    const before = await testFolder('central', {}, undefined, { only: await filesBefore() });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: before });
    const accountId = randomUUID();
    await seedAccountAndMasters(accountId);
    await insertOld(accountId);
    const rowBefore = await profileJson(accountId);
    for (const column of NEW_COLUMNS) expect(rowBefore).not.toHaveProperty(column);
    expect(rowBefore.version).toBe(5);

    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
    const first = recordIo();
    expect(await runCli(['migrate'], env, first)).toBe(0);
    // The new file and each later central file (R1-68 0025, R1-25 0026) apply in this run.
    const fromNew = (await readdir(CENTRAL_DIR)).filter(
      (file) => file.endsWith('.sql') && file.slice(0, -'.sql'.length) >= MIGRATION,
    ).length;
    expect(first.lines).toContain(`central: applied ${String(fromNew)}`);
    expect(first.lines).toContain(`  ${MIGRATION}`);

    await withAdmin(world, CENTRAL, async (client) => {
      const columns = await client.query<{ column_name: string; nullable: boolean }>(
        "select column_name, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = 'candidate_profile' and column_name = any($1::text[]) order by column_name",
        [[...NEW_COLUMNS]],
      );
      expect(columns.rows.map((r) => [r.column_name, r.nullable])).toEqual(
        [...NEW_COLUMNS].sort().map((name) => [name, true]),
      );
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
    });

    const rowAfter = await profileJson(accountId);
    for (const column of NEW_COLUMNS) expect(rowAfter[column], column).toBeNull();
    // R1-93: the later migration 0030 adds residence_state_code (null for this row) too.
    expect(rowAfter.residence_state_code).toBeNull();
    const newColumns: readonly string[] = [
      ...NEW_COLUMNS,
      'residence_state_code',
      // R1-142: the later migration 0041 adds obc_community (null for this row).
      'obc_community',
    ];
    const rest = Object.fromEntries(
      Object.entries(rowAfter).filter(([column]) => !newColumns.includes(column)),
    );
    expect(rest).toEqual(rowBefore);

    const second = recordIo();
    expect(await runCli(['migrate'], env, second)).toBe(0);
    expect(second.lines).toContain('central: applied 0');
    expect(await profileJson(accountId)).toEqual(rowAfter);

    const changesBefore = (await profileChanges()).length;
    await asMigrator((client) =>
      client.query("update candidate_profile set religion = 'islam' where account_id = $1", [
        accountId,
      ]),
    );
    const changes = await profileChanges();
    expect(changes).toHaveLength(changesBefore + 1);
    const last = changes[changes.length - 1];
    expect(last?.operation).toBe('UPDATE');
    expect(last?.old_row).toHaveProperty('religion', null);
    expect(last?.new_row).toHaveProperty('religion', 'islam');
  });

  it('TC-R1-61-52 database checks and direct SQL audit (direct update is audited)', async () => {
    await world.stateC();
    const accountId = randomUUID();
    await seedAccountAndMasters(accountId);
    await insertOld(accountId);
    await asMigrator((client) =>
      client.query(
        "update candidate_profile set marital_status = 'married', husband_name = 'RAHUL DAS', religion = 'hinduism' where account_id = $1",
        [accountId],
      ),
    );
    const full = await profileJson(accountId);
    expect(full.category).toBe('OBC');

    const x31 = 'A'.repeat(31);
    const refused: [string, (client: pg.ClientBase) => Promise<unknown>][] = [
      ['(1) religion xyz', (c) => c.query("update candidate_profile set religion = 'xyz'")],
      [
        '(2) religion_other X31',
        (c) => c.query('update candidate_profile set religion_other = $1', [x31]),
      ],
      [
        '(3) community rajbansi, category OBC',
        (c) => c.query("update candidate_profile set community = 'rajbansi'"),
      ],
      [
        '(4) religion hinduism with religion_other',
        (c) => c.query("update candidate_profile set religion = 'hinduism', religion_other = 'x'"),
      ],
      // TC-R1-142-41 (0041): the OBC community needs the category OBC and the form of a code.
      [
        '(5) obc_community that is not a code',
        (c) => c.query("update candidate_profile set obc_community = 'Kurmi 1'"),
      ],
      [
        '(6) obc_community with the category SC',
        (c) => c.query("update candidate_profile set category = 'SC', obc_community = 'kurmi'"),
      ],
    ];
    for (const [label, statement] of refused) {
      const state = await sqlStateOf(asMigrator(statement));
      expect(state, label).toBe('23514');
      expect(await profileJson(accountId), label).toEqual(full);
    }

    const changesBefore = (await profileChanges()).length;
    await asMigrator((client) =>
      client.query(
        "update candidate_profile set marital_status = 'unmarried', husband_name = null where account_id = $1",
        [accountId],
      ),
    );
    const changes = await profileChanges();
    expect(changes).toHaveLength(changesBefore + 1);
    const last = changes[changes.length - 1];
    expect(last?.operation).toBe('UPDATE');
    expect(last?.db_user).toBe('prb_migrator');
    expect(last?.old_row).toMatchObject({ marital_status: 'married', husband_name: 'RAHUL DAS' });
    expect(last?.new_row).toMatchObject({ marital_status: 'unmarried', husband_name: null });
    expect(await chainProblems()).toEqual({ audit_event: 0, audit_change: 0 });
  });

  it('R1-61 P2 the application login has the rights of the new columns', async () => {
    await world.stateC();
    const accountId = randomUUID();
    await seedAccountAndMasters(accountId);
    await insertOld(accountId);
    const values: Record<(typeof NEW_COLUMNS)[number], string> = {
      marital_status: 'married',
      husband_name: 'RAHUL DAS',
      religion: 'other',
      religion_other: 'Sarna',
      community: 'gorkha',
    };
    await withLogin(world, APP, CENTRAL, async (client) => {
      // One statement for each column keeps the checks of the other columns out of the test.
      await withTestActor(client, async () => {
        await client.query(
          "update candidate_profile set marital_status = 'married' where account_id = $1",
          [accountId],
        );
        await client.query(
          "update candidate_profile set husband_name = 'RAHUL DAS' where account_id = $1",
          [accountId],
        );
        await client.query(
          "update candidate_profile set religion = 'other', religion_other = 'Sarna', community = 'gorkha' where account_id = $1",
          [accountId],
        );
      });
      for (const column of NEW_COLUMNS) {
        const right = await client.query<{ ok: boolean }>(
          "select has_column_privilege('public.candidate_profile', $1, 'UPDATE') as ok",
          [column],
        );
        expect(right.rows[0]?.ok, column).toBe(true);
      }
    });
    const stored = await profileJson(accountId);
    for (const column of NEW_COLUMNS) expect(stored[column], column).toBe(values[column]);

    // prb_read and prb_app: a select of each new column.
    await withAdmin(world, CENTRAL, async (client) => {
      for (const column of NEW_COLUMNS) {
        const right = await client.query<{ ok: boolean }>(
          "select has_column_privilege('prb_read', 'public.candidate_profile', $1, 'SELECT') as ok",
          [column],
        );
        expect(right.rows[0]?.ok, `prb_read ${column}`).toBe(true);
        const app = await client.query<{ ok: boolean }>(
          "select has_column_privilege('prb_app', 'public.candidate_profile', $1, 'SELECT') as ok",
          [column],
        );
        expect(app.rows[0]?.ok, `prb_app ${column}`).toBe(true);
      }
    });
  });
});
