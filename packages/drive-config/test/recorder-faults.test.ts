// The faults of a run of the recorder (R1-108): a lost connection, a process that stops, a check
// with no end and a connection that does not answer. The request gets a new try, and no fault
// blocks another request.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cancelSend } from '../src/draft-entry.js';
import { RecorderRefused } from '../src/recorder-entry.js';
import { NEW_CODE, good, startDraftWorld } from './support/draft-world.js';
import type { DraftWorld } from './support/draft-world.js';
import { stallProxy } from './support/proxy.js';
import {
  SEND_REASON,
  dueAgain,
  expectRefused,
  recorderEvents,
  recorderUrl,
  requestRow,
  sentDraft,
  testRecorder,
  versionRows,
} from './support/recorder.js';
import type { LogLine, SentDraft, TestRecorder } from './support/recorder.js';
import { RECORDER_PASSWORD } from './support/world.js';

let w: DraftWorld;
const open: TestRecorder[] = [];

beforeAll(async () => {
  w = await startDraftWorld();
}, 600_000);

afterAll(async () => {
  await w.stop();
});

beforeEach(async () => {
  await w.clean();
  await w.setDrive(NEW_CODE, 'ready');
});

afterEach(async () => {
  for (const recorder of open.splice(0)) {
    await recorder.close();
  }
});

/** A recorder that the test closes at its end. */
async function recorderOf(options?: Parameters<typeof testRecorder>[1]): Promise<TestRecorder> {
  const recorder = await testRecorder(w, options);
  open.push(recorder);
  return recorder;
}

/** A worker thread with an own text in place of the check. */
function workerOf(text: string): URL {
  return new URL(`data:text/javascript,${encodeURIComponent(text)}`);
}

/** Ends the connections of the recorder, as a restart of the server does, and waits for their end. */
async function endSessions(): Promise<void> {
  await w.superuser(async (client) => {
    await client.query(
      "select pg_terminate_backend(pid, 10000) from pg_stat_activity where usename = 'prb_recorder'",
    );
  });
}

/** A log line has only the names of the log type and no secret, reason or SQL text (design §16). */
function expectSafe(lines: readonly LogLine[]): void {
  const allowed = ['event', 'level', 'requestId', 'draftId', 'driveCode', 'version', 'code'];
  for (const line of lines) {
    expect([...allowed, 'sqlState']).toEqual(expect.arrayContaining(Object.keys(line)));
    const text = JSON.stringify(line);
    for (const part of [RECORDER_PASSWORD, 'postgres', SEND_REASON, 'select', 'insert', '127.0']) {
      expect(text).not.toContain(part);
    }
  }
}

/** The version is recorded 1 time: 1 version, 1 event of it, 1 end of the draft. */
async function expectRecordedOnce({ draft, requestId }: SentDraft): Promise<void> {
  const { versions, sets } = await versionRows(w);
  expect(versions).toStrictEqual([
    { drive_code: draft.driveCode, version: draft.version, content: draft.config },
  ]);
  expect(sets).toHaveLength(1);
  expect((await recorderEvents(w, requestId)).map(({ action }) => action)).toEqual([
    'drive_config.recorded',
    'drive_config_draft.recorded',
  ]);
  expect(await requestRow(w, requestId)).toMatchObject({ state: 'recorded', result_code: null });
  expect((await w.draftOf(draft.id)).state).toBe('recorded');
}

/** The state after a process that stopped: the claim is there and it is old. */
function stoppedRun(requestId: string, attempts: number): Promise<void> {
  return w.forced((client) =>
    client.query(
      "update drive_config_record_request set state = 'running', attempts = $2, claimed_at = now() - interval '11 minutes' where id = $1",
      [requestId, attempts],
    ),
  );
}

