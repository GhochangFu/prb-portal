// Tests of the publish store `@prb/drive-config/publish` for the prb_admin login (R1-29, design §8.3,
// §8.4): prepare, approve, refuse, the first publish, the re-check list of a corrigendum and its
// approval, and the drive list with the published version. Each store call runs in withAudit with a
// test context; a refusal throws in the callback, so it writes nothing.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import type { RecheckApplication } from '@prb/drives';
import { loadDriveConfig } from '@prb/drives';
import type { Kysely, Transaction } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recordDriveConfig } from '../src/index.js';
import {
  RecheckPairRefused,
  RecheckPortInvalid,
  RecheckSourceUnavailable,
  approveRecheck,
  RECHECK_EXPORT_BATCH,
  approveVersion,
  collectRecheck,
  compareVersions,
  findRecheckExport,
  listDriveStates,
  listVersions,
  planPublish,
  prepareVersion,
  publishFirst,
  readRecheck,
  readRecheckExportItems,
  readRecheckMarker,
  readVersionConfig,
  refuseRecheck,
  refuseVersion,
  runTestCandidates,
  storeRecheck,
  withdrawVersion,
} from '../src/publish-entry.js';
import type { ApplicationSource, RecheckMarker } from '../src/publish-entry.js';
import { PublishNeedsReadCommitted } from '../src/publish/store.js';
import { listReadyDrives } from '../src/read-entry.js';
import type { CentralTables } from '../src/tables.js';
import {
  corrigendum,
  editedVersionFiles,
  fakeApplicationSource,
  publishForTest,
  recheckTestApplications,
  seedPublishStaff,
  thirdVersion,
} from '../src/test-support/index.js';
import {
  ACTOR,
  REASON,
  record,
  removeTrees,
  sampleWithFee,
  setFullFee,
  tree,
} from './support/record.js';
import { CODE, REPO_DRIVES_ROOT, candidateText, configPath } from './support/trees.js';
import { startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

/** The 4 committed drives. */
const COMMITTED = ['kp_cons_2024', 'kp_si_2023', 'wbp_cons_2024', 'wbp_si_2024'] as const;
/** The drives with no database (rows as the superuser, as list-ready.test.ts). */
const TEST_DRIVES = [
  { code: 't_creating', state: 'creating' },
  { code: 't_failed', state: 'failed' },
] as const;
/** kp_cons_2024 version 4: recorded, then its test set removed as the superuser. */
const NO_SET = 4;
/** kp_cons_2024 version 5: recorded, then a test set whose c32-sample expects online 17100. */
const BAD_SET = 5;
const NOW = new Date('2026-12-10T10:00:00.000Z');
const ZERO_HASH = '0'.repeat(64);
const REFUSAL = 'The fee row does not match the order';

let world: ConfigWorld;
/** A Kysely of the prb_admin login on prb_central: the admin group of the API. */
let app: Kysely<CentralTables>;
/** The prb_app login, for the test support functions. */
let plain: Kysely<unknown>;
let staff: { preparer: string; approver: string; prbAdmin: string };
let fake: ReturnType<typeof fakeApplicationSource>;

/** A refusal of the store: the callback of withAudit throws it, so nothing is written. */
class Refused extends Error {
  constructor(readonly outcome: unknown) {
    super('refused');
  }
}

/** 1 store step in withAudit with a test context. A refusal writes nothing. */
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

function superuser<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withClient(world.admin('prb_central'), fn);
}

async function hashOf(code: string, version: number): Promise<string> {
  return superuser(async (client) => {
    const result = await client.query<{ content_hash: string }>(
      'select content_hash from drive_config_version where drive_code = $1 and version = $2',
      [code, version],
    );
    const hash = result.rows[0]?.content_hash;
    if (hash === undefined) {
      throw new Error('no version row');
    }
    return hash;
  });
}

const prepare = (code: string, version: number, actorId = staff.preparer) =>
  step((trx) => prepareVersion(trx, { driveCode: code, version, actorId, now: NOW }));

async function approve(code: string, version: number, actorId = staff.approver, hash?: string) {
  const contentHash = hash ?? (await hashOf(code, version));
  return step((trx) =>
    approveVersion(trx, { driveCode: code, version, actorId, contentHash, now: NOW }),
  );
}

/** The publish of the API: the first publish, or the re-check list of a corrigendum. */
async function publish(code: string, version: number, source: ApplicationSource = fake) {
  const plan = await planPublish(app, { driveCode: code, version });
  if (!plan.ok) {
    return plan;
  }
  if (plan.kind === 'first') {
    return step((trx) =>
      publishFirst(trx, { driveCode: code, version, actorId: staff.preparer, now: NOW }),
    );
  }
  const run = await collectRecheck(source, {
    driveCode: code,
    oldConfig: plan.oldConfig,
    newConfig: plan.newConfig,
  });
  // The plan that the caller saw: the store refuses when it changed under the lock.
  const expected =
    plan.kind === 'renew'
      ? { kind: 'renew' as const, stored: plan.stored }
      : { kind: 'corrigendum' as const };
  return step((trx) =>
    storeRecheck(trx, {
      driveCode: code,
      version,
      actorId: staff.preparer,
      now: NOW,
      run,
      expect: expected,
    }),
  );
}

/** The count of the audit_event rows of the store steps. */
async function stepEvents(): Promise<number> {
  return superuser(async (client) => {
    const result = await client.query<{ n: number }>(
      "select count(*)::int as n from audit_event where action = 'test.publish_step'",
    );
    return result.rows[0]?.n ?? 0;
  });
}

/** `P(code, n)`: prepare, approve and the first publish. */
async function publishAll(code: string, version: number): Promise<void> {
  expect(await prepare(code, version)).toMatchObject({ ok: true });
  expect(await approve(code, version)).toMatchObject({ ok: true });
  expect(await publish(code, version)).toMatchObject({ ok: true, state: 'published' });
}

/** The marker of the open re-check row of `kp_cons_2024`. */
async function storedMarker(version: number): Promise<RecheckMarker> {
  const plan = await planPublish(app, { driveCode: CODE, version });
  if (!plan.ok || plan.kind !== 'renew') {
    throw new Error('no open re-check');
  }
  return plan.stored;
}

const approveList = (version: number, marker: RecheckMarker, actorId = staff.prbAdmin) =>
  step((trx) =>
    approveRecheck(trx, { driveCode: CODE, version, actorId, reason: null, now: NOW, marker }),
  );

const refuseList = (version: number, reason = REFUSAL) =>
  step((trx) =>
    refuseRecheck(trx, { driveCode: CODE, version, actorId: staff.prbAdmin, reason, now: NOW }),
  );

async function versionOf(code: string): Promise<number | undefined> {
  return (await listReadyDrives(app)).find((drive) => drive.driveCode === code)?.version;
}

