// 2 steps of the recorder at the same time (R1-108): 2 processes, a cancel, an old run and the
// command. There is never a second version, and never a recorded version with an open draft.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cancelSend, sendDraft } from '../src/draft-entry.js';
import type { RunHooks } from '../src/recorder/run.js';
import { NEW_CODE, hashOf, startDraftWorld } from './support/draft-world.js';
import type { DraftWorld } from './support/draft-world.js';
import {
  SEND_REASON,
  recorderEvents,
  requestRow,
  sentDraft,
  testRecorder,
  versionRows,
} from './support/recorder.js';
import type { SentDraft, TestRecorder } from './support/recorder.js';

const RUNS = 20;

let w: DraftWorld;
let one: TestRecorder;
let two: TestRecorder;

beforeAll(async () => {
  w = await startDraftWorld();
}, 600_000);

afterAll(async () => {
  await w.stop();
});

/** The 1st recorder has the hook of the test, the 2nd one has none. */
let hook: RunHooks['onStep'];

beforeEach(async () => {
  hook = undefined;
  await w.clean();
  await w.setDrive(NEW_CODE, 'ready');
  one = await testRecorder(w, { hooks: { onStep: (step) => hook?.(step) } });
  two = await testRecorder(w);
});

afterEach(async () => {
  await one.close();
  await two.close();
});

const actionsOf = async (requestId: string): Promise<string[]> =>
  (await recorderEvents(w, requestId)).map(({ action }) => action);

function alerts(): Promise<number> {
  return w.superuser(async (client) => {
    const result = await client.query<{ n: number }>(
      'select count(*)::int as n from drive_config_alert',
    );
    return result.rows[0]?.n ?? -1;
  });
}

/** The 1st recorder stops before its insert until `release`. `held`: it is there. */
function holdRun(): { held: Promise<void>; release: () => void } {
  let release = (): void => undefined;
  let there = (): void => undefined;
  const wait = new Promise<void>((resolve) => (release = resolve));
  const held = new Promise<void>((resolve) => (there = resolve));
  hook = (step) => {
    if (step === 'before-insert-transaction') {
      there();
      return wait;
    }
    return undefined;
  };
  return {
    held,
    release: () => {
      release();
    },
  };
}

describe('2 recorders', () => {
  it('TC-R1-108-77 2 processes at the same time, and then 1 again', async () => {
    const { draft, requestId } = await sentDraft(w);
    const results = await Promise.all([one.runOnce(), two.runOnce()]);
    expect(results.map(({ kind }) => kind).sort()).toEqual(['done', 'idle']);
    expect(await two.runOnce()).toStrictEqual({ kind: 'idle' });
    expect((await versionRows(w)).versions).toHaveLength(1);
    expect(await actionsOf(requestId)).toEqual([
      'drive_config.recorded',
      'drive_config_draft.recorded',
    ]);
    const input = { id: draft.id, revision: draft.revision, actorId: w.sa1, reason: SEND_REASON };
    await w.refused(
      () => w.step(w.sa1, (trx) => sendDraft(trx, { ...input, areaCodes: w.areaCodes })),
      'config_draft_closed',
    );
  });

  it('TC-R1-108-77 (drives) 2 requests of 2 drives at the same time', async () => {
    await w.setDrive('kp_a_2027', 'ready');
    await sentDraft(w);
    await sentDraft(w, undefined, 'kp_a_2027');
    const results = await Promise.all([one.runOnce(), two.runOnce()]);
    expect(results).toMatchObject([{ state: 'recorded' }, { state: 'recorded' }]);
    expect((await versionRows(w)).versions).toHaveLength(2);
  });
});

describe('the cancel and the claim', () => {
  it('TC-R1-108-107 exactly 1 of the 2 has the request', async () => {
    for (let run = 0; run < RUNS; run += 1) {
      await w.clean();
      await w.setDrive(NEW_CODE, 'ready');
      const { draft, requestId } = await sentDraft(w);
      const cancel = async () => {
        // Both orders: the cancel starts a little later in each 2nd run.
        await new Promise((resolve) => setTimeout(resolve, (run % 4) * 2));
        return w.step(w.sa2, (trx) => cancelSend(trx, { id: draft.id, requestId }));
      };
      const [cancelled, result] = await Promise.all([cancel(), one.runOnce()]);
      const { state } = await requestRow(w, requestId);
      const versions = (await versionRows(w)).versions.length;
      const present = (await w.draftOf(draft.id)).state;
      if (cancelled.ok) {
        expect(result).toStrictEqual({ kind: 'idle' });
        expect([state, versions, present]).toEqual(['cancelled', 0, 'open']);
      } else {
        expect(cancelled.code).toBe('config_draft_send_closed');
        expect(result).toMatchObject({ kind: 'done', state: 'recorded' });
        expect([state, versions, present]).toEqual(['recorded', 1, 'recorded']);
      }
    }
  });
});