describe('a fault of the database', () => {
  it('TC-R1-108-80 (1) the database refuses the login', async () => {
    const request = await sentDraft(w);
    const recorder = await recorderOf();
    await w.superuser((client) => client.query('alter role prb_recorder nologin'));
    try {
      await endSessions();
      // The 1st runs can still find the old connection. Each run is a fault, and the last line is
      // the refused login.
      for (let run = 0; run < 5; run += 1) {
        expect(await recorder.runOnce()).toStrictEqual({ kind: 'fault' });
      }
      expect(recorder.lines).toHaveLength(5);
      expect(await requestRow(w, request.requestId)).toMatchObject({
        state: 'queued',
        attempts: 0,
        claimed_at: null,
      });
      expect((await w.draftOf(request.draft.id)).state).toBe('sent');
      expect(recorder.lines.at(-1)).toStrictEqual({
        event: 'recorder_fault',
        level: 'error',
        sqlState: '28000',
      });
      // A start at this time: the caller tries again.
      const refused: unknown = await testRecorder(w).catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(RecorderRefused);
      expect((refused as RecorderRefused).code).toBe('database_unavailable');
      expect(String(refused)).not.toContain(RECORDER_PASSWORD);
    } finally {
      await w.superuser((client) => client.query('alter role prb_recorder login'));
    }
    expect(await recorder.runOnce()).toMatchObject({ kind: 'done', state: 'recorded' });
    await expectRecordedOnce(request);
    expectSafe(recorder.lines);
  });

  it('TC-R1-108-80 (2) the connection ends after the claim', async () => {
    const request = await sentDraft(w);
    let faults = 1;
    const recorder = await recorderOf({
      hooks: {
        onStep: async (step) => {
          if (step === 'before-insert-transaction' && faults > 0) {
            faults -= 1;
            await endSessions();
          }
        },
      },
    });
    expect(await recorder.runOnce()).toStrictEqual({ kind: 'fault' });
    const row = await requestRow(w, request.requestId);
    expect(row).toMatchObject({ state: 'queued', attempts: 1, finished_at: null });
    const wait = await w.superuser((client) =>
      client.query<{ seconds: number }>(
        'select extract(epoch from next_attempt_at - now())::float8 as seconds from drive_config_record_request where id = $1',
        [request.requestId],
      ),
    );
    expect(wait.rows[0]?.seconds).toBeGreaterThan(50);
    expect(wait.rows[0]?.seconds).toBeLessThanOrEqual(60);
    expect((await versionRows(w)).versions).toEqual([]);
    expect((await w.draftOf(request.draft.id)).state).toBe('sent');
    expect(await recorder.runOnce()).toStrictEqual({ kind: 'idle' });

    await dueAgain(w, request.requestId);
    expect(await recorder.runOnce()).toMatchObject({ kind: 'done', state: 'recorded' });
    await expectRecordedOnce(request);
    expect(recorder.lines.map(({ event }) => event)).toEqual([
      'recorder_fault',
      'recorder_request_done',
    ]);
    expect(recorder.lines[0]).toMatchObject({ requestId: request.requestId, driveCode: NEW_CODE });
    expectSafe(recorder.lines);
  });
});

describe('a fault after the insert of the version', () => {
  /** The claim stays, nobody cancels, and the next run after the limit of the claim ends it. */
  async function expectClaimStays(request: SentDraft, recorder: TestRecorder): Promise<void> {
    const { draft, requestId } = request;
    expect(await requestRow(w, requestId)).toMatchObject({ state: 'running', attempts: 1 });
    expect((await versionRows(w)).versions).toHaveLength(1);
    await w.refused(
      () => w.step(w.sa2, (trx) => cancelSend(trx, { id: draft.id, requestId })),
      'config_draft_send_closed',
    );
    expect(await recorder.runOnce()).toStrictEqual({ kind: 'idle' });
    await dueAgain(w, requestId);
  }

  it('TC-R1-108-138 the request does not wait again before its end', async () => {
    const request = await sentDraft(w);
    let faults = 1;
    const recorder = await recorderOf({
      hooks: {
        onStep: async (step) => {
          if (step === 'version-inserted' && faults > 0) {
            faults -= 1;
            await endSessions();
          }
        },
      },
    });
    expect(await recorder.runOnce()).toStrictEqual({ kind: 'fault' });
    await expectClaimStays(request, recorder);
    expect(await recorder.runOnce()).toMatchObject({ kind: 'done', state: 'recorded' });
    await expectRecordedOnce(request);
    expect(await requestRow(w, request.requestId)).toMatchObject({ attempts: 2 });
  });

  it('TC-R1-108-138 (end) a fault of the end itself, also in the next run', async () => {
    const request = await sentDraft(w);
    await w.superuser((client) =>
      client.query(
        "create function test_end_fault() returns trigger language plpgsql as $$ begin raise exception 'no lock' using errcode = '55P03'; end $$; create trigger test_end_fault before update on drive_config_draft for each row when (new.state = 'recorded') execute function test_end_fault()",
      ),
    );
    const recorder = await recorderOf();
    try {
      expect(await recorder.runOnce()).toStrictEqual({ kind: 'fault' });
      expect(recorder.lines).toMatchObject([{ event: 'recorder_fault', sqlState: '55P03' }]);
      await expectClaimStays(request, recorder);
      // This run finds the version. The fault is there again, and the claim stays again.
      expect(await recorder.runOnce()).toStrictEqual({ kind: 'fault' });
      expect(await requestRow(w, request.requestId)).toMatchObject({
        state: 'running',
        attempts: 2,
      });
    } finally {
      await w.superuser((client) =>
        client.query(
          'drop trigger test_end_fault on drive_config_draft; drop function test_end_fault()',
        ),
      );
    }
    await dueAgain(w, request.requestId);
    expect(await recorder.runOnce()).toMatchObject({ kind: 'done', state: 'recorded' });
    await expectRecordedOnce(request);
  });
});