interface PublishRow {
  drive_code: string;
  version: number;
  state: string;
  prepared_by: string;
  decided_by: string | null;
  refusal_reason: string | null;
  published_by: string | null;
  content_hash: string;
  decided_at: Date | null;
  withdrawn_by: string | null;
  withdrawn_at: Date | null;
  withdrawal_reason: string | null;
}

async function publishRow(code: string, version: number): Promise<PublishRow | undefined> {
  return superuser(async (client) => {
    const result = await client.query<PublishRow>(
      'select * from drive_config_publish where drive_code = $1 and version = $2',
      [code, version],
    );
    return result.rows[0];
  });
}

interface RecheckRow {
  id: string;
  from_version: number;
  to_version: number;
  state: string;
  checked: number;
  marker_count: number;
  marker_last_id: string | null;
  reason: string | null;
}

async function recheckRows(): Promise<RecheckRow[]> {
  return superuser(async (client) => {
    const result = await client.query<RecheckRow>(
      'select id::text, from_version, to_version, state, checked, marker_count, marker_last_id, reason from drive_config_recheck order by id',
    );
    return result.rows;
  });
}

async function itemRows(): Promise<{ recheck_id: string; application_id: string; kind: string }[]> {
  return superuser(async (client) => {
    const result = await client.query<{ recheck_id: string; application_id: string; kind: string }>(
      'select recheck_id::text, application_id, kind from drive_config_recheck_item order by recheck_id, application_id, kind',
    );
    return result.rows;
  });
}

/** The rows of the 3 tables of a publish as text (for "byte-equal") and the audit counts. */
async function snapshot(): Promise<string[]> {
  return superuser(async (client) => {
    const result = await client.query<{ text: string }>(
      "select row_to_json(p)::text as text from drive_config_publish p union all select row_to_json(r)::text from drive_config_recheck r union all select row_to_json(i)::text from drive_config_recheck_item i union all select (select count(*) from audit_event)::text || ' events' union all select (select count(*) from audit_change)::text || ' changes'",
    );
    return result.rows.map((row) => row.text).sort();
  });
}

/** 2501 copies of `A-0001` with the IDs `B-00001` to `B-02501`. */
function manyApplications(): RecheckApplication[] {
  const [first] = recheckTestApplications();
  if (first === undefined) {
    throw new Error('no application');
  }
  return Array.from({ length: 2501 }, (_, index) => ({
    ...first,
    applicationId: `B-${String(index + 1).padStart(5, '0')}`,
  }));
}

async function configs() {
  const oldConfig = await readVersionConfig(app, CODE, 1);
  const newConfig = await readVersionConfig(app, CODE, 2);
  if (!oldConfig.ok || !newConfig.ok) {
    throw new Error('version not readable');
  }
  return { driveCode: CODE, oldConfig: oldConfig.config, newConfig: newConfig.config };
}

/** Records a version made with editedVersionFiles with the migration login. */
async function recordEdited(version: number): Promise<void> {
  const files = editedVersionFiles({
    root: REPO_DRIVES_ROOT,
    driveCode: CODE,
    version,
    edit: (config) => {
      config.advertisementNo = `KPCONSLADYCONS24/T${String(version)}`;
      setFullFee(config, 16000);
    },
  });
  const result = await recordDriveConfig({
    files,
    actor: ACTOR,
    reason: REASON,
    url: world.migratorUrl,
  });
  expect(result).toMatchObject({ ok: true, recorded: true });
}

/** Deletes the rows of the publish and of the re-check as the superuser (the guard off). */
async function clearPublish(): Promise<void> {
  await superuser(async (client) => {
    await client.query('set session_replication_role = replica');
    await client.query('delete from drive_config_recheck_item');
    await client.query('delete from drive_config_recheck');
    await client.query('delete from drive_config_publish');
    await client.query('set session_replication_role = origin');
  });
}

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  for (const code of COMMITTED) {
    const run = await record(world.migratorUrl, REPO_DRIVES_ROOT, code, 1);
    expect(run.err).toEqual([]);
    expect(run.code).toBe(0);
  }
  const root = await tree([{}, corrigendum(), thirdVersion()]);
  for (const version of [2, 3]) {
    const run = await record(world.migratorUrl, root, CODE, version);
    expect(run.err).toEqual([]);
    expect(run.code).toBe(0);
  }
  await recordEdited(NO_SET);
  await recordEdited(BAD_SET);

  const copies = await tree(TEST_DRIVES.map(({ code }) => ({ code })));
  await superuser(async (client) => {
    for (const { code, state } of TEST_DRIVES) {
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, world.host, world.port, `prb_drive_${code}`, state],
      );
      const files = readFileSync(configPath(copies, code, 1));
      const loaded = loadDriveConfig(files, join(code, 'v1.json'));
      if (!loaded.ok) {
        throw new Error('test drive not loaded');
      }
      await client.query(
        'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 1, $2, $3, $4)',
        [code, loaded.contentHash, loaded.canonicalText, loaded.rules.version],
      );
    }
    // The guard off: the test set table is insert only.
    await client.query('set session_replication_role = replica');
    await client.query(
      'delete from drive_config_test_set where drive_code = $1 and version in ($2, $3)',
      [CODE, NO_SET, BAD_SET],
    );
    await client.query('set session_replication_role = origin');
    await client.query(
      'insert into drive_config_test_set (drive_code, version, candidates) values ($1, $2, $3)',
      [
        CODE,
        BAD_SET,
        candidateText(CODE, BAD_SET, [sampleWithFee({ rowId: 'fee_full', online: 17100 })]),
      ],
    );
  });
  app = openDatabase<CentralTables>(parseConnectionUrl(world.adminGroupUrl), 4);
  plain = openDatabase<unknown>(parseConnectionUrl(world.appUrl), 2);
  staff = await seedPublishStaff(plain, NOW);
}, 600_000);

afterAll(async () => {
  await app.destroy();
  await plain.destroy();
  await removeTrees();
  await world.stop();
});

beforeEach(async () => {
  fake = fakeApplicationSource({ [CODE]: recheckTestApplications() });
  await clearPublish();
});

