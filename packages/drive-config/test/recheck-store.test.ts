// The rows of a re-check run (R1-92, TC-R1-92-30 to TC-R1-92-37): start, entries, heartbeat, finish,
// fail, and the approval with the late applications. Each write runs in withAudit with the login
// prb_admin. A refusal throws in the callback, so it writes nothing.
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import type { Kysely } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  approveRecheck,
  approveVersion,
  beatRecheck,
  collectLate,
  collectRecheck,
  failRecheck,
  findRecheckExport,
  finishRecheck,
  planPublish,
  prepareVersion,
  readMarker,
  readOpenMarks,
  readRecheck,
  readRecheckExportItems,
  readRecheckRun,
  readVersionConfig,
  startRecheck,
  withdrawVersion,
  writeRecheckItems,
} from '../src/publish-entry.js';
import type { RecheckEntry, RecheckExpectation, Trx } from '../src/publish-entry.js';
import type { CentralTables } from '../src/tables.js';
import {
  CODE,
  corrigendum,
  fakeApplicationSource,
  publishForTest,
  recheckTestApplications,
  runRecheck,
  seedPublishStaff,
} from '../src/test-support/index.js';
import type { FakeApplication, PublishStaff } from '../src/test-support/index.js';
import { record, removeTrees, tree } from './support/record.js';
import { startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

const NOW = new Date('2026-12-10T10:00:00.000Z');
const DEAD_MS = 60_000;
const CORRIGENDUM: RecheckExpectation = { kind: 'corrigendum' };
const KEY = { driveCode: CODE, version: 2 };

let world: ConfigWorld;
let app: Kysely<CentralTables>;
let plain: Kysely<unknown>;
let staff: PublishStaff;
let fake: ReturnType<typeof fakeApplicationSource>;

class Refused extends Error {
  constructor(readonly outcome: unknown) {
    super('refused');
  }
}

async function step<T extends { ok: boolean }>(fn: (trx: Trx) => Promise<T>): Promise<T> {
  try {
    return await withAudit(
      app,
      { actorId: null, actorRole: 'system', action: 'test.recheck_step', ip: null },
      async (trx) => {
        const result = await fn(trx);
        if (!result.ok) throw new Refused(result);
        return result;
      },
      { isolationLevel: 'read committed' },
    );
  } catch (error) {
    if (error instanceof Refused) return error.outcome as T;
    throw error;
  }
}

/** A step that gives true or false. */
async function write(fn: (trx: Trx) => Promise<boolean>): Promise<boolean> {
  return (await step(async (trx) => ({ ok: await fn(trx) }))).ok;
}

function superuser<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withClient(world.admin('prb_central'), fn);
}

/** A change of rows as the superuser, with no trigger. */
function direct(change: (client: pg.Client) => Promise<unknown>): Promise<void> {
  return superuser(async (client) => {
    await client.query('set session_replication_role = replica');
    await change(client);
  });
}

function clearRechecks(): Promise<void> {
  return direct(async (client) => {
    await client.query('delete from drive_config_recheck_mark');
    await client.query('delete from drive_config_recheck_item');
    await client.query('delete from drive_config_recheck');
  });
}

async function approved(): Promise<void> {
  expect(
    await step((trx) => prepareVersion(trx, { ...KEY, actorId: staff.preparer, now: NOW })),
  ).toMatchObject({ ok: true });
  const found = await readVersionConfig(app, CODE, 2);
  if (!found.ok) throw new Error('no version 2');
  const { contentHash } = found;
  expect(
    await step((trx) =>
      approveVersion(trx, { ...KEY, actorId: staff.approver, contentHash, now: NOW }),
    ),
  ).toMatchObject({ ok: true });
}

async function start(expect: RecheckExpectation = CORRIGENDUM) {
  const marker = await readMarker(fake, CODE, 2);
  return step((trx) => startRecheck(trx, { ...KEY, expect, marker, now: NOW, deadMs: DEAD_MS }));
}

async function started(expect?: RecheckExpectation): Promise<string> {
  const result = await start(expect);
  if (!result.ok) throw new Error(result.code);
  return result.runId;
}