describe('a process that stops', () => {
  it('TC-R1-108-78 after the insert of the version and before the end of the request', async () => {
    const request = await sentDraft(w);
    const stops = await recorderOf({
      hooks: {
        onStep: (step) => {
          if (step === 'version-inserted') {
            throw new Error(`the process stops: ${SEND_REASON}`);
          }
        },
      },
    });
    expect(await stops.runOnce()).toStrictEqual({ kind: 'fault' });
    expect(stops.lines).toMatchObject([{ event: 'recorder_fault', code: 'unexpected_error' }]);
    expectSafe(stops.lines);
    expect((await versionRows(w)).versions).toHaveLength(1);
    // A killed process writes nothing: the claim stays.
    await stoppedRun(request.requestId, 1);

    const recorder = await recorderOf();
    expect(await recorder.runOnce()).toStrictEqual({
      kind: 'done',
      requestId: request.requestId,
      state: 'recorded',
      code: null,
    });
    await expectRecordedOnce(request);
  });

  it('TC-R1-108-111 the version is found also after 5 tries', async () => {
    const request = await sentDraft(w);
    const stops = await recorderOf({
      hooks: {
        onStep: (step) => {
          if (step === 'version-inserted') {
            throw new Error('the process stops');
          }
        },
      },
    });
    expect(await stops.runOnce()).toStrictEqual({ kind: 'fault' });
    await stoppedRun(request.requestId, 5);
    const recorder = await recorderOf();
    expect(await recorder.runOnce()).toMatchObject({ state: 'recorded', code: null });
    expect(await requestRow(w, request.requestId)).toMatchObject({ attempts: 6 });
    await expectRecordedOnce(request);
  });

  it('TC-R1-108-137 the version is recorded and the request waits: a cancel is refused', async () => {
    const request = await sentDraft(w);
    const { draft, requestId } = request;
    const stops = await recorderOf({
      hooks: {
        onStep: (step) => {
          if (step === 'version-inserted') {
            throw new Error('the process stops');
          }
        },
      },
    });
    expect(await stops.runOnce()).toStrictEqual({ kind: 'fault' });
    // The result of the commit was not known, so the request waits again.
    await w.forced((client) =>
      client.query(
        "update drive_config_record_request set state = 'queued', next_attempt_at = now() + interval '1 minute' where id = $1",
        [requestId],
      ),
    );
    await w.refused(
      () => w.step(w.sa2, (trx) => cancelSend(trx, { id: draft.id, requestId })),
      'config_draft_send_closed',
    );
    await dueAgain(w, requestId);
    expect(await (await recorderOf()).runOnce()).toMatchObject({ state: 'recorded' });
    await expectRecordedOnce(request);
  });

  it('TC-R1-108-96 (1) after 5 tries with no end the request is failed', async () => {
    const request = await sentDraft(w);
    // A run that another run takes over: its claim is the only thing that it leaves.
    const never = workerOf('setInterval(() => undefined, 1000)');
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const killed = await recorderOf({ workerUrl: never, runTimeoutMs: 1000 });
      expect(await killed.runOnce()).toStrictEqual({ kind: 'fault' });
      expect(await requestRow(w, request.requestId)).toMatchObject({
        state: 'running',
        attempts: attempt,
      });
      // The claim is not old: no other run takes the request.
      expect(await killed.runOnce()).toStrictEqual({ kind: 'idle' });
      await dueAgain(w, request.requestId);
    }
    const recorder = await recorderOf();
    await expectRefused(w, recorder, request, 'too_many_attempts', 'failed');
    expect(recorder.lines).toMatchObject([{ level: 'error', code: 'too_many_attempts' }]);
  });
});