describe('the drive list uses the published version', () => {
  it('TC-R1-29-50 the list has only drives with a published version', async () => {
    expect(await listReadyDrives(app)).toStrictEqual([]);
    for (const code of ['kp_si_2023', 'kp_cons_2024', 'wbp_cons_2024']) {
      await publishAll(code, 1);
    }
    const expected = [
      { driveCode: 'kp_cons_2024', version: 1 },
      { driveCode: 'kp_si_2023', version: 1 },
      { driveCode: 'wbp_cons_2024', version: 1 },
    ];
    expect(await listReadyDrives(app)).toStrictEqual(expected);
    expect(await app.transaction().execute((trx) => listReadyDrives(trx))).toStrictEqual(expected);
  });

  it('TC-R1-29-53 a drive that is not ready is not listed; a first publish lists at once', async () => {
    for (const { code } of TEST_DRIVES) {
      await publishForTest(plain, { driveCode: code, version: 1 });
      expect((await publishRow(code, 1))?.state).toBe('published');
    }
    expect(await listReadyDrives(app)).toStrictEqual([]);
    await publishAll('wbp_si_2024', 1);
    expect(await listReadyDrives(app)).toStrictEqual([{ driveCode: 'wbp_si_2024', version: 1 }]);
    expect(await recheckRows()).toStrictEqual([]);
  });

  it('TC-R1-29-51 (store) the list changes only at the re-check approval', async () => {
    await publishAll(CODE, 1);
    const steps = [
      () => prepare(CODE, 2),
      () => approve(CODE, 2),
      () => publish(CODE, 2),
      () => refuseList(2),
      () => prepare(CODE, 2),
      () => approve(CODE, 2, staff.prbAdmin),
      () => publish(CODE, 2),
    ];
    for (const run of steps) {
      expect(await run()).toMatchObject({ ok: true });
      expect(await versionOf(CODE)).toBe(1);
    }
    expect(await approveList(2, await storedMarker(2))).toStrictEqual({
      ok: true,
      state: 'published',
      fromVersion: 1,
    });
    expect(await versionOf(CODE)).toBe(2);
    expect((await publishRow(CODE, 1))?.state).toBe('superseded');
  });
});

describe('prepare, approve and refuse', () => {
  it('TC-R1-29-10 (store) prepare order of the checks', async () => {
    expect(await prepare(CODE, NO_SET)).toStrictEqual({
      ok: false,
      code: 'test_candidates_missing',
    });
    await publishAll(CODE, 1);
    expect(await prepare(CODE, 1)).toStrictEqual({
      ok: false,
      code: 'invalid_state',
      state: 'published',
    });
    const inProgress = { ok: false, code: 'version_in_progress', version: 2 };
    expect(await prepare(CODE, 2)).toMatchObject({ ok: true, state: 'prepared', from: 'recorded' });
    expect(await prepare(CODE, 3)).toStrictEqual(inProgress);
    expect(await approve(CODE, 2)).toMatchObject({ ok: true, state: 'approved' });
    expect(await prepare(CODE, 3)).toStrictEqual(inProgress);
    expect(await publish(CODE, 2)).toMatchObject({ ok: true, state: 'awaiting_recheck' });
    expect(await prepare(CODE, 3)).toStrictEqual(inProgress);
    const list = await listVersions(app, CODE);
    expect(list.ok && list.versions.find((entry) => entry.version === 3)?.state).toBe('recorded');

    expect(await prepare('t_creating', 1)).toStrictEqual({ ok: false, code: 'drive_not_ready' });
    expect(await prepare('zz99', 1)).toStrictEqual({ ok: false, code: 'drive_not_found' });
    expect(await prepare('KP_CONS', 1)).toStrictEqual({ ok: false, code: 'drive_not_found' });
    expect(await prepare(CODE, 9)).toStrictEqual({ ok: false, code: 'version_not_found' });
    expect(await prepare(CODE, 0)).toStrictEqual({ ok: false, code: 'version_not_found' });
  });

  it('TC-R1-29-14 (store) the approver is not the preparer', async () => {
    expect(await prepare(CODE, 2)).toMatchObject({ ok: true });
    const before = await snapshot();
    expect(await approve(CODE, 2, staff.preparer)).toStrictEqual({
      ok: false,
      code: 'approver_is_preparer',
    });
    expect(
      await step((trx) =>
        refuseVersion(trx, {
          driveCode: CODE,
          version: 2,
          actorId: staff.preparer,
          reason: 'x',
          now: NOW,
        }),
      ),
    ).toStrictEqual({ ok: false, code: 'approver_is_preparer' });
    expect(await snapshot()).toStrictEqual(before);
    expect((await publishRow(CODE, 2))?.state).toBe('prepared');
  });

  it('TC-R1-29-15 (store) content hash', async () => {
    expect(await prepare(CODE, 2)).toMatchObject({ ok: true });
    const before = await snapshot();
    for (const hash of [ZERO_HASH, await hashOf(CODE, 1)]) {
      expect(await approve(CODE, 2, staff.approver, hash)).toStrictEqual({
        ok: false,
        code: 'content_changed',
      });
    }
    expect(await snapshot()).toStrictEqual(before);
    expect(await approve(CODE, 2)).toStrictEqual({
      ok: true,
      state: 'approved',
      contentHash: await hashOf(CODE, 2),
    });
  });

  it('TC-R1-29-20 (store) test candidates before the approval', async () => {
    expect(await prepare(CODE, BAD_SET)).toMatchObject({ ok: true });
    expect(await approve(CODE, BAD_SET)).toStrictEqual({
      ok: false,
      code: 'test_candidates_failed',
    });
    expect((await publishRow(CODE, BAD_SET))?.state).toBe('prepared');

    const report = await runTestCandidates(app, 'wbp_si_2024', 1);
    const committed = JSON.parse(
      readFileSync(join(REPO_DRIVES_ROOT, 'wbp_si_2024', 'v1.report.json'), 'utf8'),
    ) as { results: unknown[]; total: number };
    expect(report.status).toBe('passed');
    expect(report.total).toBe(committed.total);
    expect(report.failed).toBe(0);
    expect(JSON.parse(JSON.stringify(report.results))).toStrictEqual(committed.results);
    expect(await runTestCandidates(app, CODE, NO_SET)).toStrictEqual({
      status: 'missing',
      total: 0,
      passed: 0,
      failed: 0,
      results: [],
    });
  });

  it('TC-R1-29-45 (store) a refused re-check can be prepared again', async () => {
    await publishAll(CODE, 1);
    await prepare(CODE, 2);
    await approve(CODE, 2);
    expect(await publish(CODE, 2)).toMatchObject({ ok: true, state: 'awaiting_recheck' });
    expect(await refuseList(2)).toStrictEqual({ ok: true, state: 'recheck_refused' });
    expect(await publishRow(CODE, 2)).toMatchObject({
      state: 'recheck_refused',
      refusal_reason: REFUSAL,
    });
    expect(await recheckRows()).toMatchObject([{ state: 'refused', reason: REFUSAL }]);
    expect(await versionOf(CODE)).toBe(1);
    expect(await prepare(CODE, 2)).toMatchObject({
      ok: true,
      state: 'prepared',
      from: 'recheck_refused',
    });
    expect(await publishRow(CODE, 2)).toMatchObject({
      state: 'prepared',
      decided_by: null,
      refusal_reason: null,
      published_by: null,
    });
  });
});

