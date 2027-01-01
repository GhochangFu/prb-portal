// The background run of a re-check and the approval with the late applications through the API
// (R1-92, TC-R1-92-50 to TC-R1-92-57 and TC-R1-92-59). The port is the fake port of the publish
// world. The times of the run are short in these tests (RecheckRunner.settings).
import {
  CODE,
  recheckTestApplications,
  type FakeApplication,
} from '@prb/drive-config/test-support';
import type { SourceRow } from '@prb/drive-config/publish';
import type request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RecheckRunner } from '../src/drive-publish/recheck-runner.js';
import {
  usePublishWorld,
  versionOf,
  type PublishName,
  type PublishWorld,
} from './publish-world.js';
import { eventsOf, expectError, type Row } from './staff-world.js';

const world = usePublishWorld();
const V2 = versionOf(CODE, 2);
const RECHECK = `${V2}/recheck`;

beforeEach(() => {
  runnerOf(world()).settings.waitMs = 4000;
});

function runnerOf(w: PublishWorld): RecheckRunner {
  return w.M.app.get(RecheckRunner, { strict: false });
}

function post(w: PublishWorld, name: PublishName, path: string, body: unknown = {}) {
  return w.send(name, 'post', path, { body });
}

const publish = (w: PublishWorld) => post(w, 'SA1', `${V2}/publish`);
const approve = (w: PublishWorld, body: unknown = {}) => post(w, 'PA1', `${RECHECK}/approve`, body);

/** The pages of the port wait for `open()`. */
function closePort(w: PublishWorld): () => void {
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const rows = w.fake;
  w.fake.override(async (code, options): Promise<readonly SourceRow[]> => {
    await gate;
    // The normal page: all rows of the fake port after the cursor.
    const ids = Array.from({ length: 50 }, (_, index) => index + 1);
    const found = await rows.rows(code, ids);
    return found.filter((row) => row.id > options.afterId).slice(0, options.limit);
  });
  return open;
}

interface RunView {
  state: string;
  checked: number;
  total: number;
  startedAt: string;
  failure: string | null;
}

async function runView(w: PublishWorld): Promise<RunView | null> {
  const res = await w.send('PA1', 'get', V2);
  expect(res.status, res.text).toBe(200);
  return (res.body as { recheckRun: RunView | null }).recheckRun;
}