describe('the check in the worker thread', () => {
  it('TC-R1-108-96 (2) a check that does not end in the time limit', async () => {
    const request = await sentDraft(w);
    await expectRefused(w, await recorderOf({ checkTimeoutMs: 1 }), request, 'check_timeout');
  });

  it.each([
    ['an error', "throw new Error('no')"],
    ['an end with no answer', 'process.exit(0)'],
    ['too much memory', 'const a = []; for (;;) a.push(new Array(100000).fill(a.length + 0.5));'],
  ])('TC-R1-108-96 (2) %s of the thread', async (_name, text) => {
    const request = await sentDraft(w);
    const recorder = await recorderOf({ workerUrl: workerOf(text) });
    await expectRefused(w, recorder, request, 'check_timeout');
  });

  it('TC-R1-108-96 (2, setting) the thread has no setting of the process', async () => {
    const request = await sentDraft(w);
    const text = `import { parentPort } from 'node:worker_threads';
      const code = Object.keys(process.env).length === 0 ? 'invalid_config' : 'content_changed';
      parentPort.postMessage({ ok: false, code });`;
    const recorder = await recorderOf({ workerUrl: workerOf(text) });
    await expectRefused(w, recorder, request, 'invalid_config');
  });

  it('TC-R1-108-75 (answer) a hash of the thread that is not the hash of the request', async () => {
    const request = await sentDraft(w);
    const text = `import { parentPort } from 'node:worker_threads';
      parentPort.postMessage({ ok: true, contentHash: 'a'.repeat(64), rulesVersion: 'x' });`;
    const recorder = await recorderOf({ workerUrl: workerOf(text) });
    await expectRefused(w, recorder, request, 'content_changed');
  });
});

describe('2 requests', () => {
  it('TC-R1-108-96 (3) a request that fails each time does not block another one', async () => {
    const bad = 'kp_a_2027';
    await w.setDrive(bad, 'ready');
    const first = await sentDraft(w, undefined, bad);
    const second = await sentDraft(w);
    await w.superuser((client) =>
      client.query(
        "create function test_fault() returns trigger language plpgsql as $$ begin raise exception 'secret detail' using errcode = '53100'; end $$; create trigger test_fault before insert on drive_config_version for each row when (new.drive_code = 'kp_a_2027') execute function test_fault()",
      ),
    );
    try {
      const recorder = await recorderOf();
      expect(await recorder.runOnce()).toStrictEqual({ kind: 'fault' });
      expect(await recorder.runOnce()).toMatchObject({
        requestId: second.requestId,
        state: 'recorded',
      });
      await dueAgain(w, first.requestId);
      expect(await recorder.runOnce()).toStrictEqual({ kind: 'fault' });
      expect(await requestRow(w, first.requestId)).toMatchObject({ state: 'queued', attempts: 2 });
      expect(recorder.lines[0]).toMatchObject({ event: 'recorder_fault', sqlState: '53100' });
      expect(JSON.stringify(recorder.lines)).not.toContain('secret');
      // The lock of the drive is free after a fault.
      const locks = await w.superuser((client) =>
        client.query("select 1 from pg_locks where locktype = 'advisory' and classid = 7265"),
      );
      expect(locks.rows).toEqual([]);
      // A super admin can cancel the request that waits.
      const { draft, requestId } = first;
      good(await w.step(w.sa2, (trx) => cancelSend(trx, { id: draft.id, requestId })));
      expect((await w.draftOf(draft.id)).state).toBe('open');
      await expectRecordedOnce(second);
    } finally {
      await w.superuser((client) =>
        client.query('drop trigger test_fault on drive_config_version; drop function test_fault()'),
      );
    }
  });
});