describe('publish and the re-check of a corrigendum', () => {
  it('TC-R1-29-22 (store) a corrigendum stores the list and keeps the published version', async () => {
    await publishAll(CODE, 1);
    await prepare(CODE, 2);
    await approve(CODE, 2);
    const plan = await planPublish(app, { driveCode: CODE, version: 2 });
    expect(plan).toMatchObject({ ok: true, kind: 'corrigendum', fromVersion: 1 });
    const run = await collectRecheck(fake, await configs());
    expect(run).toMatchObject({
      fromVersion: 1,
      toVersion: 2,
      checked: 6,
      notEligible: [],
      otherVersion: 0,
      marker: { count: 6, lastId: 'A-0006' },
    });
    expect(run.feeChanges.map((change) => change.applicationId)).toStrictEqual([
      'A-0001',
      'A-0003',
      'A-0004',
      'A-0005',
    ]);
    expect(
      await step((trx) =>
        storeRecheck(trx, {
          driveCode: CODE,
          version: 2,
          actorId: staff.preparer,
          now: NOW,
          run,
          expect: { kind: 'corrigendum' },
        }),
      ),
    ).toStrictEqual({
      ok: true,
      state: 'awaiting_recheck',
      recheck: { checked: 6, notEligible: 0, feeChanged: 4 },
    });
    expect(await recheckRows()).toMatchObject([
      { from_version: 1, to_version: 2, state: 'awaiting_approval', checked: 6 },
    ]);
    const items = await itemRows();
    expect(items.map((item) => item.kind)).toStrictEqual(Array(4).fill('fee_change'));
    const list = await listVersions(app, CODE);
    expect(list).toMatchObject({ ok: true, publishedVersion: 1 });

    const view = await readRecheck(app, CODE, 2, 2);
    expect(view).toMatchObject({
      ok: true,
      fromVersion: 1,
      toVersion: 2,
      state: 'awaiting_approval',
      checked: 6,
      notEligibleCount: 0,
      feeChangedCount: 4,
      otherVersionCount: 0,
      notEligible: [],
    });
    expect(view.ok && view.feeChanges).toStrictEqual([
      {
        applicationId: 'A-0001',
        status: 'submitted',
        channel: 'online',
        oldFee: 17000,
        newFee: 18000,
        differencePaise: 1000,
      },
      {
        applicationId: 'A-0003',
        status: 'submitted',
        channel: 'online',
        oldFee: 17000,
        newFee: 18000,
        differencePaise: 1000,
      },
    ]);
    // The limit is an integer from 0 to 1000.
    for (const [limit, count] of [
      [Number.NaN, 0],
      [-5, 0],
      [Number.POSITIVE_INFINITY, 4],
      [2.9, 2],
    ] as const) {
      const cut = await readRecheck(app, CODE, 2, limit);
      expect(cut.ok && cut.feeChanges.length).toBe(count);
    }
    expect(await readRecheck(app, CODE, 3, 10)).toStrictEqual({
      ok: false,
      code: 'recheck_not_found',
    });
  });

  it('TC-R1-29-42 (store) paging', async () => {
    fake.set(CODE, manyApplications());
    await publishAll(CODE, 1);
    await prepare(CODE, 2);
    await approve(CODE, 2);
    expect(await publish(CODE, 2)).toStrictEqual({
      ok: true,
      state: 'awaiting_recheck',
      recheck: { checked: 2501, notEligible: 0, feeChanged: 2501 },
    });
    expect(fake.calls).toStrictEqual(
      [null, 'B-01000', 'B-02000', 'B-02501'].map((afterId) => ({
        driveCode: CODE,
        afterId,
        limit: 1000,
      })),
    );
    const items = await itemRows();
    expect(items).toHaveLength(2501);
    expect(new Set(items.map((item) => item.application_id)).size).toBe(2501);
  });

  it('TC-R1-29-49 (store) port contract', async () => {
    const input = await configs();
    const [a1, a2] = recheckTestApplications();
    if (a1 === undefined || a2 === undefined) {
      throw new Error('no application');
    }
    const bad: RecheckApplication[][] = [[a1, a1], [{ ...a1, applicationId: '' }], [a2, a1]];
    for (const apps of bad) {
      fake.set(CODE, apps);
      await expect(collectRecheck(fake, input)).rejects.toBeInstanceOf(RecheckPortInvalid);
      await expect(readRecheckMarker(fake, CODE)).rejects.toBeInstanceOf(RecheckPortInvalid);
    }
    fake.override(() => Promise.resolve(manyApplications().slice(0, 1001)));
    await expect(collectRecheck(fake, input)).rejects.toBeInstanceOf(RecheckPortInvalid);
    fake.override(() =>
      Promise.resolve([{ ...a1, status: 'sent' }] as unknown as RecheckApplication[]),
    );
    await expect(collectRecheck(fake, input)).rejects.toBeInstanceOf(RecheckPortInvalid);
    fake.override(null);

    fake.set(CODE, recheckTestApplications());
    fake.failNext(1);
    const failed = await collectRecheck(fake, input).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(RecheckSourceUnavailable);
    fake.override(() => Promise.reject(new Error('connection to app-db.internal failed')));
    const thrown = await readRecheckMarker(fake, CODE).catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(RecheckSourceUnavailable);
    expect((thrown as Error).message).not.toContain('app-db');
    expect((thrown as Error).message).not.toContain('connection');
    fake.override(null);
    expect(await readRecheckMarker(fake, CODE)).toStrictEqual({ count: 6, lastId: 'A-0006' });
    fake.set(CODE, []);
    expect(await readRecheckMarker(fake, CODE)).toStrictEqual({ count: 0, lastId: null });
    // A pair that recheckApplications refuses: a named error with a fixed message.
    const swapped = { driveCode: CODE, oldConfig: input.newConfig, newConfig: input.oldConfig };
    const pair = await collectRecheck(fake, swapped).catch((error: unknown) => error);
    expect(pair).toBeInstanceOf(RecheckPairRefused);
    expect((pair as Error).message).toBe('recheck_pair_refused');
  });

  it('TC-R1-29-86 (store) a changed marker', async () => {
    await publishAll(CODE, 1);
    await prepare(CODE, 2);
    await approve(CODE, 2);
    expect(await publish(CODE, 2)).toMatchObject({ ok: true, state: 'awaiting_recheck' });
    const [a1] = recheckTestApplications();
    if (a1 === undefined) {
      throw new Error('no application');
    }
    fake.set(CODE, [...recheckTestApplications(), { ...a1, applicationId: 'A-0008' }]);
    const marker = await readRecheckMarker(fake, CODE);
    expect(marker).toStrictEqual({ count: 7, lastId: 'A-0008' });

    const before = await snapshot();
    expect(await approveList(2, marker)).toStrictEqual({ ok: false, code: 'recheck_stale' });
    expect(await snapshot()).toStrictEqual(before);

    const plan = await planPublish(app, { driveCode: CODE, version: 2 });
    expect(plan).toMatchObject({
      ok: true,
      kind: 'renew',
      fromVersion: 1,
      stored: { count: 6, lastId: 'A-0006' },
    });
    expect(await publish(CODE, 2)).toStrictEqual({
      ok: true,
      state: 'awaiting_recheck',
      recheck: { checked: 7, notEligible: 0, feeChanged: 5 },
    });
    expect((await recheckRows()).map((row) => [row.state, row.marker_count])).toStrictEqual([
      ['stale', 6],
      ['awaiting_approval', 7],
    ]);
    expect(await approveList(2, marker)).toStrictEqual({
      ok: true,
      state: 'published',
      fromVersion: 1,
    });
    expect((await publishRow(CODE, 1))?.state).toBe('superseded');
    expect((await publishRow(CODE, 2))?.state).toBe('published');
    expect((await recheckRows()).map((row) => row.state)).toStrictEqual(['stale', 'approved']);
  });

  it('TC-R1-29-90 (store) the approval of a re-check checks that the drive is still ready', async () => {
    await publishAll(CODE, 1);
    await prepare(CODE, 2);
    await approve(CODE, 2);
    expect(await publish(CODE, 2)).toMatchObject({ ok: true, state: 'awaiting_recheck' });
    const marker = await storedMarker(2);
    const setState = (state: string) =>
      superuser((client) =>
        client.query('update drive_database set state = $2 where drive_code = $1', [CODE, state]),
      );
    await setState('failed');
    try {
      const before = await snapshot();
      const events = await stepEvents();
      expect(await approveList(2, marker)).toStrictEqual({ ok: false, code: 'drive_not_ready' });
      expect(await snapshot()).toStrictEqual(before);
      expect(await stepEvents()).toBe(events);
      expect((await publishRow(CODE, 2))?.state).toBe('awaiting_recheck');
      expect((await publishRow(CODE, 1))?.state).toBe('published');
      expect(await recheckRows()).toMatchObject([{ state: 'awaiting_approval' }]);
      // The refusal of the re-check still works.
      expect(await refuseList(2)).toStrictEqual({ ok: true, state: 'recheck_refused' });
      expect((await publishRow(CODE, 1))?.state).toBe('published');
    } finally {
      await setState('ready');
    }
  });

  it('TC-R1-29-23 (store) publish checks the published version again', async () => {
    await publishAll(CODE, 1);
    await prepare(CODE, 2);
    expect(
      await step((trx) =>
        refuseVersion(trx, {
          driveCode: CODE,
          version: 2,
          actorId: staff.approver,
          reason: 'x',
          now: NOW,
        }),
      ),
    ).toStrictEqual({ ok: true, state: 'refused' });
    await prepare(CODE, 3);
    await approve(CODE, 3);
    expect(await publish(CODE, 3)).toMatchObject({ ok: true, state: 'awaiting_recheck' });
    expect(await approveList(3, await storedMarker(3))).toMatchObject({ ok: true });
    expect(await versionOf(CODE)).toBe(3);
    await superuser(async (client) => {
      await client.query('begin');
      await client.query(
        "select set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test', true)",
      );
      await client.query(
        "update drive_config_publish set state = 'approved', refusal_reason = null where drive_code = $1 and version = 2",
        [CODE],
      );
      await client.query('commit');
    });
    expect(await planPublish(app, { driveCode: CODE, version: 2 })).toStrictEqual({
      ok: false,
      code: 'version_not_newer',
    });
    expect(await versionOf(CODE)).toBe(3);
  });
});

