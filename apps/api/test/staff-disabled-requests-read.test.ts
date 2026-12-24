// The number of the open contact change requests in the read of 1 staff account (R1-115, rule 7 of
// the brief): the super admin sees it before the disable.
import { describe, expect, it } from 'vitest';
import { expectNoSecret } from './account-world.js';
import {
  CANDIDATES,
  atSeconds,
  newMobile,
  setStaffStatus,
  useContactAdminWorld,
} from './contact-request-admin-world.js';
import { LIFE } from './contact-request-world.js';
import { STAFF, expectError } from './staff-world.js';

const world = useContactAdminWorld();
const KEY = 'openContactRequests';

describe('the read of 1 staff account', () => {
  it('TC-R1-115-22 a super admin sees the number of the open requests, and no other caller', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const accounts = await w.candidates(5);
    const id = (i: number): string => accounts[i]?.id ?? '';
    const m = await w.admin();
    const seeded = {
      PA1: await w.staff('PA1'),
      PA2: await w.staff('PA2'),
      PU1: await w.staff('PU1'),
    };
    const pa1 = seeded.PA1.account.id;
    // The request of A1 ended by time, and its stored state is still waiting.
    const [old = ''] = await w.seedRequests(pa1, [a1.id]);
    atSeconds(w, LIFE);
    const ids = await w.seedRequests(pa1, [id(0), id(1), id(2), id(3)]);
    const [other = ''] = await w.seedRequests(seeded.PA2.account.id, [id(4)]);
    const sa1 = await w.signedIn(m, 'SA1');
    const cancelled = await m.send('post', `/admin/v1/contact-requests/${ids[3] ?? ''}/cancel`, {
      cookie: sa1.cookie,
      body: { reason: 'Wrong person' },
    });
    expect(cancelled.status, cancelled.text).toBe(204);

    const counts: [string, number][] = [
      [pa1, 3],
      [seeded.PA2.account.id, 1],
      [seeded.PU1.account.id, 0],
    ];
    for (const [staffId, count] of counts) {
      const events = (await w.auditEvents()).length;
      const res = await m.send('get', `${STAFF}/${staffId}`, { cookie: sa1.cookie });
      expect(res.status, res.text).toBe(200);
      expect((res.body as Record<string, unknown>)[KEY]).toBe(count);
      const added = (await w.auditEvents()).slice(events);
      expect(added.map((row) => [row.action, row.object_id])).toEqual([['staff.read', staffId]]);
      expectNoSecret(res.text, [
        ...[old, other, ...ids],
        ...[CANDIDATES.A1.mobile, CANDIDATES.A1.email],
        ...accounts.flatMap((account) => [account.mobile, account.email]),
        ...accounts.map((_account, i) => newMobile(i)),
      ]);
    }
    const list = await m.send('get', STAFF, { cookie: sa1.cookie });
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(4);
    expect(list.text).not.toContain(KEY);

    for (const one of Object.values(seeded)) {
      const res = await m.send('get', `${STAFF}/${pa1}`, { cookie: await w.again(m, one) });
      expectError(res, 403, 'forbidden');
      expect(res.text).not.toContain(KEY);
    }
    const none = await m.send('get', `${STAFF}/${pa1}`);
    expectError(none, 401, 'unauthorized');
    expect(none.text).not.toContain(KEY);

    // After the disable the account has no open request.
    expect((await setStaffStatus(m, sa1.cookie, pa1, 'disable')).status).toBe(200);
    const after = await m.send('get', `${STAFF}/${pa1}`, { cookie: sa1.cookie });
    expect(after.body).toMatchObject({ status: 'disabled', [KEY]: 0 });
  });
});
