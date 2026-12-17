// The session of the admin group M (R1-07): the log out, a new login ends the session of the
// request cookie, the form of the session cookie, and Cache-Control: no-store on each answer.
import { describe, expect, it } from 'vitest';
import { PW } from './staff-probes.js';
import {
  IPA,
  ME,
  SECOND_FACTOR,
  SESSION,
  SESSION_SET_COOKIE,
  STAFF_COOKIE,
  code,
  eventsOf,
  expectActor,
  expectError,
  setCookiesOf,
  staffSessionKeys,
  tokenIn,
  useStaffWorld,
  withBlockedAudit,
} from './staff-world.js';

const world = useStaffWorld();

const CLEARED = `${STAFF_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
// R1-70 (owner decision Q4 = b): each log out answer also clears the staff trust cookie.
const TRUST_CLEARED =
  '__Host-prb_staff_trust=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';

describe('the staff session', () => {
  it('TC-R1-07-49 the log out ends the session and writes 1 audit event', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const before = await w.auditCounts();

    // (a) No Origin: 403, and the session stays.
    expectError(await m.send('delete', SESSION, { cookie, origin: null }), 403, 'forbidden');
    expect(await staffSessionKeys(w)).toHaveLength(1);
    expect(await w.auditCounts()).toEqual(before);

    // (b) The console Origin: 204, the cleared cookie and 1 audit event staff.logout.
    const res = await m.send('delete', SESSION, { cookie });
    expect(res.status).toBe(204);
    expect(setCookiesOf(res)).toEqual([CLEARED, TRUST_CLEARED]);
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change });
    const events = await w.auditEvents('staff.logout');
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, sa1.account, IPA, res);
    expect(events[0]).toMatchObject({ object_type: 'staff_account', object_id: sa1.account.id });
    expect(eventsOf(m, 'staff_logout')).toHaveLength(1);
    expect(await staffSessionKeys(w)).toEqual([]);

    // (c) The token is not a session now.
    expectError(await m.send('get', ME, { cookie }), 401, 'unauthorized');

    // (d) A log out with no session is not an error, and it writes no audit row.
    const again = await m.send('delete', SESSION, { cookie });
    expect(again.status).toBe(204);
    expect(setCookiesOf(again)).toEqual([CLEARED, TRUST_CLEARED]);
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change });
  });

  it('TC-R1-07-49 [blocked audit] a failed audit write keeps the session, and a retry ends it', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const before = await w.auditCounts();

    // The insert of staff.logout fails: 500, no audit row, and the session stays.
    const failed = await withBlockedAudit(w, 'staff.logout', () =>
      m.send('delete', SESSION, { cookie }),
    );
    expectError(failed, 500, 'internal_error');
    expect(await w.auditCounts()).toEqual(before);
    expect(await staffSessionKeys(w)).toHaveLength(1);
    expect((await m.send('get', ME, { cookie })).status).toBe(200);

    // A retry writes the row and ends the session.
    const res = await m.send('delete', SESSION, { cookie });
    expect(res.status).toBe(204);
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change });
    const events = await w.auditEvents('staff.logout');
    expect(events).toHaveLength(1);
    expectActor(events[0] ?? {}, sa1.account, IPA, res);
    expect(await staffSessionKeys(w)).toEqual([]);
    expectError(await m.send('get', ME, { cookie }), 401, 'unauthorized');
  });

  it('TC-R1-07-50 a new login ends the session of the request cookie', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const st1 = await w.login(m, sa1);
    // Step 1 alone does not end the session.
    const { res } = await w.step1(m, sa1, { cookie: st1 });
    expect(res.status).toBe(200);
    expect((await m.send('get', ME, { cookie: st1 })).status).toBe(200);

    w.at(30);
    const st2 = await w.login(m, sa1, { cookie: st1 });
    expect(st2).not.toBe(st1);
    expectError(await m.send('get', ME, { cookie: st1 }), 401, 'unauthorized');
    expect((await m.send('get', ME, { cookie: st2 })).status).toBe(200);
  });

  it('TC-R1-07-51 the session cookie has the __Host- form, and each answer has no-store', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const { pending } = await w.step1(m, sa1);
    const second = await m.send('post', SECOND_FACTOR, {
      body: { code: code(sa1.totpSecret ?? '', w.step()) },
      cookie: pending ?? '',
    });
    expect(second.status).toBe(204);
    const sessionCookies = setCookiesOf(second).filter((text) =>
      text.startsWith(`${STAFF_COOKIE}=`),
    );
    expect(sessionCookies).toHaveLength(1);
    expect(sessionCookies[0]).toMatch(SESSION_SET_COOKIE);
    expect(sessionCookies[0]).not.toContain('Domain');
    const cookie = `${STAFF_COOKIE}=${tokenIn(second, SESSION_SET_COOKIE) ?? ''}`;
    expect(second.headers['cache-control']).toBe('no-store');

    const me = await m.send('get', ME, { cookie });
    expect(me.status).toBe(200);
    const unauthorized = await m.send('get', ME);
    expectError(unauthorized, 401, 'unauthorized');
    const forbidden = await m.send('post', PW, { cookie, origin: null });
    expectError(forbidden, 403, 'forbidden');
    for (const res of [me, unauthorized, forbidden]) {
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });
});