async function until(check: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + 10_000;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('the state did not come');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function stateOf(w: PublishWorld, version = 2): Promise<unknown> {
  return (await w.publishRows()).find((row) => row.drive_code === CODE && row.version === version)
    ?.state;
}

function runs(w: PublishWorld): Promise<Row[]> {
  return w.central(
    async (c) => (await c.query<Row>('select * from drive_config_recheck order by id')).rows,
  );
}

function expectCoded(res: request.Response, status: number, code: string): void {
  expect(res.status, res.text).toBe(status);
  expect((res.body as { error: string }).error).toBe(code);
}

function lateOf(applicationId: string, change: Partial<FakeApplication> = {}): FakeApplication {
  const [a1] = recheckTestApplications();
  if (a1 === undefined) throw new Error('no application');
  return { ...a1, applicationId, ...change };
}

describe('the run', () => {
  it('TC-R1-92-50 a slow run goes on after the answer, and the version page shows it', async () => {
    const w = world();
    await w.g2();
    const runner = runnerOf(w);
    runner.settings.waitMs = 50;
    runner.settings.heartbeatMs = 30;
    const open = closePort(w);
    const first = await publish(w);
    expect(first.status, first.text).toBe(200);
    expect(first.body).toStrictEqual({
      driveCode: CODE,
      version: 2,
      state: 'approved',
      recheckRunning: true,
    });
    expect(await runView(w)).toStrictEqual({
      state: 'running',
      checked: 0,
      total: 6,
      startedAt: w.now().toISOString(),
      failure: null,
    });
    expectCoded(await publish(w), 409, 'recheck_running');
    // No list exists, so no number of a list shows.
    expectCoded(await w.send('PA1', 'get', RECHECK), 404, 'recheck_not_found');
    // The heartbeat is written while the page waits.
    const beat = async () => (await runs(w))[0]?.heartbeat_at as Date;
    const before = await beat();
    await until(async () => (await beat()) > before);
    expect(await stateOf(w)).toBe('approved');

    open();
    await until(async () => (await stateOf(w)) === 'awaiting_recheck');
    expect(await runView(w)).toBeNull();
    const list = await w.send('PA1', 'get', RECHECK);
    expect(list.body).toMatchObject({ total: 6, checked: 6, feeChangedCount: 4 });
  });

  it('TC-R1-92-51 a stop of the API ends the run as interrupted', async () => {
    const w = world();
    await w.g2();
    const runner = runnerOf(w);
    runner.settings.waitMs = 20;
    const open = closePort(w);
    expect((await publish(w)).body).toMatchObject({ recheckRunning: true });
    let closed = false;
    const closing = w.M.app.close().then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(closed).toBe(false);
    open();
    await closing;
    expect(await runs(w)).toMatchObject([{ state: 'failed', failure: 'interrupted' }]);
    expect(await stateOf(w)).toBe('approved');
  });

  it('TC-R1-92-59 an open list with no change gives no run', async () => {
    const w = world();
    await w.g3();
    const before = await w.snapshot();
    const res = await publish(w);
    expectCoded(res, 409, 'invalid_state');
    expect((res.body as { state: string }).state).toBe('awaiting_recheck');
    await w.nothingChanged(before);
  });

  it('TC-R1-92-44 (port) an application that cannot be read stops the publish', async () => {
    const w = world();
    await w.g2();
    w.fake.set(CODE, [...recheckTestApplications(), lateOf('A-0099', { readable: false })]);
    const res = await publish(w);
    expectError(res, 503, 'recheck_unavailable');
    expect(await runView(w)).toMatchObject({
      state: 'failed',
      failure: 'application_unreadable',
      total: 7,
    });
    expect(await stateOf(w)).toBe('approved');
    expectCoded(await w.send('PA1', 'get', RECHECK), 404, 'recheck_not_found');
    const lines = eventsOf(w.M, 'recheck_unavailable');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ failure: 'application_unreadable', rowCount: 1 });
    expect((lines[0] as unknown as { rowIds: number[] }).rowIds).toHaveLength(1);
    expect(w.M.logs.lines.join('\n')).not.toContain('A-0099');
  });

  it('TC-R1-92-48 applications of 2 older versions, and a version that cannot be loaded', async () => {
    const w = world();
    await w.g3();
    expect((await approve(w)).status).toBe(200);
    // Version 1 is not the published version now.
    await w.prepareAs('SA1', CODE, 3);
    await w.approveAs('SA2', CODE, 3);
    w.fake.set(CODE, [lateOf('A-0001'), lateOf('A-0002', { configVersion: 2 })]);
    const v3 = versionOf(CODE, 3);
    expect((await post(w, 'SA1', `${v3}/publish`)).status).toBe(200);
    const list = await w.send('PA1', 'get', `${v3}/recheck`);
    // Version 3 has the fee of version 2, so only the application of version 1 has a difference.
    expect(list.body).toMatchObject({
      total: 2,
      checked: 2,
      feeChangedCount: 1,
      feeChanges: [{ applicationId: 'A-0001' }],
    });

    await w.changeContent(CODE, 1);
    w.fake.set(CODE, [lateOf('A-0001'), lateOf('A-0002'), lateOf('A-0003')]);
    expectError(await post(w, 'SA1', `${v3}/publish`), 503, 'recheck_unavailable');
    expect((await runs(w)).at(-1)).toMatchObject({
      state: 'failed',
      failure: 'version_unreadable',
    });
  });

  it('TC-R1-92-57 the audit log has 1 event for each step, with no value', async () => {
    const w = world();
    await w.g2();
    const before = (await w.auditEvents()).length;
    // The marker is read, then the page fails.
    w.fake.override(() => Promise.reject(new Error('secret of the port')));
    expectError(await publish(w), 503, 'recheck_unavailable');
    w.fake.override(null);
    expect((await publish(w)).status).toBe(200);
    w.fake.set(CODE, [...recheckTestApplications(), lateOf('A-0010')]);
    expect((await approve(w, { includeLate: true })).status).toBe(200);
    const events = (await w.auditEvents())
      .slice(before)
      .filter((event) => event.object_id === `${CODE}/2`);
    expect(events.map((event) => [event.action, event.new_value])).toStrictEqual([
      ['drive_config.recheck_started', { total: 6 }],
      ['drive_config.recheck_failed', { failure: 'source_unavailable' }],
      ['drive_config.recheck_started', { total: 6 }],
      [
        'drive_config.published',
        { state: 'awaiting_recheck', recheck: { checked: 6, notEligible: 0, feeChanged: 4 } },
      ],
      [
        'drive_config.recheck_approved',
        {
          state: 'published',
          publishedVersion: 2,
          late: { applications: 1, notEligible: 0, feeChanged: 1, undecided: 0, cancelled: 0 },
        },
      ],
    ]);
    const all = JSON.stringify(events) + w.M.logs.lines.join('\n');
    for (const text of ['secret of the port', 'Sk. Rahaman', '1999-06-15', 'A-0010']) {
      expect(all).not.toContain(text);
    }
  });
});

