// The access checks of all profile routes (R1-12, Task 13; design 16 "Each endpoint checks the
// login and the permission on the server"): each route needs the session cookie, each change needs
// the Origin of the portal, and an account ID from the browser has no effect.
import { decryptAadhaar } from '@prb/profile';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  IPA,
  ORIGIN,
  P1,
  P2,
  SESSION_COOKIE,
  UA,
  expectError,
  randomToken,
  type ApiApp,
} from './account-world.js';
import { routesOf, withoutUuids } from './helpers.js';
import {
  AA1,
  AA2,
  ADDR1,
  EDU1,
  LANG1,
  PERS1,
  PROFILE,
  expectNoChange,
  useProfileWorld,
  type ProfileWorld,
} from './profile-world.js';

const world = useProfileWorld();

interface Route {
  method: 'get' | 'put';
  path: string;
  body?: unknown;
}

// GET /profile and the 5 PUT routes, each with a valid body that changes a value of FULL(A1)
// (version 5).
const PROFILE_ROUTES: Route[] = [
  { method: 'get', path: PROFILE },
  {
    method: 'put',
    path: `${PROFILE}/personal`,
    body: { version: 5, ...PERS1, fatherName: 'SUBRATA KUMAR MONDAL' },
  },
  {
    method: 'put',
    path: `${PROFILE}/address`,
    body: {
      version: 5,
      permanent: { ...ADDR1, postOffice: 'Ushagram Bazar' },
      confirmPermanentStateCode: ADDR1.stateCode,
      communicationSameAsPermanent: true,
      communication: null,
    },
  },
  {
    method: 'put',
    path: `${PROFILE}/education`,
    body: { version: 5, items: EDU1.map((item) => ({ ...item, year: item.year - 1 })) },
  },
  {
    method: 'put',
    path: `${PROFILE}/languages`,
    body: { version: 5, items: LANG1.map((item) => ({ ...item, ability: 'read_write_speak' })) },
  },
  { method: 'put', path: `${PROFILE}/aadhaar`, body: { version: 5, aadhaar: AA2 } },
];
const PUT_ROUTES = PROFILE_ROUTES.filter((route) => route.method === 'put');

interface Started {
  c: ApiApp;
  id: string;
  cookie: string;
}

// A1 (or A2) with a session on a new app C and FULL(A) with the Aadhaar number.
async function start(w: ProfileWorld, who: 'a1' | 'a2' = 'a1', aadhaar = AA1): Promise<Started> {
  const account = who === 'a1' ? await w.seedA1() : await w.seedA2();
  const c = await w.c();
  const cookie =
    who === 'a1' ? await w.login(c, '9876500001', P1) : await w.login(c, '9876500002', P2);
  await w.full(cookie, aadhaar);
  return { c, id: account.id, cookie };
}

// The request of the route with the headers: by default the Origin of the portal and no cookie.
function send(
  c: ApiApp,
  route: Route,
  options: { cookie?: string; origin?: string | null; headers?: Record<string, string> } = {},
): Promise<request.Response> {
  let call = request(c.server)
    [route.method](route.path)
    .set('X-Forwarded-For', IPA)
    .set('User-Agent', UA);
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin !== null) call = call.set('Origin', origin);
  if (options.cookie !== undefined) call = call.set('Cookie', options.cookie);
  for (const [name, value] of Object.entries(options.headers ?? {})) call = call.set(name, value);
  return route.body === undefined ? call : call.send(route.body as object);
}

// The session token of the Cookie header text.
function tokenOf(cookie: string): string {
  const token = cookie.split(';')[0]?.split('=')[1];
  if (token === undefined) throw new Error('no token');
  return token;
}