async function configs() {
  const plan = await planPublish(app, KEY);
  if (!plan.ok || plan.kind === 'first') throw new Error('no corrigendum');
  const { oldConfig, newConfig } = plan;
  return { driveCode: CODE, oldConfig, newConfig, configOf: () => Promise.resolve(null) };
}

/** Reads the source and ends the run. */
async function finish(runId: string, expect: RecheckExpectation = CORRIGENDUM) {
  const run = await collectRecheck(fake, {
    ...(await configs()),
    emit: async (entries) => {
      await write((trx) => writeRecheckItems(trx, runId, entries));
    },
  });
  return step((trx) =>
    finishRecheck(trx, { ...KEY, runId, actorId: staff.preparer, now: NOW, expect, run }),
  );
}

const publish = () => runRecheck(app, step, fake, { ...KEY, actorId: staff.preparer, now: NOW });

const DECISION = { ...KEY, reason: null, now: NOW };

async function approveStrict() {
  const marker = await readMarker(fake, CODE, 2);
  return step((trx) => approveRecheck(trx, { ...DECISION, actorId: staff.prbAdmin, marker }));
}

/** The late check, then a function that approves with it. */
async function lateApproval() {
  const open = await readOpenMarks(app, CODE, 2);
  if (open === null) throw new Error('no marks');
  const run = await collectLate(fake, {
    ...(await configs()),
    stored: open.marks,
    limit: 20_000,
    until: Date.now() + 5_000,
  });
  if (run === 'too_many') throw new Error('too many');
  return () =>
    step((trx) =>
      approveRecheck(trx, { ...DECISION, actorId: staff.prbAdmin, late: { open, run } }),
    );
}

async function states(): Promise<[string, string | null][]> {
  return superuser(async (client) => {
    const result = await client.query<{ state: string; failure: string | null }>(
      'select state, failure from drive_config_recheck order by id',
    );
    return result.rows.map((row) => [row.state, row.failure]);
  });
}

async function versionState(version = 2): Promise<string | undefined> {
  return superuser(async (client) => {
    const result = await client.query<{ state: string }>(
      'select state from drive_config_publish where drive_code = $1 and version = $2',
      [CODE, version],
    );
    return result.rows[0]?.state;
  });
}

/** The list without its ID, its time and its late count. */
async function view() {
  const result = await readRecheck(app, CODE, 2, 1000);
  if (!result.ok) return result;
  const { late, state } = result;
  const list = { ...result, id: null, madeAt: null, late: null, state: null };
  return { late, state, list };
}

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  const root = await tree([{}, corrigendum()]);
  for (const version of [1, 2]) {
    expect((await record(world.migratorUrl, root, CODE, version)).code).toBe(0);
  }
  app = openDatabase<CentralTables>(parseConnectionUrl(world.adminGroupUrl), 6);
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
  await clearRechecks();
  await direct((client) => client.query('delete from drive_config_publish'));
  await publishForTest(plain, { driveCode: CODE, version: 1, now: NOW });
  await approved();
});

