// R1-152 (owner answer Q4): a pair with the decision "not a duplicate" opens again after a change of
// the name or the date of birth of a candidate, and the pair page shows the decision of now.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DUPLICATES, R1, dd, useDuplicateWorld } from './duplicate-world.js';
import { UL1, at50, entryRow, linkedWorld, lk, one, session, ub } from './unlink-world.js';

const world = useDuplicateWorld();

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('a decided pair after a change of the identity', () => {
  it('TC-R1-152-67 an unlinked pair opens again, and the pair page shows the new decision', async () => {
    const w = world();
    // A change of the identity reads the drive databases (withOpenIdentity).
    vi.stubEnv('CENTRAL_DATABASE_URL', w.pg.appUrl);
    const { m, made, pu4, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const { cookie } = session(sessions, 'PA1');
    const c1 = one(made, 'C1');
    const c2 = one(made, 'C2');
    const e12 = await e('C1', 'C2');
    const read = async (): Promise<Record<string, unknown>> => {
      const res = await m.send('get', `${DUPLICATES}/${e12}`, { cookie });
      expect(res.status).toBe(200);
      return res.body as Record<string, unknown>;
    };
    const rename = async (seconds: number, name: string): Promise<void> => {
      at50(w, seconds);
      const res = await w.saveFather(c2, 'SUBRATA MANDAL', { name, dateOfBirth: '2003-08-14' });
      expect(res.status, res.text).toBe(200);
      await w.settle();
    };

    at50(w, 700);
    expect((await ub(m, e12, UL1, { cookie })).status).toBe(200);
    expect(await read()).toMatchObject({
      status: 'not_duplicate',
      reopened: false,
      decision: { decision: 'duplicate' },
      unlink: { reason: UL1.reason },
    });

    await rename(800, 'ANANYA MONDOL');
    expect(await read()).toMatchObject({
      status: 'open',
      reopened: true,
      decision: null,
      // The staff member sees the earlier unlink before the new decision.
      unlink: { reasonCode: UL1.reasonCode, reason: UL1.reason, unlinkedBy: { name: 'ARUP SEN' } },
    });
    expect((await entryRow(w, e12))?.decided_at).toBeNull();

    // The new decision is on the page, not the old link.
    at50(w, 900);
    const refuse = { decision: 'not_duplicate', reason: R1 };
    expect((await dd(m, e12, refuse, { cookie: pu4.cookie })).status).toBe(200);
    expect(await read()).toMatchObject({
      status: 'not_duplicate',
      decision: { decision: 'not_duplicate', reason: R1 },
      unlink: null,
    });

    // The pair opens again, and the confirm makes a second link.
    await rename(1000, 'ANANYA MONDAL');
    at50(w, 1100);
    const confirm = { decision: 'duplicate', reason: R1 };
    expect((await dd(m, e12, confirm, { cookie: pu4.cookie })).status).toBe(200);
    expect(await lk(w, c1)).toStrictEqual([c2.account.id]);
    expect(await read()).toMatchObject({
      status: 'duplicate',
      decision: { decision: 'duplicate' },
      unlink: null,
    });
  });
});
