// R1-56: the withdraw with 2 requests at the same time and repeated requests (lead decisions D9,
// D12, D13). Each test of 2 requests at the same time runs ROUNDS times, each time after reset()
// and G2; both requests start before the first answer comes. The store takes the lock of the drive
// in each state change and reads the state again under it, so exactly 1 state change wins.
import { listReadyDrives } from '@prb/drive-config/read';
import { CODE } from '@prb/drive-config/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  usePublishWorld,
  versionOf,
  type PublishName,
  type PublishWorld,
} from './publish-world.js';
import { both, expectCoded, split } from './race-helpers.js';
import { eventsOf, type Row } from './staff-world.js';

const world = usePublishWorld();

const ROUNDS = 20;
const TIMEOUT = 300_000;
const R1 = 'The advertisement is cancelled by order 7/2026';
const WITHDRAWN = 'drive_config.withdrawn';

function post(
  w: PublishWorld,
  name: PublishName,
  version: number,
  act: 'prepare' | 'publish',
): Promise<request.Response> {
  return w.send(name, 'post', `${versionOf(CODE, version)}/${act}`, { body: {} });
}

async function rowOf(w: PublishWorld, version: number): Promise<Row | undefined> {
  return (await w.publishRows()).find((row) => row.drive_code === CODE && row.version === version);
}

// The number of audit events of the actions for kp_cons_2024 (all versions).
async function countOf(w: PublishWorld, actions: readonly string[]): Promise<number> {
  let count = 0;
  for (const action of actions) {
    count += (await w.auditEvents(action)).filter((event) =>
      String(event.object_id).startsWith(`${CODE}/`),
    ).length;
  }
  return count;
}

