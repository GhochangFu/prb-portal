// R1-90, owner answer Q4 (b) of #122: the "fits page 2" check (`legacy_layout_overflow`) runs only
// at upload and at publish. A version that is already stored always loads again: the read of the
// PDF job and the read of the publish pages do not refuse it. The prepare of the publish refuses it.
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { encodeUtf8, sha256Hex } from '@prb/drives';
import type { Kysely, Transaction } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readConfigVersion } from '../src/index.js';
import {
  approveVersion,
  planPublish,
  prepareVersion,
  readVersionConfig,
} from '../src/publish-entry.js';
import { seedPublishStaff } from '../src/test-support/index.js';
import type { CentralTables } from '../src/tables.js';
import { record, removeTrees, tree } from './support/record.js';
import { longPdf } from './support/trees.js';
import type { JsonObject } from './support/trees.js';
import { MIGRATOR_PASSWORD, startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

/** The drive of this file: version 1 fits, version 2 (stored before R1-90) does not fit. */
const CODE_L = 'test_layout_stored';
const NOW = new Date('2026-12-22T10:00:00.000Z');

let world: ConfigWorld;
/** The prb_admin login: the admin group of the API. */
let app: Kysely<CentralTables>;
let staff: { preparer: string; approver: string; prbAdmin: string };
/** The content hash of the stored version 2. */
let hash2: string;

/** A refusal of the store: the callback of withAudit throws it, so nothing is written. */
class Refused extends Error {
  constructor(readonly outcome: unknown) {
    super('refused');
  }
}

/** 1 store step in withAudit with a test context, as publish.test.ts. */
async function step<T extends { ok: boolean }>(
  fn: (trx: Transaction<CentralTables>) => Promise<T>,
): Promise<T> {
  try {
    return await withAudit(
      app,
      { actorId: null, actorRole: 'system', action: 'test.publish_step', ip: null },
      async (trx) => {
        const result = await fn(trx);
        if (!result.ok) {
          throw new Refused(result);
        }
        return result;
      },
      { isolationLevel: 'read committed' },
    );
  } catch (error) {
    if (error instanceof Refused) {
      return error.outcome as T;
    }
    throw error;
  }
}

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  const root = await tree([{ code: CODE_L }]);
  const run = await record(world.migratorUrl, root, CODE_L, 1);
  expect(run.err).toEqual([]);
  expect(run.code).toBe(0);

  // Version 2 as a version that an upload before R1-90 stored: version 1 with a pdf block of 14
  // long text lines. The upload of today refuses it (TC-R1-90-15), so prb_migrator writes the row.
  const first = await withClient(world.admin('prb_central'), async (client) => {
    const result = await client.query<{ content: string }>(
      'select content from drive_config_version where drive_code = $1 and version = 1',
      [CODE_L],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no version row');
    return row.content;
  });
  const config = JSON.parse(first) as JsonObject;
  config.version = 2;
  (config.rules as JsonObject).version = `${CODE_L}.v2`;
  longPdf(config);
  const content = JSON.stringify(config);
  hash2 = sha256Hex(encodeUtf8(content));
  await withClient(world.as('prb_migrator', MIGRATOR_PASSWORD, 'prb_central'), (client) =>
    client.query(
      'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 2, $2, $3, $4)',
      [CODE_L, hash2, content, `${CODE_L}.v2`],
    ),
  );
  app = openDatabase<CentralTables>(parseConnectionUrl(world.adminGroupUrl), 2);
  staff = await seedPublishStaff(app as unknown as Kysely<unknown>, NOW);
}, 600_000);

afterAll(async () => {
  await app.destroy();
  await removeTrees();
  await world.stop();
});

describe('R1-90: the page 2 check only at upload and at publish', () => {
  it('TC-R1-90-16 a stored version that does not fit page 2 still loads on read', async () => {
    const read = await readConfigVersion(app, CODE_L, 2);
    expect(read).toMatchObject({ ok: true, driveCode: CODE_L, version: 2 });
    if (!read.ok) throw new Error('not loaded');
    expect(read.facts.pdf?.lines).toHaveLength(14);

    const view = await readVersionConfig(app, CODE_L, 2);
    expect(view).toMatchObject({ ok: true, contentHash: hash2 });
    if (!view.ok) throw new Error('not loaded');
    expect(view.config.facts.pdf?.lines).toHaveLength(14);
  });

  it('TC-R1-90-17 (publish) the prepare refuses a stored version that does not fit page 2', async () => {
    const prepared = await step((trx) =>
      prepareVersion(trx, { driveCode: CODE_L, version: 2, actorId: 'staff-0001', now: NOW }),
    );
    expect(prepared).toStrictEqual({ ok: false, code: 'legacy_layout_overflow' });
    // The version stays readable after the refusal.
    expect(await readConfigVersion(app as unknown as Kysely<unknown>, CODE_L, 2)).toMatchObject({
      ok: true,
    });
  });

  it('TC-R1-90-17 (publish) the approval and the publish plan refuse it too', async () => {
    // A prepare from before R1-90 (as the superuser): the version waits for the approval.
    const publishRow = (state: string) =>
      withClient(world.admin('prb_central'), (client) =>
        client.query(
          'insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at) values ($1, 2, $2, $3, $4, $5) on conflict (drive_code, version) do update set state = excluded.state',
          [CODE_L, state, hash2, staff.preparer, NOW],
        ),
      );
    await publishRow('prepared');
    const approved = await step((trx) =>
      approveVersion(trx, {
        driveCode: CODE_L,
        version: 2,
        actorId: staff.approver,
        contentHash: hash2,
        now: NOW,
      }),
    );
    expect(approved).toStrictEqual({ ok: false, code: 'legacy_layout_overflow' });

    // An approval from before R1-90: the publish plan refuses the version.
    await publishRow('approved');
    expect(await planPublish(app, { driveCode: CODE_L, version: 2 })).toStrictEqual({
      ok: false,
      code: 'legacy_layout_overflow',
    });
    expect(await readVersionConfig(app, CODE_L, 2)).toMatchObject({ ok: true });
  });
});