describe('2 requests at the same time on 1 drive', () => {
  it('TC-R1-29-66 (store, isolation) a write function refuses a transaction that is not read committed', async () => {
    for (const level of ['repeatable read', 'serializable'] as const) {
      await expect(
        app
          .transaction()
          .setIsolationLevel(level)
          .execute((trx) =>
            prepareVersion(trx, {
              driveCode: CODE,
              version: 2,
              actorId: staff.preparer,
              now: NOW,
            }),
          ),
      ).rejects.toBeInstanceOf(PublishNeedsReadCommitted);
    }
    expect(await publishRow(CODE, 2)).toBeUndefined();
  });

  it('TC-R1-29-65 (store) 2 corrigendum publishes at the same time give exactly 1 success', async () => {
    for (let round = 0; round < 5; round += 1) {
      await clearPublish();
      await publishAll(CODE, 1);
      await prepare(CODE, 2);
      await approve(CODE, 2);
      const events = await stepEvents();
      const results = await Promise.all([publish(CODE, 2), publish(CODE, 2)]);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      expect(results.find((result) => !result.ok)).toStrictEqual({
        ok: false,
        code: 'invalid_state',
        state: 'awaiting_recheck',
      });
      expect((await recheckRows()).map((row) => row.state)).toStrictEqual(['awaiting_approval']);
      expect(await stepEvents()).toBe(events + 1);
    }
  });

  it('TC-R1-29-65 (store, renew) 2 new lists at the same time give exactly 1 success', async () => {
    const [a1] = recheckTestApplications();
    if (a1 === undefined) {
      throw new Error('no application');
    }
    for (let round = 0; round < 5; round += 1) {
      await clearPublish();
      fake.set(CODE, recheckTestApplications());
      await publishAll(CODE, 1);
      await prepare(CODE, 2);
      await approve(CODE, 2);
      expect(await publish(CODE, 2)).toMatchObject({ ok: true, state: 'awaiting_recheck' });
      // An unchanged marker makes no new list (planner decision P1).
      const same = await snapshot();
      expect(await publish(CODE, 2)).toStrictEqual({
        ok: false,
        code: 'invalid_state',
        state: 'awaiting_recheck',
      });
      expect(await snapshot()).toStrictEqual(same);
      fake.set(CODE, [...recheckTestApplications(), { ...a1, applicationId: 'A-0008' }]);
      const events = await stepEvents();
      const results = await Promise.all([publish(CODE, 2), publish(CODE, 2)]);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      expect(results.find((result) => !result.ok)).toStrictEqual({
        ok: false,
        code: 'invalid_state',
        state: 'awaiting_recheck',
      });
      expect((await recheckRows()).map((row) => [row.state, row.marker_count])).toStrictEqual([
        ['stale', 6],
        ['awaiting_approval', 7],
      ]);
      expect(await stepEvents()).toBe(events + 1);
    }
  });
  it('TC-R1-29-66 (store) 2 prepares of 2 versions give exactly 1 success', async () => {
    for (let round = 0; round < 5; round += 1) {
      await clearPublish();
      const results = await Promise.all([prepare(CODE, 2), prepare(CODE, 3)]);
      const done = results.filter((result) => result.ok);
      expect(done).toHaveLength(1);
      const other = results.find((result) => !result.ok);
      const winner = results[0].ok ? 2 : 3;
      expect(other).toStrictEqual({ ok: false, code: 'version_in_progress', version: winner });
    }
  });

  it('TC-R1-29-63 (store) 2 approvals give exactly 1 success', async () => {
    for (let round = 0; round < 5; round += 1) {
      await clearPublish();
      await prepare(CODE, 2);
      const results = await Promise.all([
        approve(CODE, 2, staff.approver),
        approve(CODE, 2, staff.prbAdmin),
      ]);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      expect(results.find((result) => !result.ok)).toStrictEqual({
        ok: false,
        code: 'invalid_state',
        state: 'approved',
      });
    }
  });
});

