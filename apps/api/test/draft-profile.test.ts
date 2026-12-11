// The profile of a draft that exists (R1-14, item gate): the check of the complete profile sections
// (409 profile_incomplete with missingSections) is only for a start that makes a new draft. The
// read, the save and a start that gives the draft that exists need only the 4 profile values of
// the eligibility; only a missing value gives 409 profile_incomplete.
import { describe, expect, it } from 'vitest';
import {
  P1,
  T1,
  bodyOf,
  expectNothingWritten,
  readDraft,
  saveSection,
  setClock,
  start,
  useDraftWorld,
  withDraft,
} from './draft-world.js';
import { withoutUuids } from './helpers.js';

const world = useDraftWorld();

const DBW = 'wbp_cons_2024';

describe('the profile of a draft that exists', () => {
  it('TC-R1-14-14 (gate) a required profile section that is no longer complete does not block the read, the save or a repeated start', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);

    // The police station TP111 of the address of P1 becomes inactive: the address section of the
    // profile is no longer complete, but the 4 values of the eligibility are there.
    const m0 = w.m0();
    for (const row of m0.policeStations) if (row.code === 'TP111') row.active = false;
    await w.loadFile(m0, 'R1-14 gate test change');

    await expectNothingWritten(w, async () => {
      const res = await readDraft(c, p1.cookie, DBW);
      expect(res.status, res.text).toBe(200);
      expect(bodyOf(res).version).toBe(1);
    });

    // A repeated start gives the draft that exists (200), before the check of the profile.
    await expectNothingWritten(w, async () => {
      const res = await start(c, p1.cookie, DBW);
      expect(res.status, res.text).toBe(200);
      expect(bodyOf(res).version).toBe(1);
    });

    const saved = await saveSection(c, p1.cookie, DBW, 'personal', 1, {});
    expect(saved.status, saved.text).toBe(200);
    expect(bodyOf(saved).version).toBe(2);
  });

  it('TC-R1-14-14 (gate) a missing profile value gives 409 profile_incomplete for the read, the save and a repeated start', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);

    // The profile row goes (a test change as the superuser): no gender, no category, no address.
    await w.pg.guardOff('prb_central', async (client) => {
      await client.query('delete from public.candidate_profile where account_id = $1', [p1.id]);
    });

    const expectIncomplete = (res: Awaited<ReturnType<typeof readDraft>>): void => {
      expect(res.status, res.text).toBe(409);
      expect(res.body).toStrictEqual({
        error: 'profile_incomplete',
        missingSections: ['personal', 'address', 'education', 'languages'],
        requestId: res.headers['x-request-id'],
      });
      expect(withoutUuids(res.text)).not.toContain('1995');
    };
    await expectNothingWritten(w, async () => {
      expectIncomplete(await readDraft(c, p1.cookie, DBW));
      expectIncomplete(await saveSection(c, p1.cookie, DBW, 'personal', 1, {}));
      expectIncomplete(await start(c, p1.cookie, DBW));
    });
  });
});
