// R1-22 (planner decisions P12, P13): an edit and the R1-68 hold of the same application at the
// same time. The save locks the keys of the hold rule first (the lock order of R1-68), then the
// row: either the edit commits first and the hold comes after it, or the hold commits first and
// the edit gets 409 application_held. No 500, no deadlock. The 2 cases with a fixed order hold
// the row in a test transaction (holdApplication) and send the second request only when the first
// waits, so they do not depend on timing.
import { describe, expect, it } from 'vitest';
import {
  B1,
  DE,
  E1,
  E5,
  E_MID,
  again,
  applicationOf,
  editDrive,
  editToken,
  expectCode,
  moveTo,
  rowsOf,
  save,
  submittedOn,
} from './edit-world.js';
import { logTexts } from './files-world.js';
import { useHoldWorld } from './hold-world.js';
import { holdApplication, untilLockWaiters } from './submit-world.js';

const world = useHoldWorld();

// The rounds at the same time (each round is slow: a staff decision and the hold worker). The 2
// cases with a fixed order prove both orders; the rounds only look for a 500 or a deadlock.
const ROUNDS = 2;

describe('an edit and a hold at the same time', () => {
  it('TC-R1-22-61 the link that holds the application and E with B1: the edit 200 and the row held after, or 409 application_held (2 rounds)', async () => {
    const w = world();
    await editDrive(w, DE);
    const c = await w.capp();
    const seen = { edited: 0, refused: 0 };
    for (let round = 1; round <= ROUNDS; round += 1) {
      // The valid application (submitted first) and A1 of the round.
      const valid = await submittedOn(w, c, DE, again(E5, round));
      const a1 = await submittedOn(w, c, DE, again(E1, round));
      await moveTo(w, c, a1, E_MID);
      const token = await editToken(w, c, a1, DE);
      const [, res] = await Promise.all([w.link(valid, a1), save(c, a1.cookie, DE, B1(token))]);
      const row = await applicationOf(w, DE, a1.id);
      const edits = (await rowsOf(w, DE, 'application_edit')).filter(
        (edit) => String(edit.application_id) === a1.applicationId,
      );
      if (res.status === 200) {
        seen.edited += 1;
        expect(row?.state, `round ${String(round)}`).toBe('held');
        expect(edits).toHaveLength(1);
      } else {
        seen.refused += 1;
        expect(res.status, res.text).toBe(409);
        expect((res.body as { error?: string }).error).toBe('application_held');
        expect(edits).toEqual([]);
        expect(row?.state).toBe('held');
      }
    }
    expect(seen.edited + seen.refused).toBe(ROUNDS);
    const text = [...logTexts().lines, w.workerLog.text()].join('\n');
    expect(text).not.toContain('40P01');
    expect(text).not.toContain('"status":500');
  });

  it('TC-R1-22-61 (b) a fixed order, the edit first: the edit 200, then the hold of the row', async () => {
    const w = world();
    await editDrive(w, DE);
    const c = await w.capp();
    const valid = await submittedOn(w, c, DE, E5);
    const a1 = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a1, E_MID);
    const token = await editToken(w, c, a1, DE);
    const release = await holdApplication(w, DE, a1.id);
    // The edit takes the key of the account and waits for the row; then the hold check of the
    // link waits for the key of the account.
    const edit = save(c, a1.cookie, DE, B1(token));
    await untilLockWaiters(w, DE, 1, edit);
    const link = w.link(valid, a1);
    await untilLockWaiters(w, DE, 2, Promise.all([edit, link]));
    await release();
    const [res] = await Promise.all([edit, link]);
    expect(res.status, res.text).toBe(200);
    expect((await applicationOf(w, DE, a1.id))?.state).toBe('held');
    expect(await rowsOf(w, DE, 'application_edit')).toHaveLength(1);
  });

  it('TC-R1-22-61 (c) a fixed order, the hold first: the hold, then the edit 409 application_held', async () => {
    const w = world();
    await editDrive(w, DE);
    const c = await w.capp();
    const valid = await submittedOn(w, c, DE, E5);
    const a1 = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a1, E_MID);
    const token = await editToken(w, c, a1, DE);
    const release = await holdApplication(w, DE, a1.id);
    // The hold check of the link takes the keys and waits for the row; then the edit waits for
    // the key of the account.
    const link = w.link(valid, a1);
    await untilLockWaiters(w, DE, 1, link);
    const edit = save(c, a1.cookie, DE, B1(token));
    await untilLockWaiters(w, DE, 2, Promise.all([edit, link]));
    await release();
    const [res] = await Promise.all([edit, link]);
    expectCode(res, 409, 'application_held');
    expect((await applicationOf(w, DE, a1.id))?.state).toBe('held');
    expect(await rowsOf(w, DE, 'application_edit')).toEqual([]);
  });
});
