// R1-108 central migration 0038: drive_config_publish.persons, the IDs of all persons who were ever
// in prepared_by, decided_by or published_by of the row (owner answer Q9). The database keeps it: a
// value of a statement has no effect, and no person goes away.
//
// 1 world for the file: the state before 0038 with 4 publish rows, then the present files.
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateCentral } from '../src/index.js';
import { withAdmin, withLogin } from './support/clients.js';
import { testFolder } from './support/folders.js';
import { fileNames } from './support/migration-files.js';
import {
  APP,
  CENTRAL,
  chainProblems,
  failure,
  inTx,
  insertStaff,
  sha256,
} from './support/publish-rows.js';
import { ADMIN_PASSWORD, startWorld, type World } from './support/world.js';

const ADMIN = { user: 'prb_admin', password: ADMIN_PASSWORD };
const CENTRAL_DIR = fileURLToPath(new URL('../migrations/central/', import.meta.url));
const MIGRATION = '0038_drive_config_record';
const DRIVE = 'kp_cons_2024';
// In the order of the column.
const [A, B, C, D] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()].sort() as [
  string,
  string,
  string,
  string,
];

let world: World;
/** The rows of versions 1 to 4 before the migration, and the files of the migration. */
let before: (Record<string, unknown> | undefined)[];
let applied: string[];

function commit(
  fn: (client: pg.Client) => Promise<unknown>,
  login?: typeof ADMIN,
): Promise<unknown> {
  const run = (client: pg.Client): Promise<unknown> => inTx(client, fn, { commit: true });
  return login === undefined
    ? withAdmin(world, CENTRAL, run)
    : withLogin(world, login, CENTRAL, run);
}

const contentOf = (version: number): string =>
  `{"driveCode":"${DRIVE}","version":${String(version)}}`;

function insertRow(
  client: pg.Client,
  version: number,
  state: string,
  [prepared, decided, published]: [string, string | null, string | null],
): Promise<unknown> {
  return client.query(
    'insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at, published_by, published_at) values ($1, $2, $3, $4, $5, now(), $6, case when $6::uuid is not null then now() end, $7, case when $7::uuid is not null then now() end)',
    [DRIVE, version, state, sha256(contentOf(version)), prepared, decided, published],
  );
}

function rowOf(version: number): Promise<Record<string, unknown> | undefined> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<Record<string, unknown>>(
      'select * from drive_config_publish where drive_code = $1 and version = $2',
      [DRIVE, version],
    );
    return result.rows[0];
  });
}

const personsOf = async (version: number): Promise<unknown> => (await rowOf(version))?.persons;

beforeAll(async () => {
  world = await startWorld();
  await world.stateR();
  const only = fileNames(CENTRAL_DIR).filter((name) => name < MIGRATION);
  await migrateCentral({
    url: world.migratorUrl,
    migrationsDir: await testFolder('central', {}, undefined, { only }),
  });
  await commit(async (client) => {
    for (const [index, id] of [A, B, C, D].entries()) {
      await insertStaff(client, id, `sa${String(index)}@prb.example.test`, 'RINA DAS');
    }
    await client.query(
      "insert into drive_database (drive_code, host, port, database_name, state, schema_version) values ($1, 'localhost', 5432, 'prb_drive_' || $1, 'ready', '0001_platform')",
      [DRIVE],
    );
    for (const version of [1, 2, 3, 4, 5, 6]) {
      await client.query(
        "insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2::int, $3, $4, $1 || '.v' || $2::int)",
        [DRIVE, version, sha256(contentOf(version)), contentOf(version)],
      );
    }
    await insertRow(client, 1, 'published', [B, A, B]);
    await insertRow(client, 2, 'refused', [C, A, null]);
    await insertRow(client, 3, 'recheck_refused', [C, B, A]);
    await insertRow(client, 4, 'prepared', [D, null, null]);
  });
  before = await Promise.all([1, 2, 3, 4].map(rowOf));
  ({ applied } = await migrateCentral({ url: world.migratorUrl }));
});

afterAll(async () => {
  await world.stop();
});

