// R1-22 (planner decisions P12, P13): an edit and the R1-68 hold of the same application at the
// same time. The save locks the keys of the hold rule first (the lock order of R1-68), then the
// row: either the edit commits first and the hold comes after it, or the hold commits first and
// the edit gets 409 application_held. No 500, no deadlock.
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
  moveTo,
  rowsOf,
  save,
  submittedOn,
} from './edit-world.js';
import { logTexts } from './files-world.js';
import { useHoldWorld } from './hold-world.js';

const world = useHoldWorld();

describe('an edit and a hold at the same time', () => {
  it('TC-R1-22-61 the link that holds the application and E with B1: the edit 200 and the row held after, or 409 application_held (20 rounds)', async () => {
    const w = world();
    await editDrive(w, DE);
    const c = await w.capp();
    const seen = { edited: 0, refused: 0 };
    for (let round = 1; round <= 20; round += 1) {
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
    expect(seen.edited + seen.refused).toBe(20);
    const text = [...logTexts().lines, w.workerLog.text()].join('\n');
    expect(text).not.toContain('40P01');
    expect(text).not.toContain('"status":500');
  });
});
