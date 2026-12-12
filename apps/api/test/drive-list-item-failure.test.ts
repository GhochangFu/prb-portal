// The drive list of the candidate group (R1-13, review nit of PR #50): when the item of 1 drive
// cannot be made, that drive is left out with 1 warning line, and the other drives are listed.
import { describe, expect, it, vi } from 'vitest';
import { eventsOf } from './account-world.js';
import { T1, cand, codesOf, list, setClock, useDriveListWorld } from './drive-list-world.js';
import { expectNotInText } from './helpers.js';

/** The drive whose item throws in this file. */
const BROKEN = 'wbp_si_2024';

vi.mock('@prb/eligibility', async (importOriginal) => {
  const original = await importOriginal<typeof import('@prb/eligibility')>();
  return {
    ...original,
    buildDriveItem: (...args: Parameters<typeof original.buildDriveItem>) => {
      if (args[0].facts.driveCode === BROKEN) throw new TypeError('item failed');
      return original.buildDriveItem(...args);
    },
  };
});

const world = useDriveListWorld();

describe('the drive list: 1 drive whose item cannot be made', () => {
  it('R1-13 (review) leaves out that drive with drive_item_failed and lists the others', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, {
      dob: '1995-06-15',
      gender: 'male',
      category: 'UR',
      state: 'IN-WB',
    });
    const res = await list(c, p1.cookie);
    expect(res.status).toBe(200);
    expect(codesOf(res)).toEqual(['kp_cons_2024', 'wbp_cons_2024']);
    const lines = eventsOf(c, 'drive_item_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 40,
      driveCode: BROKEN,
      version: 1,
      requestId: res.headers['x-request-id'],
    });
    expectNotInText(JSON.stringify(lines[0]), '1995');
    expect(eventsOf(c, 'drive_list_failed')).toEqual([]);
  });
});