describe('a run', () => {
  it('TC-R1-92-30 start, groups of entries, heartbeat and finish', async () => {
    const runId = await started();
    expect(await states()).toStrictEqual([['running', null]]);
    expect(await versionState()).toBe('approved');
    expect(await readRecheckRun(app, CODE, 2, DEAD_MS)).toStrictEqual({
      state: 'running',
      checked: 0,
      total: 6,
      startedAt: NOW,
      failure: null,
    });
    const entry = (applicationId: string): RecheckEntry => ({
      kind: 'not_eligible',
      applicationId,
      status: 'submitted',
      ageResult: 'over_age',
      failedRules: [],
    });
    for (const group of [['X-1', 'X-2'], ['X-3'], ['X-4']]) {
      expect(await write((trx) => writeRecheckItems(trx, runId, group.map(entry)))).toBe(true);
    }
    expect(await write((trx) => beatRecheck(trx, runId, 4))).toBe(true);
    expect(await readRecheckRun(app, CODE, 2, DEAD_MS)).toMatchObject({ checked: 4, total: 6 });
    // No list exists before the finish.
    expect(await readRecheck(app, CODE, 2, 10)).toStrictEqual({
      ok: false,
      code: 'recheck_not_found',
    });
    expect(await finish(runId)).toStrictEqual({
      ok: true,
      state: 'awaiting_recheck',
      recheck: { checked: 6, notEligible: 4, feeChanged: 4 },
    });
    expect(await states()).toStrictEqual([['awaiting_approval', null]]);
    expect(await versionState()).toBe('awaiting_recheck');
    expect(await readRecheckRun(app, CODE, 2, DEAD_MS)).toBeNull();
    expect(await view()).toMatchObject({
      state: 'awaiting_approval',
      late: 0,
      list: {
        total: 6,
        checked: 6,
        cancelled: 0,
        undecided: 1,
        otherVersionCount: 0,
        marker: { count: 6, sum: 6 },
      },
    });
    // A run that ended writes nothing.
    expect(await write((trx) => writeRecheckItems(trx, runId, [entry('X-5')]))).toBe(false);
    expect(await write((trx) => beatRecheck(trx, runId, 9))).toBe(false);
    expect(
      await write((trx) => failRecheck(trx, { runId, driveCode: CODE, failure: 'internal' })),
    ).toBe(false);
  });

  it('TC-R1-92-31 1 run of a drive at a time, and a dead run is replaced', async () => {
    const old = await started();
    expect(await start()).toStrictEqual({ ok: false, code: 'recheck_running' });
    await direct((client) =>
      client.query("update drive_config_recheck set heartbeat_at = now() - interval '61 seconds'"),
    );
    expect(await readRecheckRun(app, CODE, 2, DEAD_MS)).toMatchObject({
      state: 'failed',
      failure: 'interrupted',
    });
    const next = await started();
    expect(await states()).toStrictEqual([
      ['failed', 'interrupted'],
      ['running', null],
    ]);
    expect(await write((trx) => beatRecheck(trx, old, 1))).toBe(false);
    expect(await write((trx) => writeRecheckItems(trx, old, []))).toBe(false);
    expect(await finish(old)).toStrictEqual({
      ok: false,
      code: 'invalid_state',
      state: 'approved',
    });
    expect(await finish(next)).toMatchObject({ ok: true });
    // 2 starts at the same time: 1 run.
    await direct((client) =>
      client.query("update drive_config_publish set state = 'approved' where version = 2"),
    );
    await direct((client) =>
      client.query("update drive_config_recheck set state = 'stale' where state <> 'failed'"),
    );
    const both = await Promise.all([start(), start()]);
    expect(both.filter((result) => result.ok)).toHaveLength(1);
    expect(both.find((result) => !result.ok)).toStrictEqual({
      ok: false,
      code: 'recheck_running',
    });
  });

  it('TC-R1-92-32 the version changes during the run', async () => {
    const runId = await started();
    const run = await collectRecheck(fake, {
      ...(await configs()),
      emit: () => Promise.resolve(),
    });
    expect(
      await step((trx) =>
        withdrawVersion(trx, { ...KEY, actorId: staff.preparer, reason: 'A mistake', now: NOW }),
      ),
    ).toMatchObject({ ok: true });
    // The withdraw ended the run: it can write nothing more, and another run can start.
    expect(await states()).toStrictEqual([['failed', 'version_changed']]);
    expect(await write((trx) => beatRecheck(trx, runId, 1))).toBe(false);
    expect(await readRecheckRun(app, CODE, 2, DEAD_MS)).toBeNull();
    expect(
      await step((trx) =>
        finishRecheck(trx, {
          ...KEY,
          runId,
          actorId: staff.preparer,
          now: NOW,
          expect: CORRIGENDUM,
          run,
        }),
      ),
    ).toStrictEqual({ ok: false, code: 'invalid_state', state: 'withdrawn' });
    expect(
      await write((trx) =>
        failRecheck(trx, { runId, driveCode: CODE, failure: 'version_changed' }),
      ),
    ).toBe(false);
    expect(await states()).toStrictEqual([['failed', 'version_changed']]);
    expect(await versionState()).toBe('withdrawn');
  });

  it('TC-R1-92-33 a new run that fails keeps the open list', async () => {
    expect(await publish()).toMatchObject({ ok: true });
    const before = await view();
    const plan = await planPublish(app, KEY);
    if (!plan.ok || plan.kind !== 'renew') throw new Error('no open list');
    const expectation: RecheckExpectation = { kind: 'renew', stored: plan.stored };
    // Nothing changed: no run.
    expect(await start(expectation)).toStrictEqual({
      ok: false,
      code: 'invalid_state',
      state: 'awaiting_recheck',
    });
    const apps = recheckTestApplications();
    fake.set(
      CODE,
      apps.map((entry) => ({ ...entry, mark: 2 })),
    );
    const runId = await started(expectation);
    await write((trx) =>
      failRecheck(trx, { runId, driveCode: CODE, failure: 'source_unavailable' }),
    );
    expect(await states()).toStrictEqual([
      ['awaiting_approval', null],
      ['failed', 'source_unavailable'],
    ]);
    expect(await readRecheckRun(app, CODE, 2, DEAD_MS)).toMatchObject({
      state: 'failed',
      failure: 'source_unavailable',
    });
    // TC-R1-92-37: the readers take the newest complete list.
    expect(await view()).toStrictEqual(before);
    fake.set(CODE, apps);
    expect(await approveStrict()).toMatchObject({ ok: true, state: 'published' });
  });

  it('TC-R1-92-37 a failed run is no list, also for the export', async () => {
    const runId = await started();
    await write((trx) => failRecheck(trx, { runId, driveCode: CODE, failure: 'internal' }));
    expect(await readRecheck(app, CODE, 2, 10)).toStrictEqual({
      ok: false,
      code: 'recheck_not_found',
    });
    expect(await findRecheckExport(app, CODE, 2, 'fee_changes')).toStrictEqual({
      ok: false,
      code: 'recheck_not_found',
    });
    expect(await readOpenMarks(app, CODE, 2)).toBeNull();
    expect(await readRecheckRun(app, CODE, 1, DEAD_MS)).toBeNull();
    expect(await readRecheckRun(app, 'no/drive', 1, DEAD_MS)).toBeNull();
  });
});