describe('a connection that does not answer', () => {
  it('TC-R1-108-128 the run ends at its limit, and the next one has a new connection', async () => {
    const rejected: unknown[] = [];
    const listen = (error: unknown): void => void rejected.push(error);
    process.on('unhandledRejection', listen);
    const request = await sentDraft(w);
    const proxy = await stallProxy(recorderUrl(w));
    try {
      let stalls = 1;
      const recorder = await recorderOf({
        url: proxy.url,
        // The 1st run must come to the stall, and the 2nd one to its end, below this limit: a run
        // takes about 3 s on a runner of the CI.
        runTimeoutMs: 15_000,
        hooks: {
          onStep: (step) => {
            if (step === 'before-insert-transaction' && stalls > 0) {
              stalls -= 1;
              proxy.stall();
            }
          },
        },
      });
      const start = Date.now();
      expect(await recorder.runOnce()).toStrictEqual({ kind: 'fault' });
      // The limit of the run ends it, not the 150 s of a statement.
      expect(Date.now() - start).toBeLessThan(30_000);
      const timeoutLine = {
        event: 'recorder_run_timeout',
        level: 'error',
        requestId: request.requestId,
        draftId: request.draft.id,
        driveCode: NEW_CODE,
        version: 1,
      };
      expect(recorder.lines).toStrictEqual([timeoutLine]);
      // The run is left alone: the claim stays.
      expect(await requestRow(w, request.requestId)).toMatchObject({
        state: 'running',
        attempts: 1,
      });

      proxy.resume();
      await dueAgain(w, request.requestId);
      expect(await recorder.runOnce()).toMatchObject({ kind: 'done', state: 'recorded' });
      await expectRecordedOnce(request);
      expect(recorder.lines.map(({ event }) => event)).toEqual([
        'recorder_run_timeout',
        'recorder_request_done',
      ]);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(rejected).toEqual([]);
    } finally {
      process.off('unhandledRejection', listen);
      await proxy.stop();
    }
  });

  it('TC-R1-108-128 (late) a run that continues after its limit writes nothing', async () => {
    const request = await sentDraft(w);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const recorder = await recorderOf({
      runTimeoutMs: 1000,
      hooks: { onStep: () => held },
    });
    expect(await recorder.runOnce()).toStrictEqual({ kind: 'fault' });
    const before = await requestRow(w, request.requestId);
    release();
    // The old run ends its transaction and its connection.
    await expect
      .poll(
        async () => {
          const found = await w.superuser((client) =>
            client.query("select 1 from pg_stat_activity where usename = 'prb_recorder'"),
          );
          return found.rows.length;
        },
        { timeout: 10_000 },
      )
      .toBe(0);
    expect(await requestRow(w, request.requestId)).toStrictEqual(before);
    expect((await versionRows(w)).versions).toEqual([]);
    expect(recorder.lines.map(({ event }) => event)).toEqual(['recorder_run_timeout']);
  });
});

describe('the close', () => {
  it('TC-R1-108-117 (close) it waits for the present run', async () => {
    const request = await sentDraft(w);
    const recorder = await testRecorder(w);
    const run = recorder.runOnce();
    await recorder.close();
    expect(await run).toMatchObject({ kind: 'done', state: 'recorded' });
    await expectRecordedOnce(request);
    expect(await recorder.runOnce()).toStrictEqual({ kind: 'idle' });
  });

  it('TC-R1-108-117 (close, limit) it stops a run that does not end', async () => {
    const request = await sentDraft(w);
    const recorder = await testRecorder(w, {
      workerUrl: workerOf('setInterval(() => undefined, 1000)'),
    });
    const run = recorder.runOnce();
    const start = Date.now();
    await recorder.close();
    expect(Date.now() - start).toBeLessThan(9500);
    expect(await run).toStrictEqual({ kind: 'fault' });
    expect(await requestRow(w, request.requestId)).toMatchObject({ state: 'running', attempts: 1 });
    await dueAgain(w, request.requestId);
    const next = await recorderOf();
    expect(await next.runOnce()).toMatchObject({ state: 'recorded' });
    await expectRecordedOnce(request);
  });
});