describe('the access checks of the profile routes', () => {
  it('TC-R1-12-27 each profile route needs the session cookie', async () => {
    const w = world();
    const { c, id, cookie } = await start(w);
    expect(PROFILE_ROUTES).toHaveLength(6);

    await expectNoChange(w, id, async () => {
      for (const route of PROFILE_ROUTES) {
        const name = `${route.method} ${route.path}`;
        // (a) No cookie.
        const a = await send(c, route);
        expect(a.status, name).toBe(401);
        expectError(a, 401, 'unauthorized');
        // (b) A random token.
        const b = await send(c, route, { cookie: `${SESSION_COOKIE}=${randomToken()}` });
        expect(b.status, name).toBe(401);
        expectError(b, 401, 'unauthorized');
        // (d) The token of K1 in Authorization: Bearer, with no cookie.
        const d = await send(c, route, {
          headers: { Authorization: `Bearer ${tokenOf(cookie)}` },
        });
        expect(d.status, name).toBe(401);
        expectError(d, 401, 'unauthorized');
      }
      // (c) The session of K1 was idle 1801 s.
      w.at(1801);
      for (const route of PROFILE_ROUTES) {
        const res = await send(c, route, { cookie });
        expect(res.status, `${route.method} ${route.path}`).toBe(401);
        expectError(res, 401, 'unauthorized');
      }
    });
  });

  it('TC-R1-12-36 each change needs the Origin of the portal', async () => {
    const w = world();
    const { c, id, cookie } = await start(w);
    expect(PUT_ROUTES).toHaveLength(5);
    const origins = [
      null,
      'https://evil.example.test',
      'https://portal.prb.example.test.evil.test',
      'http://portal.prb.example.test',
    ];

    await expectNoChange(w, id, async () => {
      for (const route of PUT_ROUTES) {
        // (a) to (d)
        for (const origin of origins) {
          const res = await send(c, route, { cookie, origin });
          expect(res.status, `${route.path} ${String(origin)}`).toBe(403);
          expectError(res, 403, 'forbidden');
        }
        // (e) No cookie and another Origin.
        const e = await send(c, route, { origin: 'https://evil.example.test' });
        expectError(e, 403, 'forbidden');
      }
    });
  });

  it('TC-R1-12-28 an account ID from the browser has no effect', async () => {
    const w = world();
    const a1 = await start(w);
    const a2 = await start(w, 'a2', AA2);
    const { c, cookie } = a1;
    const u2 = a2.id;
    const bothSame = async (fn: () => Promise<void>): Promise<void> => {
      await expectNoChange(w, a1.id, () => expectNoChange(w, u2, fn));
    };

    // (a) A query parameter.
    const a = await send(c, { method: 'get', path: `${PROFILE}?accountId=${u2}` }, { cookie });
    expect(a.status).toBe(200);
    expect((a.body as { aadhaar: { last4: string } }).aadhaar.last4).toBe('2346');
    expect((a.body as { personal: { name: string } }).personal.name).toBe('ANANYA MONDAL');
    expect(withoutUuids(a.text)).not.toContain('1012');

    // (b) A path parameter.
    const b = await send(c, { method: 'get', path: `${PROFILE}/${u2}` }, { cookie });
    expectError(b, 404, 'not_found');

    await bothSame(async () => {
      // (c) An extra key accountId.
      const res = await send(
        c,
        {
          method: 'put',
          path: `${PROFILE}/personal`,
          body: { version: 5, ...PERS1, accountId: u2 },
        },
        { cookie },
      );
      expectError(res, 400, 'bad_request');

      // (d) The header X-Account-Id: the value is the stored value of A1.
      const d = await send(
        c,
        { method: 'put', path: `${PROFILE}/aadhaar`, body: { version: 5, aadhaar: AA1 } },
        { cookie, headers: { 'X-Account-Id': u2 } },
      );
      expect(d.status).toBe(200);
      expect((d.body as { aadhaar: unknown }).aadhaar).toStrictEqual({ last4: '2346' });
    });
    const row = await w.profileRow(u2);
    const bytes = row?.aadhaar_ciphertext as Buffer;
    const keyId = row?.aadhaar_key_id as string;
    expect(decryptAadhaar(w.ring(), u2, { keyId, bytes })).toBe(AA2);

    // No route of the candidate group has a path parameter with an account ID.
    const parameters = routesOf(c.app).flatMap((route) => route.match(/:[A-Za-z]+/g) ?? []);
    expect(parameters.length).toBeGreaterThan(0);
    expect(parameters.filter((name) => /account/i.test(name))).toEqual([]);
  });
});
