// R1-22 (planner decision P13): 2 edits of 1 application at the same time. The save locks the keys
// of the hold rule, then the row; the count check is before the version check. 1 edit wins; the
// other gets 409; no 500 and no deadlock. The rounds of TC-R1-22-59 send both edits at once; the
// cases with a fixed order hold the row in a test transaction (holdApplication) and send the
// second edit only when the first waits, so they do not depend on timing.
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
  expectCode,
  moveTo,
  plus,
  rowsOf,
  save,
  submittedOn,
} from './edit-world.js';
import { driveEvents } from './draft-world.js';
import type { ProfileWorld } from './profile-world.js';
import { holdApplication, untilLockWaiters, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

async function setup(code: typeof DE | typeof DE2): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  await editDrive(w, code);
  return { w, c: await w.c() };
}

describe('2 edits at the same time', () => {
  it('TC-R1-22-59 2 edits with version 1: exactly 1 200 and 1 409 application_changed (5 rounds)', async () => {
    const { w, c } = await setup(DE2);
    for (let round = 1; round <= 5; round += 1) {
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

  it('TC-R1-22-59 (b) a fixed order: the first edit 200, the second waits and gets 409 application_changed', async () => {
    const { w, c } = await setup(DE2);
    const a = await submittedOn(w, c, DE2, E1);
    await moveTo(w, c, a, E_MID);
    const first = await editToken(w, c, a, DE2);
    await moveTo(w, c, a, plus(E_MID, 61));
    const second = await editToken(w, c, a, DE2);
    // No timing: the test holds the row. The first edit takes the key of the account and waits for
    // the row; then the second edit is sent and waits for the key of the account.
    const release = await holdApplication(w, DE2, a.id);
    const one = save(c, a.cookie, DE2, body(first, { service_years: 5 }));
    await untilLockWaiters(w, DE2, 1, one);
    const two = save(c, a.cookie, DE2, body(second, { service_years: 7 }));
    await untilLockWaiters(w, DE2, 2, Promise.all([one, two]));
    await release();
    const [won, lost] = await Promise.all([one, two]);
    expect(won.status, won.text).toBe(200);
    // maxEdits 2: the count check passes (1 edit left); the version check refuses version 1.
    expectCode(lost, 409, 'application_changed');
    const row = await applicationOf(w, DE2, a.id);
    expect(row?.edit_count).toBe(1);
    expect((row?.extra_fields as Record<string, unknown>).service_years).toBe(5);
    expect(await rowsOf(w, DE2, 'application_edit')).toHaveLength(1);
    expect(await driveEvents(w, DE2, 'application.edited')).toHaveLength(1);
  });

  it('TC-R1-22-60 the row is locked: version 1 and version 2 wait; 200, then 409 edit_limit_reached', async () => {
    const { w, c } = await setup(DE);
    const a = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a, E_MID);
    const first = await editToken(w, c, a, DE);
    await moveTo(w, c, a, plus(E_MID, 61));
    const second = await editToken(w, c, a, DE);
    const release = await holdApplication(w, DE, a.id);
    // The order is fixed: version 1 has the key of the account and waits for the row; only then
    // version 2 is sent, and it waits for the key of the account.
    const one = save(c, a.cookie, DE, body(first, { service_years: 5 }, 1));
    await untilLockWaiters(w, DE, 1, one);
    const two = save(c, a.cookie, DE, body(second, { service_years: 6 }, 2));
    await untilLockWaiters(w, DE, 2, Promise.all([one, two]));
    await release();
    const [won, refused] = await Promise.all([one, two]);
    expect(won.status, won.text).toBe(200);
    // Version 2 reads the row after the commit of version 1: edit_count 1, so version 2 is the
    // current version, but maxEdits 1 leaves no edit: the code is edit_limit_reached (never
    // application_changed, in each order of the 2 checks).
    expectCode(refused, 409, 'edit_limit_reached', { maxEdits: 1 });
    expect((await applicationOf(w, DE, a.id))?.edit_count).toBe(1);
    expect(await rowsOf(w, DE, 'application_edit')).toHaveLength(1);
  });
});