// The counts of kp_cons_2024: the re-check lists of version 2, the withdrawn rows and the rows in
// progress. R1-92: a withdraw between the start and the end of a background run ends the run as
// `failed`, so no list exists. A run that stays `running` counts.
async function counts(
  w: PublishWorld,
): Promise<{ rechecks: number; withdrawn: number; open: number }> {
  return w.central(async (c) => {
    const result = await c.query<{ rechecks: number; withdrawn: number; open: number }>(
      "select (select count(*)::int from public.drive_config_recheck where drive_code = $1 and to_version = 2 and state <> 'failed') as rechecks, (select count(*)::int from public.drive_config_publish where drive_code = $1 and state = 'withdrawn') as withdrawn, (select count(*)::int from public.drive_config_publish where drive_code = $1 and state in ('prepared', 'approved', 'awaiting_recheck')) as open",
      [CODE],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no counts');
    return row;
  });
}

async function readyVersion(w: PublishWorld): Promise<number | undefined> {
  return (await listReadyDrives(w.appDb())).find((drive) => drive.driveCode === CODE)?.version;
}

// The given state of a round: G2 with the sessions of the accounts.
async function round(w: PublishWorld, names: readonly PublishName[]): Promise<void> {
  await w.reset();
  await w.g2();
  for (const name of names) await w.cookie(name);
}

describe('the withdraw with 2 requests at the same time', () => {
  it(
    'TC-R1-56-12 exactly 1 of withdraw and publish wins',
    async () => {
      const w = world();
      for (let n = 0; n < ROUNDS; n += 1) {
        const label = `round ${String(n)}`;
        await round(w, ['SA3', 'SA1']);
        const before = await countOf(w, [WITHDRAWN, 'drive_config.published']);
        const answers = await both(
          () => w.withdrawAs('SA3', 2, R1),
          () => post(w, 'SA1', 2, 'publish'),
        );
        const { winner, lost } = split(answers, label);
        if (winner === 0) {
          expectCoded(lost, 409, 'invalid_state', { state: 'withdrawn' }, label);
          expect((await counts(w)).rechecks, label).toBe(0);
          expect(await readyVersion(w), label).toBe(1);
          expect(await rowOf(w, 2), label).toMatchObject({ state: 'withdrawn' });
        } else {
          expectCoded(lost, 409, 'invalid_state', { state: 'awaiting_recheck' }, label);
          expect((await counts(w)).rechecks, label).toBe(1);
          const row = await rowOf(w, 2);
          expect(row, label).toMatchObject({
            state: 'awaiting_recheck',
            withdrawn_by: null,
            withdrawn_at: null,
            withdrawal_reason: null,
          });
        }
        expect(await countOf(w, [WITHDRAWN, 'drive_config.published']), label).toBe(before + 1);
        // No row is withdrawn when a re-check list of version 2 exists.
        const now = await counts(w);
        if (now.rechecks > 0) expect(now.withdrawn, label).toBe(0);
      }
      expect(eventsOf(w.M, 'config_publish_failed')).toStrictEqual([]);
    },
    TIMEOUT,
  );

  it(
    'TC-R1-56-13 withdraw and prepare of the next version',
    async () => {
      const w = world();
      for (let n = 0; n < ROUNDS; n += 1) {
        const label = `round ${String(n)}`;
        await round(w, ['SA3', 'SA1']);
        const before = await countOf(w, [WITHDRAWN, 'drive_config.prepared']);
        const [withdraw, prepare] = await both(
          () => w.withdrawAs('SA3', 2, R1),
          () => post(w, 'SA1', 3, 'prepare'),
        );
        expect(withdraw.status, `${label} ${withdraw.text}`).toBe(200);
        if (prepare.status === 200) {
          expect(prepare.body).toStrictEqual({ driveCode: CODE, version: 3, state: 'prepared' });
          expect(await rowOf(w, 3), label).toMatchObject({ state: 'prepared' });
        } else {
          expectCoded(prepare, 409, 'version_in_progress', { version: 2 }, label);
          expect((await rowOf(w, 3))?.state ?? 'recorded', label).toBe('recorded');
        }
        expect(await rowOf(w, 2), label).toMatchObject({ state: 'withdrawn' });
        const { open } = await counts(w);
        expect([0, 1], label).toContain(open);
        const ok = [withdraw, prepare].filter((res) => res.status === 200).length;
        expect(await countOf(w, [WITHDRAWN, 'drive_config.prepared']), label).toBe(before + ok);
      }
      expect(eventsOf(w.M, 'config_publish_failed')).toStrictEqual([]);
    },
    TIMEOUT,
  );

  it(
    'TC-R1-56-14 a double withdraw',
    async () => {
      const w = world();
      // (a)
      const names = ['SA2', 'SA3'] as const;
      for (let n = 0; n < ROUNDS; n += 1) {
        const label = `round ${String(n)}`;
        await round(w, names);
        const before = await countOf(w, [WITHDRAWN]);
        const answers = await both(
          () => w.withdrawAs('SA2', 2, R1),
          () => w.withdrawAs('SA3', 2, R1),
        );
        const { winner, lost } = split(answers, label);
        expectCoded(lost, 409, 'invalid_state', { state: 'withdrawn' }, label);
        expect(await rowOf(w, 2), label).toMatchObject({
          state: 'withdrawn',
          withdrawn_by: w.account(names[winner]).account.id,
        });
        expect(await countOf(w, [WITHDRAWN]), label).toBe(before + 1);
      }
      // (b)
      await round(w, ['SA3']);
      const before = await countOf(w, [WITHDRAWN]);
      const first = await w.withdrawAs('SA3', 2, R1);
      expect(first.status, first.text).toBe(200);
      const row = await rowOf(w, 2);
      const second = await w.withdrawAs('SA3', 2, 'second');
      expectCoded(second, 409, 'invalid_state', { state: 'withdrawn' });
      const after = await rowOf(w, 2);
      expect(after?.withdrawal_reason).toBe(R1);
      expect((after?.withdrawn_at as Date).getTime()).toBe((row?.withdrawn_at as Date).getTime());
      expect(await countOf(w, [WITHDRAWN])).toBe(before + 1);
      expect(eventsOf(w.M, 'config_publish_failed')).toStrictEqual([]);
    },
    TIMEOUT,
  );
});