describe('R1-108 the persons of a publish row', () => {
  it('TC-R1-108-143 the migration writes the persons of the present rows and nothing else', async () => {
    expect(applied).toContain(MIGRATION);
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });
    // Version 2 is refused: the person who refused it approved nothing.
    const persons = [[A, B], [C], [A, B, C], [D]];
    expect(await Promise.all([1, 2, 3, 4].map(rowOf))).toEqual(
      before.map((row, index) => ({ ...row, persons: persons[index] })),
    );
    await withAdmin(world, CENTRAL, async (client) => {
      const alerts = await client.query('select 1 from drive_config_alert');
      expect(alerts.rows).toEqual([]);
      const changes = await client.query(
        "select row_key ->> 'version' as version, db_user from audit_change where table_name = 'drive_config_publish' and operation = 'UPDATE' order by 1",
      );
      expect(changes.rows).toEqual(
        ['1', '2', '3', '4'].map((version) => ({ version, db_user: 'prb_migrator' })),
      );
      expect((await client.query('select * from audit_trigger_problems()')).rows).toEqual([]);
    });
  });

  it('TC-R1-108-142 each person of the 3 columns is added, and nobody goes away', async () => {
    // 0012: 1 version in progress. Version 4 ends first.
    await commit(
      (c) => c.query("update drive_config_publish set state = 'refused' where version = 4"),
      ADMIN,
    );
    await commit((c) => insertRow(c, 5, 'prepared', [A, null, null]), ADMIN);
    expect(await personsOf(5)).toEqual([A]);
    // The state, prepared_by, decided_by and published_by of each step, and the persons after it.
    const steps: [string, string, string | null, string | null, string[]][] = [
      ['approved', A, B, null, [A, B]],
      ['awaiting_recheck', A, B, C, [A, B, C]],
      // A renewed list: another publisher.
      ['awaiting_recheck', A, B, D, [A, B, C, D]],
      ['recheck_refused', A, B, D, [A, B, C, D]],
      // A new prepare.
      ['prepared', B, null, null, [A, B, C, D]],
    ];
    for (const [state, prepared, decided, published, persons] of steps) {
      await commit(
        (c) =>
          c.query(
            'update drive_config_publish set state = $1, prepared_by = $2, decided_by = $3, decided_at = case when $3::uuid is not null then now() end, published_by = $4, published_at = case when $4::uuid is not null then now() end where version = 5',
            [state, prepared, decided, published],
          ),
        ADMIN,
      );
      expect(await personsOf(5), state).toEqual(persons);
    }
    expect(await chainProblems(world)).toEqual({ audit_event: 0, audit_change: 0 });
  });

  it('TC-R1-108-148 a person who only refused the version is not added', async () => {
    // Version 5 is in progress (0012), so version 4 has only states that are not in progress.
    const steps: [string, string, string, string | null, string[]][] = [
      ['refused', D, A, null, [D]],
      // Another person prepares: the person who refused is still not added.
      ['refused', B, A, null, [B, D]],
      // An approver of a version that was withdrawn is added, and stays after a refusal.
      ['withdrawn', B, C, D, [B, C, D]],
      ['refused', B, A, null, [B, C, D]],
    ];
    for (const [state, prepared, decided, withdrawn, persons] of steps) {
      await commit(
        (c) =>
          c.query(
            "update drive_config_publish set state = $1, prepared_by = $2, decided_by = $3, decided_at = now(), withdrawn_by = $4, withdrawn_at = case when $4::uuid is not null then now() end, withdrawal_reason = case when $4::uuid is not null then 'A wrong date' end where version = 4",
            [state, prepared, decided, withdrawn],
          ),
        ADMIN,
      );
      expect(await personsOf(4), state).toEqual(persons);
    }
  });

  it('TC-R1-108-142 (value) a value of a statement has no effect, also of the superuser', async () => {
    for (const login of [undefined, ADMIN, APP]) {
      await commit((c) => c.query('update drive_config_publish set live_at = now()'), login);
      // An update of the column: the API logins have no right, and the owner role gets no effect.
      const change = commit(
        (c) => c.query("update drive_config_publish set persons = '{}' where version = 5"),
        login,
      );
      if (login === undefined) await change;
      else expect((await failure(change)).code).toBe('42501');
      expect(await personsOf(5)).toEqual([A, B, C, D]);
    }
    // An insert with a value: only the persons of the 3 columns count.
    for (const login of [undefined, ADMIN, APP]) {
      const insert = (client: pg.Client): Promise<unknown> =>
        inTx(client, async (c) => {
          const added = await c.query<{ persons: string[] }>(
            "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, persons) values ($1, 6, 'refused', $2, $3, now(), $4) returning persons",
            [DRIVE, sha256(contentOf(6)), C, [A, B]],
          );
          return added.rows[0]?.persons;
        });
      const persons =
        login === undefined
          ? withAdmin(world, CENTRAL, insert)
          : withLogin(world, login, CENTRAL, insert);
      expect(await persons).toEqual([C]);
    }
  });
});
