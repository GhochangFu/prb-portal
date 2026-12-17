// R1-22 (planner decision P13): 2 edits of 1 application at the same time. The save locks the keys
// of the hold rule, then the row; the count check is before the version check. 1 edit wins; the
// other gets 409; no 500 and no deadlock.
import { driveDb, withAdmin } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import {
  DE,
  DE2,
  E1,
  E_MID,
  again,
  applicationOf,
  body,
  editDrive,
  editToken,
  moveTo,
  plus,
  rowsOf,
  save,
  submittedOn,
} from './edit-world.js';
import { driveEvents } from './draft-world.js';
import type { ProfileWorld } from './profile-world.js';
import { untilLockWaiters, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

async function setup(code: typeof DE | typeof DE2): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  await editDrive(w, code);
  return { w, c: await w.c() };
}

/** A test transaction holds the lock of the application row of the account until the function of
 *  the result runs (as holdDraft of submit-world.ts for the draft). */
async function holdApplication(
  w: ProfileWorld,
  code: string,
  accountId: string,
): Promise<() => Promise<void>> {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ready = (): void => undefined;
  const locked = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const done = withAdmin(w.pg, driveDb(code), async (client) => {
    await client.query('begin');
    await client.query('select 1 from public.application where candidate_id = $1 for update', [
      accountId,
    ]);
    ready();
    await held;
    await client.query('commit');
  });
  await Promise.race([locked, done]);
  return async () => {
    release();
    await done;
  };
}

describe('2 edits at the same time', () => {
  it('TC-R1-22-59 2 edits with version 1: exactly 1 200 and 1 409 application_changed (20 rounds)', async () => {
    const { w, c } = await setup(DE2);
    for (let round = 1; round <= 20; round += 1) {
      const a = await submittedOn(w, c, DE2, again(E1, round));
      await moveTo(w, c, a, E_MID);
      const first = await editToken(w, c, a, DE2);
      await moveTo(w, c, a, plus(E_MID, 61));
      const second = await editToken(w, c, a, DE2);
      const answers = await Promise.all([
        save(c, a.cookie, DE2, body(first, { service_years: 5 })),
        save(c, a.cookie, DE2, body(second, { service_years: 7 })),
      ]);
      const statuses = answers.map((res) => res.status).sort();
      expect(statuses, `round ${String(round)}`).toStrictEqual([200, 409]);
      const won = answers.findIndex((res) => res.status === 200);
      const lost = answers[1 - won];
      expect((lost?.body as { error?: string }).error).toBe('application_changed');
      const row = await applicationOf(w, DE2, a.id);
      expect(row?.edit_count).toBe(1);
      expect((row?.extra_fields as Record<string, unknown>).service_years).toBe(won === 0 ? 5 : 7);
      const edits = (await rowsOf(w, DE2, 'application_edit')).filter(
        (edit) => String(edit.application_id) === a.applicationId,
      );
      expect(edits).toHaveLength(1);
      const events = (await driveEvents(w, DE2, 'application.edited')).filter(
        (event) => event.object_id === a.applicationId,
      );
      expect(events).toHaveLength(1);
    }
  });

  it('TC-R1-22-60 the row is locked: version 1 and version 2 wait; 1 200 and 1 409', async () => {
    const { w, c } = await setup(DE);
    const a = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a, E_MID);
    const first = await editToken(w, c, a, DE);
    await moveTo(w, c, a, plus(E_MID, 61));
    const second = await editToken(w, c, a, DE);
    const release = await holdApplication(w, DE, a.id);
    const one = save(c, a.cookie, DE, body(first, { service_years: 5 }, 1));
    const two = save(c, a.cookie, DE, body(second, { service_years: 6 }, 2));
    await untilLockWaiters(w, DE, 1, Promise.all([one, two]));
    await release();
    const answers = await Promise.all([one, two]);
    const statuses = answers.map((res) => res.status).sort();
    expect(statuses).toStrictEqual([200, 409]);
    const refused = answers.find((res) => res.status === 409);
    expect(['edit_limit_reached', 'application_changed']).toContain(
      (refused?.body as { error?: string }).error,
    );
    expect((await applicationOf(w, DE, a.id))?.edit_count).toBe(1);
    expect(await rowsOf(w, DE, 'application_edit')).toHaveLength(1);
  });
});