describe('the read functions of the publish', () => {
  it('TC-R1-29-04 (store) the version list, highest version first', async () => {
    await publishAll(CODE, 1);
    await prepare(CODE, 2);
    await approve(CODE, 2);
    const list = await listVersions(app, CODE);
    if (!list.ok) {
      throw new Error('no list');
    }
    expect(list.publishedVersion).toBe(1);
    expect(list.versions.map((entry) => [entry.version, entry.state])).toStrictEqual([
      [BAD_SET, 'recorded'],
      [NO_SET, 'recorded'],
      [3, 'recorded'],
      [2, 'approved'],
      [1, 'published'],
    ]);
    expect(list.versions[3]).toMatchObject({
      contentHash: await hashOf(CODE, 2),
      preparedBy: staff.preparer,
      decidedBy: staff.approver,
      publishedBy: null,
      liveAt: null,
    });
    expect(list.versions[2]).toMatchObject({ preparedBy: null, decidedBy: null });
    expect(await listVersions(app, 'zz99')).toStrictEqual({ ok: false, code: 'drive_not_found' });
    expect(await listVersions(app, 't_failed')).toMatchObject({
      ok: true,
      publishedVersion: null,
      versions: [{ version: 1, state: 'recorded' }],
    });
  });

  it('TC-R1-29-88 (store) the time of the publish request and the live time', async () => {
    const t0 = new Date('2026-12-10T08:00:00.000Z');
    const t1 = new Date('2026-12-10T09:00:00.000Z');
    const t2 = new Date('2026-12-10T10:00:00.000Z');
    const entryOf = async (version: number) => {
      const list = await listVersions(app, CODE);
      if (!list.ok) {
        throw new Error('no list');
      }
      return list.versions.find((entry) => entry.version === version);
    };
    expect(await prepare(CODE, 1)).toMatchObject({ ok: true });
    expect(await approve(CODE, 1)).toMatchObject({ ok: true });
    expect(
      await step((trx) =>
        publishFirst(trx, { driveCode: CODE, version: 1, actorId: staff.preparer, now: t0 }),
      ),
    ).toMatchObject({ ok: true });
    // A first publish is live at once.
    expect(await entryOf(1)).toMatchObject({ publishedAt: t0, liveAt: t0 });

    await prepare(CODE, 2);
    await approve(CODE, 2);
    const run = await collectRecheck(fake, await configs());
    expect(
      await step((trx) =>
        storeRecheck(trx, {
          driveCode: CODE,
          version: 2,
          actorId: staff.approver,
          now: t1,
          run,
          expect: { kind: 'corrigendum' },
        }),
      ),
    ).toMatchObject({ ok: true });
    // The publish request of version 2: it is not live.
    expect(await entryOf(2)).toMatchObject({
      state: 'awaiting_recheck',
      publishedBy: staff.approver,
      publishedAt: t1,
      liveAt: null,
    });
    expect(await entryOf(3)).toMatchObject({ publishedAt: null, liveAt: null });

    const marker = await storedMarker(2);
    expect(
      await step((trx) =>
        approveRecheck(trx, {
          driveCode: CODE,
          version: 2,
          actorId: staff.prbAdmin,
          reason: null,
          now: t2,
          marker,
        }),
      ),
    ).toMatchObject({ ok: true });
    expect(await entryOf(2)).toMatchObject({
      state: 'published',
      publishedBy: staff.approver,
      publishedAt: t1,
      liveAt: t2,
    });
    expect(await entryOf(1)).toMatchObject({ state: 'superseded', liveAt: t0 });
  });

  it('TC-R1-29-88 (store) a prepare after a refused re-check has no publish time and no live time', async () => {
    await publishAll(CODE, 1);
    await prepare(CODE, 2);
    await approve(CODE, 2);
    expect(await publish(CODE, 2)).toMatchObject({ ok: true, state: 'awaiting_recheck' });
    expect(await refuseList(2)).toMatchObject({ ok: true });
    expect(await prepare(CODE, 2)).toMatchObject({ ok: true, from: 'recheck_refused' });
    const list = await listVersions(app, CODE);
    expect(list.ok && list.versions.find((entry) => entry.version === 2)).toMatchObject({
      state: 'prepared',
      publishedBy: null,
      publishedAt: null,
      liveAt: null,
    });
  });

  it('TC-R1-29-87 (store) the drive list with the publish states', async () => {
    await publishAll(CODE, 1);
    await prepare(CODE, 2);
    const drives = await listDriveStates(app);
    expect(drives.map((drive) => drive.driveCode)).toStrictEqual([
      'kp_cons_2024',
      'kp_si_2023',
      't_creating',
      't_failed',
      'wbp_cons_2024',
      'wbp_si_2024',
    ]);
    expect(drives[0]).toMatchObject({
      driveState: 'ready',
      publishedVersion: 1,
      inProgress: { version: 2, state: 'prepared' },
      latestVersion: BAD_SET,
    });
    expect(drives[0]?.names?.en).toEqual(expect.any(String));
    expect(drives[2]).toMatchObject({
      driveState: 'creating',
      publishedVersion: null,
      inProgress: null,
      latestVersion: 1,
    });
  });

  it('TC-R1-29-26 (store) compare 2 versions', async () => {
    const compared = await compareVersions(app, CODE, 1, 2);
    expect(compared).toMatchObject({ ok: true, identical: false });
    expect(compared.ok && compared.sections.fees).toStrictEqual([
      {
        path: 'rules.fee.rows[1].applicationFee',
        item: 'fee row fee_full',
        change: 'changed',
        old: 15000,
        new: 16000,
      },
    ]);
    expect(await compareVersions(app, CODE, 2, 2)).toStrictEqual({
      ok: false,
      code: 'same_version',
    });
    expect(await compareVersions(app, CODE, 1, 7)).toStrictEqual({
      ok: false,
      code: 'version_not_found',
    });
    expect(await compareVersions(app, 'kp_si_2023', 1, 2)).toStrictEqual({
      ok: false,
      code: 'version_not_found',
    });
  });
});

