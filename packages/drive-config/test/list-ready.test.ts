// Tests of the list of the ready drives for the prb_app login (R1-13 Q5, design §8.4 point 3): a
// drive is listed only in the state `ready` with 1 or more recorded versions, with its highest
// version.
import { readFileSync } from 'node:fs';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { encodeUtf8, sha256Hex } from '@prb/drives';
import type { Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listReadyDrives } from '../src/read-entry.js';
import { corrigendum, record, removeTrees, tree } from './support/record.js';
import { CODE, configPath } from './support/trees.js';
import { startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

/** The test drives of TC-R1-13-06 with no database: the state and whether v1 is recorded. */
const TEST_DRIVES = [
  { code: 't_creating', state: 'creating', recorded: true },
  { code: 't_failed', state: 'failed', recorded: true },
  { code: 't_noversion', state: 'ready', recorded: false },
] as const;

let world: ConfigWorld;
/** A Kysely of the prb_app login on prb_central. */
let app: Kysely<unknown>;
/** The drives root with kp_cons_2024 v1 and the corrigendum v2. */
let root: string;

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  root = await tree([{}, corrigendum()]);
  const run = await record(world.migratorUrl, root, CODE, 1);
  expect(run.err).toEqual([]);
  expect(run.code).toBe(0);

  // As the superuser: the rows of the test drives (a seed, no database of the drive).
  const copies = await tree(TEST_DRIVES.map(({ code }) => ({ code })));
  await withClient(world.admin('prb_central'), async (client) => {
    for (const { code, state, recorded } of TEST_DRIVES) {
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, world.host, world.port, `prb_drive_${code}`, state],
      );
      if (recorded) {
        const content = readFileSync(configPath(copies, code, 1), 'utf8');
        await client.query(
          'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 1, $2, $3, $4)',
          [code, sha256Hex(encodeUtf8(content)), content, `${code}.v1`],
        );
      }
    }
  });
  app = openDatabase<unknown>(parseConnectionUrl(world.appUrl), 2);
}, 600_000);

afterAll(async () => {
  await app.destroy();
  await removeTrees();
  await world.stop();
});

describe('list of the ready drives (prb_app)', () => {
  it('TC-R1-13-06 (store) lists only a ready drive with a recorded version', async () => {
    // The highest version of CODE now (1, or 2 when TC-R1-13-07 ran first): no order of the tests.
    const highest = await withClient(world.admin('prb_central'), async (client) => {
      const result = await client.query<{ version: number }>(
        'select max(version) as version from drive_config_version where drive_code = $1',
        [CODE],
      );
      return result.rows[0]?.version;
    });
    expect(await listReadyDrives(app)).toStrictEqual([{ driveCode: CODE, version: highest }]);
  });

  it('TC-R1-13-07 (store) gives the highest recorded version', async () => {
    const run = await record(world.migratorUrl, root, CODE, 2);
    expect(run.err).toEqual([]);
    expect(run.code).toBe(0);
    expect(await listReadyDrives(app)).toStrictEqual([{ driveCode: CODE, version: 2 }]);
    // Also in a transaction of the prb_app login.
    expect(await app.transaction().execute((trx) => listReadyDrives(trx))).toStrictEqual([
      { driveCode: CODE, version: 2 },
    ]);
  });
});
