// Login and permission of the profile routes with the new body (R1-61, Task 4): TC-R1-61-48.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import { IPA, ORIGIN, P2, UA, expectError, type ApiApp } from './account-world.js';
import { PROFILE, expectNoChange, useProfileWorld } from './profile-world.js';
import { PIN, seedOld, startAccount } from './legacy-fields-world.js';

const world = useProfileWorld();

const STAFF_COOKIE = '__Host-prb_staff';

// GET or PUT personal on the app with the cookie and the Origin of the portal (by default).
function send(
  c: ApiApp,
  method: 'get' | 'put',
  body: object,
  options: { cookie?: string; origin?: string | null } = {},
): request.Test {
  let call = request(c.server)
    [method](method === 'get' ? PROFILE : `${PROFILE}/personal`)
    .set('X-Forwarded-For', IPA)
    .set('User-Agent', UA);
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin !== null) call = call.set('Origin', origin);
  if (options.cookie !== undefined) call = call.set('Cookie', options.cookie);
  return method === 'get' ? call : call.send(body);
}

describe('the access checks of the profile routes with the legacy fields', () => {
  it('TC-R1-61-48 login, origin, another account and an extra key', async () => {
    const w = world();
    const pa = await startAccount(w);
    await seedOld(w, pa.id);
    const pb = await w.seedA2();
    await seedOld(w, pb.id);
    const c = pa.c;
    const pbCookie = await w.login(c, '9876500002', P2);
    const body = { version: 5, ...PIN, maritalStatus: 'married', husbandName: 'Rahul Das' };
    const m = await w.m();
    const { sessions } = m.app.get<StaffRuntime>(STAFF_RUNTIME, { strict: false });
    const staffId = randomUUID();
    const staff = await sessions.create(staffId, await sessions.generation(staffId));
    if (staff === undefined) throw new Error('no staff session');

    await expectNoChange(w, pa.id, async () => {
      // (1) No cookie. (4) The cookie of a console staff session.
      for (const method of ['get', 'put'] as const) {
        for (const cookie of [undefined, `${STAFF_COOKIE}=${staff.token}`]) {
          const res = await send(c, method, body, cookie === undefined ? {} : { cookie });
          expectError(res, 401, 'unauthorized');
          expect(res.text).not.toMatch(/SUBRATA|MITA|RAHUL/);
        }
      }
      // (3) Another Origin.
      const evil = await send(c, 'put', body, {
        cookie: pa.cookie,
        origin: 'https://evil.example',
      });
      expectError(evil, 403, 'forbidden');
      expect(evil.text).not.toMatch(/SUBRATA|MITA|RAHUL/);
      // (6) An extra key accountId with the ID of PB.
      const extra = await send(c, 'put', { ...body, accountId: pb.id }, { cookie: pa.cookie });
      expectError(extra, 400, 'bad_request');
    });

    // (5) The session of PB changes only the row of PB.
    const paRow = JSON.stringify(await w.profileRow(pa.id));
    const own = await send(c, 'put', body, { cookie: pbCookie });
    expect(own.status).toBe(200);
    expect((await w.profileRow(pb.id))?.marital_status).toBe('married');
    expect(JSON.stringify(await w.profileRow(pa.id))).toBe(paRow);

    // (2) An expired session.
    await expectNoChange(w, pa.id, async () => {
      w.at(1801);
      for (const method of ['get', 'put'] as const) {
        expectError(await send(c, method, body, { cookie: pa.cookie }), 401, 'unauthorized');
      }
    });
  });
});