describe('the approval', () => {
  it('TC-R1-92-52 a late application needs the tick, then it is in the list', async () => {
    const w = world();
    await w.g3();
    w.fake.set(CODE, [...recheckTestApplications(), lateOf('A-0010')]);
    await w.cookie('PA1');
    const before = await w.snapshot();
    // Another list than the open one, also with the tick.
    expectError(await approve(w, { includeLate: true, recheckId: '999999' }), 409, 'recheck_stale');
    expectError(await approve(w), 409, 'recheck_stale');
    expectError(await approve(w, { includeLate: false }), 409, 'recheck_stale');
    await w.nothingChanged(before);
    const seen = await w.send('PA1', 'get', RECHECK);
    const { recheckId } = seen.body as { recheckId: string };
    const res = await approve(w, { includeLate: true, recheckId });
    expect(res.status, res.text).toBe(200);
    expect(await stateOf(w)).toBe('published');
    const list = await w.send('PA1', 'get', RECHECK);
    expect(list.body).toMatchObject({
      state: 'approved',
      total: 7,
      checked: 7,
      late: 1,
      changedSince: 0,
      feeChangedCount: 5,
    });
    expect(list.text).toContain('A-0010');
  });

  it('TC-R1-92-53 too many late applications, or too much time, change nothing', async () => {
    const w = world();
    await w.g3();
    const runner = runnerOf(w);
    w.fake.set(CODE, [...recheckTestApplications(), lateOf('A-0010'), lateOf('A-0011')]);
    await w.cookie('PA1');
    const before = await w.snapshot();
    runner.settings.lateLimit = 1;
    expectError(await approve(w, { includeLate: true }), 409, 'recheck_too_many_late');
    runner.settings.lateLimit = 20_000;
    runner.settings.lateMs = -1;
    expectError(await approve(w, { includeLate: true }), 409, 'recheck_too_many_late');
    await w.nothingChanged(before);
  });

  it('TC-R1-92-54 includeLate is true, false or absent', async () => {
    const w = world();
    await w.g3();
    await w.cookie('PA1');
    const before = await w.snapshot();
    for (const includeLate of ['true', 1, null, []]) {
      expect((await approve(w, { includeLate })).status, String(includeLate)).toBe(400);
    }
    // The other routes do not know the key.
    expect((await post(w, 'PA1', `${RECHECK}/refuse`, { includeLate: true })).status).toBe(400);
    await w.nothingChanged(before);
  });

  it('TC-R1-92-55 a person who worked on the version is refused before the port', async () => {
    const w = world();
    await w.g3();
    await w.pg.guardOff('prb_central', (c) =>
      c.query(
        'update drive_config_publish set persons = array_append(persons, $1::uuid) where version = 2',
        [w.account('PA1').account.id],
      ),
    );
    w.fake.failNext(1);
    expectCoded(await approve(w, { includeLate: true }), 403, 'approver_took_part');
    w.fake.failNext(0);
    expect(w.fake.rowCalls).toStrictEqual([]);
  });

  it('TC-R1-92-36 (API) a list from before R1-92 with the tick needs an equal marker', async () => {
    const w = world();
    await w.g3();
    await w.pg.guardOff('prb_central', async (c) => {
      await c.query('delete from drive_config_recheck_mark');
      await c.query(
        'update drive_config_recheck set total = null, marker_count = 0, marker_sum = 0',
      );
    });
    expectError(await approve(w, { includeLate: true }), 409, 'recheck_stale');
    expect(await stateOf(w)).toBe('awaiting_recheck');
  });

  it('TC-R1-92-56 the list shows the changes under an older version after it', async () => {
    const w = world();
    await w.g3();
    expect((await approve(w)).status).toBe(200);
    const [a1, ...others] = recheckTestApplications();
    if (a1 === undefined) throw new Error('no application');
    w.fake.set(CODE, [
      { ...a1, mark: 2 },
      ...others,
      lateOf('A-0010'),
      lateOf('A-0011', { configVersion: 2 }),
    ]);
    const list = await w.send('PA1', 'get', RECHECK);
    expect(list.body).toMatchObject({ total: 6, changedSince: 2 });
    w.fake.failNext(1);
    const without = await w.send('PA1', 'get', RECHECK);
    expect(without.status).toBe(200);
    expect(without.body).toMatchObject({ total: 6, changedSince: null });
    // A read that gives no answer: the page waits at most 3 s, and 2 loads share 1 read.
    const sums = vi.spyOn(w.fake, 'sums').mockReturnValue(new Promise(() => undefined));
    const began = Date.now();
    const loads = await Promise.all([1, 2].map(() => w.send('PA1', 'get', RECHECK)));
    for (const load of loads) expect(load.body).toMatchObject({ total: 6, changedSince: null });
    expect(Date.now() - began).toBeLessThan(6000);
    expect(sums).toHaveBeenCalledTimes(1);
    sums.mockRestore();
  });
});
