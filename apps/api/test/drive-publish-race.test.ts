// 2 requests at the same time and repeated requests on the routes of the configuration publish
// (R1-29, lead decisions "2 approvals … give exactly 1 success", "repeated requests are safe"). Each
// test of 2 requests at the same time runs ROUNDS times, each time after reset() and the given
// state; both requests start before the first answer comes. The store takes the lock of the drive
// in each state change, so exactly 1 request wins; the other gets 409 with the state of the winner.
import { CODE } from '@prb/drive-config/test-support';
import { listReadyDrives } from '@prb/drive-config/read';
import type pg from 'pg';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  usePublishWorld,
  versionOf,
  versionsOf,
  type PublishName,
  type PublishWorld,
} from './publish-world.js';
import { eventsOf, type Row } from './staff-world.js';

const world = usePublishWorld();

const ROUNDS = 20;
// The first key of the advisory lock of the publish store (packages/drive-config/src/publish). It
// is not 7267: the unlink of R1-50 holds (7267, 1).
const LOCK_KEY = 7268;
const APPROVE_REASON = 'Checked with the corrigendum order';
const REFUSE_REASON = 'The fee row does not match the order';

type Act = 'prepare' | 'approve' | 'refuse' | 'publish' | 'recheck/approve' | 'recheck/refuse';

const actOf = (code: string, version: number, act: Act): string =>
  `${versionOf(code, version)}/${act}`;

// A write route with the session of the account.
function post(
  w: PublishWorld,
  name: PublishName,
  code: string,
  version: number,
  act: Act,
  body: unknown = {},
): Promise<request.Response> {
  return w.send(name, 'post', actOf(code, version, act), { body });
}

// 2 requests at the same time: both start before the first answer comes.
function both(
  a: () => Promise<request.Response>,
  b: () => Promise<request.Response>,
): Promise<[request.Response, request.Response]> {
  return Promise.all([a(), b()]);
}

// An error answer with exactly the code, the detail key and the request ID.
function expectCoded(
  res: request.Response,
  status: number,
  error: string,
  detail: { state?: string; version?: number },
  label = '',
): void {
  expect(res.status, `${label} ${res.text}`).toBe(status);
  expect(res.body, label).toStrictEqual({
    error,
    ...detail,
    requestId: res.headers['x-request-id'],
  });
}

// No answer was 500: the store refused the loser (no database error such as 23505).
function expectNoFailure(w: PublishWorld): void {
  expect(eventsOf(w.M, 'config_publish_failed')).toStrictEqual([]);
}

// The winner and the loser of 2 answers: exactly 1 answer is 200.
function split(
  answers: [request.Response, request.Response],
  label: string,
): { winner: 0 | 1; won: request.Response; lost: request.Response } {
  const [a, b] = answers;
  const statuses = [a.status, b.status];
  expect(
    statuses.filter((status) => status === 200),
    `${label} ${a.text} ${b.text}`,
  ).toHaveLength(1);
  return a.status === 200 ? { winner: 0, won: a, lost: b } : { winner: 1, won: b, lost: a };
}

// The publish row of a version (undefined: no row).
async function rowOf(w: PublishWorld, code: string, version: number): Promise<Row | undefined> {
  return (await w.publishRows()).find((row) => row.drive_code === code && row.version === version);
}

// The number of audit events of the actions for the version.
async function countOf(
  w: PublishWorld,
  actions: readonly string[],
  code: string,
  version: number,
): Promise<number> {
  let count = 0;
  for (const action of actions) {
    count += (await w.auditEvents(action)).filter(
      (event) => event.object_id === `${code}/${String(version)}`,
    ).length;
  }
  return count;
}

