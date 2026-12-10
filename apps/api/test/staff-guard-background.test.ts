// The guard of the admin group M and the automatic refresh of the console (R1-24, owner question
// Q4, option A): a request with the header X-Prb-Background: 1 does not move the idle end, so an
// open dashboard does not keep a session alive. Any other request moves the idle end as R1-07
// says. Each session comes from w.sessionFor at T0.
import { describe, expect, it } from 'vitest';
import { ME, expectError, staffSessionKeys, useStaffWorld } from './staff-world.js';

const world = useStaffWorld();

const BACKGROUND = 'X-Prb-Background';

describe('the background request of the staff guard', () => {
  it('TC-R1-24-65 (guard) a background request does not move the idle end', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.sessionFor(m, sa1);
    const times = [];
    for (let seconds = 60; seconds <= 840; seconds += 60) times.push(seconds);
    times.push(899);
    for (const seconds of times) {
      w.at(seconds);
      const res = await m.send('get', ME, { cookie, headers: { [BACKGROUND]: '1' } });
      expect(res.status, String(seconds)).toBe(200);
    }
    w.at(900);
    expectError(
      await m.send('get', ME, { cookie, headers: { [BACKGROUND]: '1' } }),
      401,
      'unauthorized',
    );
    expect(await staffSessionKeys(w)).toEqual([]);
  });

  it('TC-R1-24-65 (guard) a request with no header moves the idle end', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.sessionFor(m, sa1);
    w.at(600);
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
    w.at(1499);
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
  });

  it('TC-R1-24-65 (guard) only the value 1 is a background request', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    for (const value of ['0', 'true']) {
      w.at(0);
      const cookie = await w.sessionFor(m, sa1);
      w.at(600);
      const res = await m.send('get', ME, { cookie, headers: { [BACKGROUND]: value } });
      expect(res.status, value).toBe(200);
      w.at(1499);
      expect((await m.send('get', ME, { cookie })).status, value).toBe(200);
    }
  });
});