describe('withdraw of an approved version (R1-56)', () => {
  const R1 = 'The advertisement is cancelled by order 7/2026';
  const withdraw = (code: string, version: number, actorId = staff.approver, reason = R1) =>
    step((trx) => withdrawVersion(trx, { driveCode: code, version, actorId, reason, now: NOW }));

  /** G2 of the test-case file: version 1 published, version 2 approved. */
  async function g2(): Promise<void> {
    await publishAll(CODE, 1);
    expect(await prepare(CODE, 2)).toMatchObject({ ok: true });
    expect(await approve(CODE, 2)).toMatchObject({ ok: true });
  }

  it('TC-R1-56-01 (store) withdraw moves approved to withdrawn and sets the 3 columns', async () => {
    await g2();
    const before = await publishRow(CODE, 2);
    const events = await stepEvents();
    expect(await withdraw(CODE, 2)).toStrictEqual({ ok: true, state: 'withdrawn' });
    expect(await publishRow(CODE, 2)).toMatchObject({
      state: 'withdrawn',
      withdrawn_by: staff.approver,
      withdrawn_at: NOW,
      withdrawal_reason: R1,
      prepared_by: before?.prepared_by,
      decided_by: before?.decided_by,
      content_hash: before?.content_hash,
      published_by: null,
    });
    const list = await listVersions(app, CODE);
    if (!list.ok) {
      throw new Error('no list');
    }
    for (const entry of list.versions) {
      if (entry.version === 2) {
        expect(entry).toMatchObject({
          state: 'withdrawn',
          withdrawnBy: staff.approver,
          withdrawnAt: NOW,
          withdrawalReason: R1,
        });
      } else {
        expect(entry, String(entry.version)).toMatchObject({
          withdrawnBy: null,
          withdrawnAt: null,
          withdrawalReason: null,
        });
      }
    }
    const drive = (await listDriveStates(app)).find((entry) => entry.driveCode === CODE);
    expect(drive?.inProgress).toBeNull();
    expect(await versionOf(CODE)).toBe(1);
    expect(await stepEvents()).toBe(events + 1);
    expect(fake.calls).toEqual([]);

    // The preparer can also withdraw.
    await clearPublish();
    await g2();
    expect(await withdraw(CODE, 2, staff.preparer)).toMatchObject({ ok: true });
  });

  it('TC-R1-56-04 (store) a withdrawn version is prepared again and the 3 columns are cleared', async () => {
    await g2();
    expect(await withdraw(CODE, 2)).toMatchObject({ ok: true });
    expect(await approve(CODE, 2)).toStrictEqual({
      ok: false,
      code: 'invalid_state',
      state: 'withdrawn',
    });
    expect(await publish(CODE, 2)).toStrictEqual({
      ok: false,
      code: 'invalid_state',
      state: 'withdrawn',
    });
    expect(await prepare(CODE, 2)).toMatchObject({
      ok: true,
      state: 'prepared',
      from: 'withdrawn',
    });
    expect(await publishRow(CODE, 2)).toMatchObject({
      state: 'prepared',
      decided_by: null,
      decided_at: null,
      withdrawn_by: null,
      withdrawn_at: null,
      withdrawal_reason: null,
    });
    expect(await approve(CODE, 2, staff.preparer)).toStrictEqual({
      ok: false,
      code: 'approver_is_preparer',
    });
    expect(await approve(CODE, 2)).toMatchObject({ ok: true });

    // A second run: after the withdraw of version 2, version 3 can be prepared.
    await clearPublish();
    await g2();
    expect(await withdraw(CODE, 2)).toMatchObject({ ok: true });
    expect(await prepare(CODE, 3)).toMatchObject({ ok: true, state: 'prepared' });
  });

  it('TC-R1-56-06 (store) each state that is not approved refuses the withdraw', async () => {
    await publishAll(CODE, 1);
    const unchanged = async (outcome: Promise<unknown>, expected: unknown): Promise<void> => {
      const rows = await snapshot();
      const events = await stepEvents();
      expect(await outcome).toStrictEqual(expected);
      expect(await snapshot()).toStrictEqual(rows);
      expect(await stepEvents()).toBe(events);
    };
    const invalid = (state: string) => ({ ok: false, code: 'invalid_state', state });

    await unchanged(withdraw(CODE, 2), invalid('recorded'));
    expect(await prepare(CODE, 2)).toMatchObject({ ok: true });
    await unchanged(withdraw(CODE, 2), invalid('prepared'));
    expect(
      await step((trx) =>
        refuseVersion(trx, {
          driveCode: CODE,
          version: 2,
          actorId: staff.approver,
          reason: REFUSAL,
          now: NOW,
        }),
      ),
    ).toMatchObject({ ok: true });
    await unchanged(withdraw(CODE, 2), invalid('refused'));
    await unchanged(withdraw(CODE, 1), invalid('published'));
    expect(await prepare(CODE, 2)).toMatchObject({ ok: true });
    expect(await approve(CODE, 2)).toMatchObject({ ok: true });
    expect(await withdraw(CODE, 2)).toMatchObject({ ok: true });
    await unchanged(withdraw(CODE, 2), invalid('withdrawn'));
    await unchanged(withdraw(CODE, 99), { ok: false, code: 'version_not_found' });
    await unchanged(withdraw('zz99', 1), { ok: false, code: 'drive_not_found' });

    // A bad reason is an error of the caller (the API checks the reason first): it throws.
    await clearPublish();
    await g2();
    for (const reason of ['', 'ক'.repeat(1001)]) {
      const rows = await snapshot();
      const events = await stepEvents();
      await expect(withdraw(CODE, 2, staff.approver, reason)).rejects.toThrow(RangeError);
      expect(await snapshot()).toStrictEqual(rows);
      expect(await stepEvents()).toBe(events);
    }
    expect(await withdraw(CODE, 2, staff.approver, 'ক'.repeat(1000))).toMatchObject({ ok: true });
  });

  it('TC-R1-56-07 (store) a drive that is not ready does not stop the withdraw', async () => {
    const hash = await hashOf('t_failed', 1);
    await superuser(async (client) => {
      await client.query('begin');
      await client.query(
        "select set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test', true)",
      );
      await client.query(
        "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at) values ('t_failed', 1, 'approved', $1, $2, now(), $3, now())",
        [hash, staff.preparer, staff.approver],
      );
      await client.query('commit');
    });
    expect(await withdraw('t_failed', 1)).toStrictEqual({ ok: true, state: 'withdrawn' });
  });
});