describe('the approval with the late applications', () => {
  it('TC-R1-92-34 the list is the list of a new complete run', async () => {
    const [a1, a2, a3, a4, a5, a6] = recheckTestApplications();
    if (!a1 || !a2 || !a3 || !a4 || !a5 || !a6) throw new Error('no application');
    fake.set(CODE, [a1, a2, a3, a4, a5, a6]);
    expect(await publish()).toMatchObject({ recheck: { feeChanged: 4, notEligible: 0 } });
    const late: FakeApplication[] = [
      // The edit removes the entry: with category C there is no fee difference.
      { ...a1, values: a2.values, mark: 2 },
      // The edit makes an entry.
      { ...a2, values: a1.values, mark: 2 },
      // The edit changes the entry: the fee of the other channel.
      { ...a3, channel: 'esahaj', mark: 2 },
      // PRB cancelled it: no entry.
      { ...a4, cancelled: true, mark: 2 },
      a5,
      a6,
      // New, with no fee result and no decision of the new version.
      { ...a6, applicationId: 'A-0009' },
      // New, and too old for the new version.
      {
        ...a1,
        applicationId: 'A-0010',
        newValues: { ...a1.values, birth_date: '1950-01-01' },
      },
    ];
    fake.set(CODE, late);
    expect(await approveStrict()).toStrictEqual({ ok: false, code: 'recheck_stale' });
    expect(await (await lateApproval())()).toStrictEqual({
      ok: true,
      state: 'published',
      fromVersion: 1,
    });
    const withLate = await view();
    if (!('list' in withLate)) throw new Error('no list');
    expect(withLate).toMatchObject({ state: 'approved', late: 6 });
    expect(withLate.list).toMatchObject({ total: 8, cancelled: 1, checked: 7, undecided: 2 });
    expect(withLate.list.notEligible.map((entry) => entry.applicationId)).toStrictEqual(['A-0010']);
    const found = await findRecheckExport(app, CODE, 2, 'fee_changes');
    if (!found.ok) throw new Error('no export');
    const exported = await readRecheckExportItems(app, {
      recheckId: found.recheckId,
      list: 'fee_changes',
      afterId: null,
      limit: 1000,
    });
    expect(exported.map((entry) => entry.applicationId)).toStrictEqual(
      withLate.list.feeChanges.map((entry) => entry.applicationId),
    );
    expect(found.rows).toBe(exported.length);
    expect(exported.map((entry) => entry.applicationId)).not.toContain('A-0001');
    // The dropped entries are still in the table.
    const dropped = await superuser(async (client) => {
      const rows = await client.query<{ id: string }>(
        'select application_id as id from drive_config_recheck_item where dropped order by 1',
      );
      return rows.rows.map((row) => row.id);
    });
    expect(dropped).toStrictEqual(['A-0001', 'A-0004']);

    // The same applications with a new complete run.
    await clearRechecks();
    await direct((client) =>
      client.query("update drive_config_publish set state = 'approved' where version = 2"),
    );
    await direct((client) =>
      client.query("update drive_config_publish set state = 'published' where version = 1"),
    );
    expect(await publish()).toMatchObject({ ok: true });
    const complete = await view();
    expect('list' in complete && complete.list).toStrictEqual(withLate.list);
  });

  it('TC-R1-92-35 2 approvals at the same time, and a list that changed', async () => {
    const [a1] = recheckTestApplications();
    if (a1 === undefined) throw new Error('no application');
    expect(await publish()).toMatchObject({ ok: true });
    fake.set(CODE, [...recheckTestApplications(), { ...a1, applicationId: 'A-0011' }]);
    // The person saw another list than the open one.
    expect(
      await step(async (trx) =>
        approveRecheck(trx, {
          ...DECISION,
          actorId: staff.prbAdmin,
          marker: await readMarker(fake, CODE, 2),
          seen: '999999',
        }),
      ),
    ).toStrictEqual({ ok: false, code: 'recheck_stale' });
    const both = [await lateApproval(), await lateApproval()];
    const old = await lateApproval();
    const results = await Promise.all(both.map((approve) => approve()));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toStrictEqual({
      ok: false,
      code: 'invalid_state',
      state: 'published',
    });
    // Another open list than the list of the late check.
    await direct((client) =>
      client.query("update drive_config_publish set state = 'superseded' where version = 2"),
    );
    await direct((client) =>
      client.query("update drive_config_publish set state = 'published' where version = 1"),
    );
    await direct((client) =>
      client.query("update drive_config_publish set state = 'approved' where version = 2"),
    );
    expect(await publish()).toMatchObject({ ok: true });
    expect(await old()).toStrictEqual({
      ok: false,
      code: 'invalid_state',
      state: 'awaiting_recheck',
    });
  });

  it('TC-R1-92-36 a list from before R1-92 with 0 applications', async () => {
    await direct((client) =>
      client.query(
        "insert into drive_config_recheck (drive_code, from_version, to_version, state, made_at, checked, not_eligible, fee_changed, other_version, marker_count) values ($1, 1, 2, 'awaiting_approval', now(), 0, 0, 0, 0, 0)",
        [CODE],
      ),
    );
    await direct((client) =>
      client.query("update drive_config_publish set state = 'awaiting_recheck' where version = 2"),
    );
    expect(await view()).toMatchObject({ list: { total: null, checked: 0 } });
    // No marks: the caller can only use the strict check, and the drive has applications.
    expect(await readOpenMarks(app, CODE, 2)).toBeNull();
    expect(await approveStrict()).toStrictEqual({ ok: false, code: 'recheck_stale' });
    expect(await versionState()).toBe('awaiting_recheck');
    fake.set(CODE, []);
    expect(await approveStrict()).toMatchObject({ ok: true, state: 'published' });
  });
});
