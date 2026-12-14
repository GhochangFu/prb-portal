// The access to the dashboard routes (R1-24, design §10, §16): a session with the second factor,
// no forced password change, and the permission dashboard.read. A caller without the permission
// gets no count and cannot learn which drive codes exist.
import { describe, expect, it } from 'vitest';
import { DRIVES, seedST, stats, useDashboardWorld } from './dashboard-world.js';
import {
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  STAFF_COOKIE,
  expectError,
  tokenIn,
} from './staff-world.js';
import { withoutUuids, expectNotInText } from './helpers.js';

const world = useDashboardWorld();

// The words that no refused answer may have: a count, a drive code or the permission.
const SECRET_WORDS = ['165', '1234567', 'kpc26', 'kpsi26', 'wbpc26', 'dashboard.read'];

describe('the access to the dashboard routes', () => {
  it('TC-R1-24-23 (b) an account that must change its password gets 403', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('PA2');
    const res = await m.send('get', stats('kpsi26'), { cookie });
    expectError(res, 403, 'password_change_required');
    expect(withoutUuids(res.text)).not.toContain('165');
    expectError(await m.send('get', DRIVES, { cookie }), 403, 'password_change_required');
  });

  it('TC-R1-24-35 a caller without dashboard.read gets 403 and no data', async () => {
    const w = world();
    await seedST(w);
    const pu1 = await w.signedIn('PU1');
    const pu4 = await w.signedIn('PU4', pu1.m);
    const m = pu1.m;
    for (const { cookie } of [pu1, pu4]) {
      for (const path of [DRIVES, stats('kpsi26'), stats('wbpc26')]) {
        const res = await m.send('get', path, { cookie });
        expectError(res, 403, 'forbidden');
        for (const word of SECRET_WORDS) expectNotInText(res.text, word, `${path} ${word}`);
      }
    }
    const actions = (await w.auditEvents()).map((event) => String(event.action));
    expect(actions.filter((action) => action.startsWith('dashboard.'))).toEqual([]);
  });

  it('TC-R1-24-43 a caller with no session gets 401', async () => {
    const w = world();
    await seedST(w);
    const pa1 = await w.signedIn('PA1');
    const m = pa1.m;
    const { res: step1 } = await w.step1(m, pa1.seeded);
    expect(step1.status).toBe(200);
    const pending = tokenIn(step1, PENDING_SET_COOKIE);
    if (pending === undefined) throw new Error('no pending cookie');
    const session = pa1.cookie.slice(`${STAFF_COOKIE}=`.length);

    const variants: { cookie?: string; headers?: Record<string, string> }[] = [
      {},
      { cookie: `${PENDING_COOKIE}=${pending}` },
      { cookie: `${STAFF_COOKIE}=${pending}` },
      { headers: { Authorization: `Bearer ${session}` } },
    ];
    for (const variant of variants) {
      for (const path of [DRIVES, stats('kpsi26')]) {
        const res = await m.send('get', path, variant);
        expectError(res, 401, 'unauthorized');
        expect(withoutUuids(res.text)).not.toContain('165');
      }
    }
    const actions = (await w.auditEvents()).map((event) => String(event.action));
    expect(actions.filter((action) => action.startsWith('dashboard.'))).toEqual([]);
  });

  it('TC-R1-24-44 a caller without the permission cannot learn which drive codes exist', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('PU1');
    for (const code of ['kpsi26', 'zz99', 'wbps26']) {
      const res = await m.send('get', stats(code), { cookie });
      expectError(res, 403, 'forbidden');
    }
  });

  it('D6 a prb_admin with no ready drive gets an empty list, a prb_user gets 403', async () => {
    const w = world();
    const pa1 = await w.signedIn('PA1');
    const pu1 = await w.signedIn('PU1', pa1.m);
    await w.reset((c) =>
      c.query(
        "update public.drive_database set state = 'failed' where drive_code in ('kpc26', 'kpsi26', 'wbpc26')",
      ),
    );
    const admin = await pa1.m.send('get', DRIVES, { cookie: pa1.cookie });
    expect(admin.status).toBe(200);
    expect(admin.body).toStrictEqual({ drives: [] });
    expectError(await pa1.m.send('get', DRIVES, { cookie: pu1.cookie }), 403, 'forbidden');
    expect(await w.auditEvents('dashboard.drive_list_read')).toHaveLength(1);
  });
});