describe('an old run', () => {
  /** The claim of the 1st run is 11 minutes old. */
  function oldClaim(requestId: string, attempts: number): Promise<void> {
    return w.forced((client) =>
      client.query(
        "update drive_config_record_request set claimed_at = now() - interval '11 minutes', attempts = $2 where id = $1",
        [requestId, attempts],
      ),
    );
  }

  it('TC-R1-108-127 (1) another run ended the request as failed', async () => {
    const { draft, requestId } = await sentDraft(w);
    const { held, release } = holdRun();
    const old = one.runOnce();
    await held;
    await oldClaim(requestId, 5);
    expect(await two.runOnce()).toMatchObject({ state: 'failed', code: 'too_many_attempts' });
    const ended = await requestRow(w, requestId);
    release();
    expect(await old).toStrictEqual({ kind: 'lost' });
    expect(await versionRows(w)).toStrictEqual({ versions: [], sets: [] });
    expect(await alerts()).toBe(0);
    expect(await requestRow(w, requestId)).toStrictEqual(ended);
    expect((await w.draftOf(draft.id)).state).toBe('open');
    expect(await actionsOf(requestId)).toEqual(['drive_config_draft.record_refused']);
    expect(one.lines).toMatchObject([{ event: 'recorder_request_lost', level: 'warn', requestId }]);
  });

  it('TC-R1-108-127 (2) another run has the request now', async () => {
    const { draft, requestId } = await sentDraft(w);
    const { held, release } = holdRun();
    const old = one.runOnce();
    await held;
    await oldClaim(requestId, 1);
    const next = two.runOnce();
    // The 2nd run waits for the lock of the drive.
    await w.lockWait();
    expect(await requestRow(w, requestId)).toMatchObject({ state: 'running', attempts: 2 });
    release();
    expect(await old).toStrictEqual({ kind: 'lost' });
    expect(await next).toMatchObject({ kind: 'done', state: 'recorded' });
    expect((await versionRows(w)).versions).toHaveLength(1);
    expect(await actionsOf(requestId)).toEqual([
      'drive_config.recorded',
      'drive_config_draft.recorded',
    ]);
    expect((await w.draftOf(draft.id)).state).toBe('recorded');
  });

  it('TC-R1-108-96 (4) the end of an old run writes no result', async () => {
    const { draft, requestId } = await sentDraft(w);
    // The old run stops after its insert. Another run finds the version and ends the request.
    let other: unknown;
    hook = async (step) => {
      if (step === 'version-inserted') {
        await oldClaim(requestId, 1);
        other = await two.runOnce();
      }
    };
    expect(await one.runOnce()).toStrictEqual({ kind: 'lost' });
    expect(other).toMatchObject({ kind: 'done', state: 'recorded' });
    expect(await requestRow(w, requestId)).toMatchObject({ state: 'recorded', attempts: 2 });
    expect((await w.draftOf(draft.id)).state).toBe('recorded');
    expect(await actionsOf(requestId)).toEqual([
      'drive_config.recorded',
      'drive_config_draft.recorded',
    ]);
  });
});

describe('a version that comes in between', () => {
  /** Adds the version of the draft during the run, as the superuser. */
  async function addVersion(
    { draft }: SentDraft,
    set: { candidates: string; openPoints: string | null } | null,
  ): Promise<void> {
    await w.superuser(async (client) => {
      await client.query(
        'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2, $3, $4, $5)',
        [
          draft.driveCode,
          draft.version,
          hashOf(draft.config),
          draft.config,
          `${draft.driveCode}.v1`,
        ],
      );
      if (set !== null) {
        await client.query(
          'insert into drive_config_test_set (drive_code, version, candidates, open_points) values ($1, $2, $3, $4)',
          [draft.driveCode, draft.version, set.candidates, set.openPoints],
        );
      }
    });
  }

  it.each(['equal', 'other set', 'no set'] as const)(
    'TC-R1-108-93 (race, %s) the result follows the test set',
    async (name) => {
      const request = await sentDraft(w);
      const files = await w.filesOf(request.draft.id);
      const sets = {
        equal: files,
        'other set': { ...files, candidates: `${files.candidates} ` },
        'no set': null,
      };
      hook = async (step) => {
        if (step === 'before-insert-transaction') {
          await addVersion(request, sets[name]);
        }
      };
      const result = await one.runOnce();
      expect(result).toMatchObject(
        name === 'equal'
          ? { state: 'recorded', code: null }
          : { state: 'refused', code: 'version_conflict' },
      );
      // No event of a version, and no test set of the recorder.
      expect(await actionsOf(request.requestId)).toEqual([
        name === 'equal' ? 'drive_config_draft.recorded' : 'drive_config_draft.record_refused',
      ]);
      expect((await versionRows(w)).sets).toHaveLength(name === 'no set' ? 0 : 1);
    },
  );
});
