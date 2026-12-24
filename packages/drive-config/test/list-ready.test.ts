// Tests of the list of the ready drives for the prb_app login (R1-13 Q5, design §8.4 point 3;
// R1-29 TC-R1-29-54): a drive is listed only in the state `ready` with a published version, with
// that version.
import { readFileSync } from 'node:fs';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { encodeUtf8, sha256Hex } from '@prb/drives';
import type { Kysely, Transaction } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approveRecheck,
  approveVersion,
  collectRecheck,
  planPublish,
  prepareVersion,
  storeRecheck,
} from '../src/publish-entry.js';
import { listReadyDrives } from '../src/read-entry.js';
import type { CentralTables } from '../src/tables.js';
import {
  fakeApplicationSource,
  publishForTest,
  recheckTestApplications,
  seedPublishStaff,
} from '../src/test-support/index.js';
import { corrigendum, record, removeTrees, thirdVersion, tree } from './support/record.js';
import { CODE, configPath } from './support/trees.js';
import { startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

/** The test drives of TC-R1-13-06 with no database: the state and whether v1 is recorded. */
const TEST_DRIVES = [
  { code: 't_creating', state: 'creating', recorded: true },
  { code: 't_failed', state: 'failed', recorded: true },
  { code: 't_noversion', state: 'ready', recorded: false },
] as const;

const NOW = new Date('2026-12-10T10:00:00.000Z');

let world: ConfigWorld;
/** A Kysely of the prb_app login on prb_central. */
let app: Kysely<unknown>;
/** The prb_admin login, for the steps of the publish store. */
let store: Kysely<CentralTables>;
let staff: { preparer: string; approver: string; prbAdmin: string };
/** The drives root with kp_cons_2024 v1, the corrigendum v2 and v3. */
let root: string;

/** 1 store step in withAudit with a test context. A refusal throws, so it writes nothing. */
async function step<T extends { ok: boolean }>(
  fn: (trx: Transaction<CentralTables>) => Promise<T>,
): Promise<T> {
  const result = await withAudit(
    store,
    { actorId: null, actorRole: 'system', action: 'test.publish_step', ip: null },
    async (trx) => {
      const outcome = await fn(trx);
      if (!outcome.ok) {
        throw new Error(`refused: ${JSON.stringify(outcome)}`);
      }
      return outcome;
    },
    { isolationLevel: 'read committed' },
  );
  return result;
}

async function contentHash(version: number): Promise<string> {
  return withClient(world.admin('prb_central'), async (client) => {
    const result = await client.query<{ content_hash: string }>(
      'select content_hash from drive_config_version where drive_code = $1 and version = $2',
      [CODE, version],
    );
    return result.rows[0]?.content_hash ?? '';
  });
}

/** Publishes version 2 of CODE with the store: prepare, approve, the re-check and its approval. */
async function publishCorrigendum(): Promise<void> {
  const driveCode = CODE;
  const version = 2;
  await step((trx) =>
    prepareVersion(trx, { driveCode, version, actorId: staff.preparer, now: NOW }),
  );
  const hash = await contentHash(version);
  await step((trx) =>
    approveVersion(trx, {
      driveCode,
      version,
      actorId: staff.approver,
      contentHash: hash,
      now: NOW,
    }),
  );
  const plan = await planPublish(store, { driveCode, version });
  if (!plan.ok || plan.kind !== 'corrigendum') {
    throw new Error('no corrigendum plan');
  }
  const run = await collectRecheck(fakeApplicationSource({ [CODE]: recheckTestApplications() }), {
    driveCode,
    oldConfig: plan.oldConfig,
    newConfig: plan.newConfig,
  });
  await step((trx) =>
    storeRecheck(trx, {
      driveCode,
      version,
      actorId: staff.preparer,
      now: NOW,
      run,
      expect: { kind: 'corrigendum' },
    }),
  );
  expect(await listReadyDrives(app)).toStrictEqual([{ driveCode: CODE, version: 1 }]);
  await step((trx) =>
    approveRecheck(trx, {
      driveCode,
      version,
      actorId: staff.prbAdmin,
      reason: null,
      now: NOW,
      marker: run.marker,
    }),
  );
}

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  root = await tree([{}, corrigendum(), thirdVersion()]);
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
  store = openDatabase<CentralTables>(parseConnectionUrl(world.adminGroupUrl), 2);
  staff = await seedPublishStaff(app, NOW);
}, 600_000);

afterAll(async () => {
  await app.destroy();
  await store.destroy();
  await removeTrees();
  await world.stop();
});

describe('list of the ready drives (prb_app)', () => {
  it('TC-R1-13-06 (store) lists only a ready drive with a published version', async () => {
    // The seed publishes version 1 (also when TC-R1-13-07 ran first: no order of the tests). The
    // test drives with no published version are not listed.
    await publishForTest(app, { driveCode: CODE, version: 1 });
    expect(await listReadyDrives(app)).toStrictEqual([{ driveCode: CODE, version: 1 }]);
  });

  it('TC-R1-13-07 (store) gives the published version', async () => {
    await publishForTest(app, { driveCode: CODE, version: 1 });
    for (const version of [2, 3]) {
      const run = await record(world.migratorUrl, root, CODE, version);
      expect(run.err).toEqual([]);
      expect(run.code).toBe(0);
    }
    // Version 3 is only recorded: the list gives the published version 1.
    expect(await listReadyDrives(app)).toStrictEqual([{ driveCode: CODE, version: 1 }]);
    await publishCorrigendum();
    expect(await listReadyDrives(app)).toStrictEqual([{ driveCode: CODE, version: 2 }]);
    // Also in a transaction of the prb_app login.
    expect(await app.transaction().execute((trx) => listReadyDrives(trx))).toStrictEqual([
      { driveCode: CODE, version: 2 },
    ]);
  });
});