describe('reads of the re-check export (R1-55)', () => {
  /** G3 of the test-case file: version 2 in `awaiting_recheck` with 1 re-check list. */
  async function g3(): Promise<void> {
    await publishAll(CODE, 1);
    expect(await prepare(CODE, 2)).toMatchObject({ ok: true });
    expect(await approve(CODE, 2)).toMatchObject({ ok: true });
    expect(await publish(CODE, 2)).toMatchObject({ ok: true, state: 'awaiting_recheck' });
  }

  /** The newest list of version 2, or an error. */
  async function found(list: 'not_eligible' | 'fee_changes') {
    const result = await findRecheckExport(app, CODE, 2, list);
    if (!result.ok) {
      throw new Error(`no list: ${result.code}`);
    }
    return result;
  }

  const read = (recheckId: string, list: 'not_eligible' | 'fee_changes', afterId: string | null) =>
    readRecheckExportItems(app, { recheckId, list, afterId, limit: RECHECK_EXPORT_BATCH });

  it('TC-R1-55-03 (store) the count and the entries of each kind; a kind with 0 entries', async () => {
    await g3();
    const [list] = await recheckRows();
    const fees = await found('fee_changes');
    expect(fees).toStrictEqual({ ok: true, recheckId: list?.id, rows: 4 });
    expect(await found('not_eligible')).toStrictEqual({ ok: true, recheckId: list?.id, rows: 0 });
    expect(RECHECK_EXPORT_BATCH).toBe(1000);
    const items = await read(fees.recheckId, 'fee_changes', null);
    expect(items.map((item) => item.applicationId)).toStrictEqual([
      'A-0001',
      'A-0003',
      'A-0004',
      'A-0005',
    ]);
    for (const item of items) {
      const esahaj = item.applicationId === 'A-0005';
      expect(item, item.applicationId).toMatchObject({
        channel: esahaj ? 'esahaj' : 'online',
        ageResult: null,
        failedRules: [],
        oldFeePaise: esahaj ? '19300' : '17000',
        oldFeeCode: null,
        newFeePaise: esahaj ? '20300' : '18000',
        newFeeCode: null,
        differencePaise: '1000',
      });
      expect(['draft', 'submitted']).toContain(item.status);
    }
    expect(await read(fees.recheckId, 'not_eligible', null)).toStrictEqual([]);
  });

  it('TC-R1-55-04 (store) keyset batches with no offset', async () => {
    fake.set(CODE, manyApplications());
    await g3();
    const fees = await found('fee_changes');
    expect(fees.rows).toBe(2501);
    const ids: string[] = [];
    const sizes: number[] = [];
    for (const afterId of [null, 'B-01000', 'B-02000']) {
      const batch = await read(fees.recheckId, 'fee_changes', afterId);
      sizes.push(batch.length);
      ids.push(...batch.map((item) => item.applicationId));
      if (afterId === 'B-01000') {
        expect(batch[0]?.applicationId).toBe('B-01001');
      }
    }
    expect(sizes).toStrictEqual([1000, 1000, 501]);
    expect(ids).toStrictEqual(
      Array.from({ length: 2501 }, (_, index) => `B-${String(index + 1).padStart(5, '0')}`),
    );
    for (const limit of [0, 1001, 1.5]) {
      await expect(
        readRecheckExportItems(app, {
          recheckId: fees.recheckId,
          list: 'fee_changes',
          afterId: null,
          limit,
        }),
      ).rejects.toThrow(RangeError);
    }
  });

  it('TC-R1-55-05 (store) the order is collate "C"', async () => {
    await g3();
    // GS: the list of G3 stale and 1 new list with 5 items, as the superuser.
    const newId = await superuser(async (client) => {
      await client.query('begin');
      await client.query(
        "select set_config('prb.actor_role', 'system', true), set_config('prb.actor_id', 'staff-test', true), set_config('prb.reason', 'test', true)",
      );
      await client.query(
        "update drive_config_recheck set state = 'stale' where drive_code = $1 and to_version = 2",
        [CODE],
      );
      const inserted = await client.query<{ id: string }>(
        "insert into drive_config_recheck (drive_code, from_version, to_version, state, made_at, checked, not_eligible, fee_changed, other_version, marker_count, marker_last_id) values ($1, 1, 2, 'awaiting_approval', now(), 5, 2, 3, 0, 5, 'a-3') returning id::text as id",
        [CODE],
      );
      const id = inserted.rows[0]?.id ?? '';
      await client.query(
        "insert into drive_config_recheck_item (recheck_id, application_id, kind, status, channel, age_result, failed_rules, old_fee_paise, old_fee_code, new_fee_paise, new_fee_code, difference_paise) values ($1::bigint, '-A1', 'not_eligible', 'submitted', null, '=HYPERLINK(\"http://evil.example\",\"x\")', '[\"@x\", \"+y\"]', null, null, null, null, null), ($1::bigint, 'A-2', 'not_eligible', 'submitted', null, 'over_age', '[\"age\", \"domicile_ur\"]', null, null, null, null, null), ($1::bigint, 'a-3', 'fee_change', 'submitted', 'online', null, null, 17000, null, 16000, null, -1000), ($1::bigint, 'B-4', 'fee_change', 'draft', 'esahaj', null, null, 19300, null, null, '＝1', null), ($1::bigint, 'A-5', 'fee_change', 'submitted', 'online', null, null, null, 'a,\"b\"', 2000, null, null)",
        [id],
      );
      await client.query('commit');
      return id;
    });
    const fees = await found('fee_changes');
    expect(fees).toStrictEqual({ ok: true, recheckId: newId, rows: 3 });
    const feeItems = await read(newId, 'fee_changes', null);
    expect(feeItems.map((item) => item.applicationId)).toStrictEqual(['A-5', 'B-4', 'a-3']);
    expect(feeItems[0]).toMatchObject({
      oldFeePaise: null,
      oldFeeCode: 'a,"b"',
      newFeePaise: '2000',
    });
    expect(feeItems[1]).toMatchObject({ newFeeCode: '＝1', differencePaise: null });
    expect(feeItems[2]).toMatchObject({ differencePaise: '-1000' });
    const notEligible = await found('not_eligible');
    expect(notEligible.rows).toBe(2);
    const items = await read(newId, 'not_eligible', null);
    expect(items.map((item) => item.applicationId)).toStrictEqual(['-A1', 'A-2']);
    expect(items[0]).toMatchObject({
      ageResult: '=HYPERLINK("http://evil.example","x")',
      failedRules: ['@x', '+y'],
      channel: null,
    });
    expect(items[1]).toMatchObject({ ageResult: 'over_age', failedRules: ['age', 'domicile_ur'] });
  });

  it('TC-R1-55-06 (store) the newest list in each state; no list', async () => {
    await g3();
    expect(await approveList(2, await storedMarker(2))).toMatchObject({ ok: true });
    expect((await found('fee_changes')).rows).toBe(4);

    await clearPublish();
    await g3();
    expect(await refuseList(2)).toMatchObject({ ok: true });
    expect((await found('fee_changes')).rows).toBe(4);

    for (const version of [1, 3]) {
      expect(await findRecheckExport(app, CODE, version, 'fee_changes')).toStrictEqual({
        ok: false,
        code: 'recheck_not_found',
      });
    }
    expect(await findRecheckExport(app, CODE, 99, 'fee_changes')).toStrictEqual({
      ok: false,
      code: 'version_not_found',
    });
    expect(await findRecheckExport(app, 'zz99', 2, 'fee_changes')).toStrictEqual({
      ok: false,
      code: 'drive_not_found',
    });
  });
});