// The number of re-check rows and item rows.
function recheckCounts(w: PublishWorld): Promise<{ lists: number; items: number }> {
  return w.central(async (c) => {
    const result = await c.query<{ lists: number; items: number }>(
      'select (select count(*)::int from public.drive_config_recheck) as lists, (select count(*)::int from public.drive_config_recheck_item) as items',
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no counts');
    return row;
  });
}

// The version of the drive that listReadyDrives gives (undefined: not in the list).
async function readyVersion(w: PublishWorld, code: string): Promise<number | undefined> {
  const drives = await listReadyDrives(w.appDb());
  return drives.find((drive) => drive.driveCode === code)?.version;
}

// Runs the request while a superuser transaction holds the lock of the drive. When the request
// waits for the lock (after its reads before the transaction), change() runs in the transaction
// of the superuser (no trigger), and the commit gives the lock to the request.
async function whileLocked(
  w: PublishWorld,
  code: string,
  send: () => Promise<request.Response>,
  change: (client: pg.Client) => Promise<void>,
): Promise<request.Response> {
  return w.central(async (c) => {
    await c.query('begin');
    let pending: Promise<request.Response> | undefined;
    try {
      await c.query("set local session_replication_role = 'replica'");
      await c.query('select pg_advisory_xact_lock($1::int, hashtext($2))', [LOCK_KEY, code]);
      pending = send();
      // The answer comes after the commit; a failure before it is not an unhandled rejection.
      pending.catch(() => undefined);
      const deadline = Date.now() + 10_000;
      for (;;) {
        const waiting = await w.central(
          async (other) =>
            (
              await other.query<{ count: number }>(
                "select count(*)::int as count from pg_catalog.pg_locks where locktype = 'advisory' and classid = $1::int::oid and objid::int = hashtext($2) and objsubid = 2 and not granted",
                [LOCK_KEY, code],
              )
            ).rows[0]?.count ?? 0,
        );
        if (waiting > 0) break;
        if (Date.now() > deadline) throw new Error('the request did not wait for the lock');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await change(c);
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      await pending?.catch(() => undefined);
      throw error;
    }
    return pending;
  });
}

describe('2 requests at the same time', () => {
  it('TC-R1-29-63 2 approvals give 1 success', async () => {
    const w = world();
    const accounts: PublishName[] = ['SA1', 'SA2', 'SA3'];
    for (const name of accounts) await w.cookie(name);
    for (let round = 0; round < ROUNDS; round += 1) {
      const label = `round ${String(round)}`;
      await w.reset();
      await w.g1();
      await w.prepareAs('SA1', CODE, 2);
      const contentHash = await w.hashOf(CODE, 2);
      const before = await countOf(w, ['drive_config.approved'], CODE, 2);
      const answers = await both(
        () => post(w, 'SA2', CODE, 2, 'approve', { contentHash }),
        () => post(w, 'SA3', CODE, 2, 'approve', { contentHash }),
      );
      const { winner, lost } = split(answers, label);
      expectCoded(lost, 409, 'invalid_state', { state: 'approved' }, label);
      const account = w.account(winner === 0 ? 'SA2' : 'SA3').account;
      expect(await rowOf(w, CODE, 2), label).toMatchObject({
        state: 'approved',
        decided_by: account.id,
      });
      expect((await countOf(w, ['drive_config.approved'], CODE, 2)) - before, label).toBe(1);
    }
    expectNoFailure(w);
  });

  it('TC-R1-29-64 approve and refuse give 1 success', async () => {
    const w = world();
    const accounts: PublishName[] = ['SA1', 'SA2', 'SA3'];
    for (const name of accounts) await w.cookie(name);
    const actions = ['drive_config.approved', 'drive_config.refused'];
    for (let round = 0; round < ROUNDS; round += 1) {
      const label = `round ${String(round)}`;
      await w.reset();
      await w.g1();
      await w.prepareAs('SA1', CODE, 2);
      const contentHash = await w.hashOf(CODE, 2);
      const before = await countOf(w, actions, CODE, 2);
      const answers = await both(
        () => post(w, 'SA2', CODE, 2, 'approve', { contentHash }),
        () => post(w, 'SA3', CODE, 2, 'refuse', { reason: REFUSE_REASON }),
      );
      const { won, lost } = split(answers, label);
      const state = (won.body as { state: string }).state;
      expect(['approved', 'refused'], label).toContain(state);
      expectCoded(lost, 409, 'invalid_state', { state }, label);
      expect(await rowOf(w, CODE, 2), label).toMatchObject({ state });
      expect((await countOf(w, actions, CODE, 2)) - before, label).toBe(1);
    }
    expectNoFailure(w);
  });

  it('TC-R1-29-65 2 publishes give 1 success', async () => {
    const w = world();
    const accounts: PublishName[] = ['SA1', 'SA2', 'SA3'];
    for (const name of accounts) await w.cookie(name);
    for (let round = 0; round < ROUNDS; round += 1) {
      const label = `round ${String(round)}`;
      await w.reset();
      await w.g2();
      const before = await countOf(w, ['drive_config.published'], CODE, 2);
      const answers = await both(
        () => post(w, 'SA1', CODE, 2, 'publish'),
        () => post(w, 'SA3', CODE, 2, 'publish'),
      );
      const { won, lost } = split(answers, label);
      expect((won.body as { state: string }).state, label).toBe('awaiting_recheck');
      expectCoded(lost, 409, 'invalid_state', { state: 'awaiting_recheck' }, label);
      expect(await recheckCounts(w), label).toStrictEqual({ lists: 1, items: 4 });
      expect((await countOf(w, ['drive_config.published'], CODE, 2)) - before, label).toBe(1);
    }
    expectNoFailure(w);
  });

  it('TC-R1-29-66 2 prepares of 2 versions give 1 success', async () => {
    const w = world();
    const accounts: PublishName[] = ['SA1', 'SA2'];
    for (const name of accounts) await w.cookie(name);
    for (let round = 0; round < ROUNDS; round += 1) {
      const label = `round ${String(round)}`;
      await w.reset();
      await w.g1();
      const before =
        (await countOf(w, ['drive_config.prepared'], CODE, 2)) +
        (await countOf(w, ['drive_config.prepared'], CODE, 3));
      const answers = await both(
        () => post(w, 'SA1', CODE, 2, 'prepare'),
        () => post(w, 'SA2', CODE, 3, 'prepare'),
      );
      const { winner, lost } = split(answers, label);
      const version = winner === 0 ? 2 : 3;
      expectCoded(lost, 409, 'version_in_progress', { version }, label);
      const prepared = (await w.publishRows()).filter(
        (row) => row.drive_code === CODE && row.state === 'prepared',
      );
      expect(
        prepared.map((row) => row.version),
        label,
      ).toStrictEqual([version]);
      const after =
        (await countOf(w, ['drive_config.prepared'], CODE, 2)) +
        (await countOf(w, ['drive_config.prepared'], CODE, 3));
      expect(after - before, label).toBe(1);
    }
    expectNoFailure(w);
  });

  it('TC-R1-29-66 (same version) 2 prepares of 1 version give 1 success', async () => {
    const w = world();
    const accounts: PublishName[] = ['SA1', 'SA2'];
    for (const name of accounts) await w.cookie(name);
    for (let round = 0; round < ROUNDS; round += 1) {
      const label = `round ${String(round)}`;
      await w.reset();
      await w.g1();
      const before = await countOf(w, ['drive_config.prepared'], CODE, 2);
      const answers = await both(
        () => post(w, 'SA1', CODE, 2, 'prepare'),
        () => post(w, 'SA2', CODE, 2, 'prepare'),
      );
      const { lost } = split(answers, label);
      expectCoded(lost, 409, 'invalid_state', { state: 'prepared' }, label);
      expect(await rowOf(w, CODE, 2), label).toMatchObject({ state: 'prepared' });
      expect((await countOf(w, ['drive_config.prepared'], CODE, 2)) - before, label).toBe(1);
    }
    expectNoFailure(w);
  });

  it('TC-R1-29-66 (lock) a state change between the read and the lock gives invalid_state', async () => {
    const w = world();
    await w.g1();
    await w.cookie('SA1');
    const hash = await w.hashOf(CODE, 2);
    const sa2 = w.account('SA2').account;
    const sa3 = w.account('SA3').account;
    // The service reads the state `recorded` (no row) before the transaction; under the lock, the
    // version is `refused`.
    const res = await whileLocked(
      w,
      CODE,
      () => post(w, 'SA1', CODE, 2, 'prepare'),
      async (c) => {
        await c.query(
          "insert into public.drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at, refusal_reason) values ($1, 2, 'refused', $2, $3, now(), $4, now(), 'test')",
          [CODE, hash, sa2.id, sa3.id],
        );
      },
    );
    expectCoded(res, 409, 'invalid_state', { state: 'refused' });
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'refused', prepared_by: sa2.id });
    expect(await countOf(w, ['drive_config.prepared'], CODE, 2)).toBe(0);
  });

  it('TC-R1-29-67 approve and refuse of the re-check give 1 success', async () => {
    const w = world();
    const accounts: PublishName[] = ['SA1', 'SA2', 'PA1', 'PA3'];
    for (const name of accounts) await w.cookie(name);
    const actions = ['drive_config.recheck_approved', 'drive_config.recheck_refused'];
    for (let round = 0; round < ROUNDS; round += 1) {
      const label = `round ${String(round)}`;
      await w.reset();
      await w.g3();
      const before = await countOf(w, actions, CODE, 2);
      const answers = await both(
        () => post(w, 'PA1', CODE, 2, 'recheck/approve', { reason: APPROVE_REASON }),
        () => post(w, 'PA3', CODE, 2, 'recheck/refuse', { reason: REFUSE_REASON }),
      );
      const { winner, lost } = split(answers, label);
      const approved = winner === 0;
      const state = approved ? 'published' : 'recheck_refused';
      expectCoded(lost, 409, 'invalid_state', { state }, label);
      expect(await rowOf(w, CODE, 2), label).toMatchObject({ state });
      expect(await rowOf(w, CODE, 1), label).toMatchObject({
        state: approved ? 'superseded' : 'published',
      });
      const list = await w.send('PA1', 'get', versionsOf(CODE));
      expect(list.status, label).toBe(200);
      expect((list.body as { publishedVersion: number }).publishedVersion, label).toBe(
        approved ? 2 : 1,
      );
      expect(await readyVersion(w, CODE), label).toBe(approved ? 2 : 1);
      expect((await countOf(w, actions, CODE, 2)) - before, label).toBe(1);
    }
    expectNoFailure(w);
  });

  it('TC-R1-29-67 (lock) a changed list between the read and the lock gives invalid_state', async () => {
    const w = world();
    await w.g3();
    await w.cookie('PA1');
    // The service reads the published version 1 before the transaction; under the lock, the open
    // list starts at another version.
    const res = await whileLocked(
      w,
      CODE,
      () => post(w, 'PA1', CODE, 2, 'recheck/approve', { reason: APPROVE_REASON }),
      async (c) => {
        await c.query(
          "update public.drive_config_recheck set from_version = 0 where drive_code = $1 and to_version = 2 and state = 'awaiting_approval'",
          [CODE],
        );
      },
    );
    expectCoded(res, 409, 'invalid_state', { state: 'awaiting_recheck' });
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'awaiting_recheck' });
    expect(await rowOf(w, CODE, 1)).toMatchObject({ state: 'published' });
    expect(await countOf(w, ['drive_config.recheck_approved'], CODE, 2)).toBe(0);
    expect(await readyVersion(w, CODE)).toBe(1);
  });
});

describe('repeated requests', () => {
  it('TC-R1-29-68 a repeated request is safe', async () => {
    const w = world();
    await w.g1();
    const accounts: PublishName[] = ['SA1', 'SA2', 'PA1'];
    for (const name of accounts) await w.cookie(name);
    const contentHash = await w.hashOf(CODE, 2);
    w.fake.calls.length = 0;
    const actions = [
      'drive_config.prepared',
      'drive_config.approved',
      'drive_config.published',
      'drive_config.recheck_approved',
    ];
    const before = await countOf(w, actions, CODE, 2);
    const steps: [PublishName, Act, unknown, string][] = [
      ['SA1', 'prepare', {}, 'prepared'],
      ['SA2', 'approve', { contentHash }, 'approved'],
      ['SA1', 'publish', {}, 'awaiting_recheck'],
      ['PA1', 'recheck/approve', { reason: APPROVE_REASON }, 'published'],
    ];
    for (const [name, act, body, state] of steps) {
      const first = await post(w, name, CODE, 2, act, body);
      expect(first.status, `${act} 1 ${first.text}`).toBe(200);
      expect((first.body as { state: string }).state, act).toBe(state);
      const second = await post(w, name, CODE, 2, act, body);
      expectCoded(second, 409, 'invalid_state', { state }, `${act} 2`);
    }
    expect((await countOf(w, actions, CODE, 2)) - before).toBe(4);
    expect((await recheckCounts(w)).lists).toBe(1);
    // The pages of 1 list (the first publish), then only the marker reads of the second publish and
    // of the approval (C5). The second approval reads nothing.
    const page = (afterId: string | null) => ({ driveCode: CODE, afterId, limit: 1000 });
    expect(w.fake.calls).toStrictEqual([
      page(null),
      page('A-0006'),
      page(null),
      page('A-0006'),
      page(null),
      page('A-0006'),
    ]);
  });
});
