// Each route of the candidate group with a session refuses a locked account (R1-116, rule 3). The
// walk takes the routes from the running application, so a later route is always in it. A route is
// in the walk or in the exact list of the public routes (account-routes.test.ts, TC-R1-06-58).
import { Controller, Get, Module, Req } from '@nestjs/common';
import type { Request } from 'express';
import supertest from 'supertest';
import { describe, expect, it } from 'vitest';
import { sessionOf } from '../src/account/request.js';
import {
  IPA,
  ORIGIN,
  UA,
  expectError,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { routesOf } from './helpers.js';
import { PUBLIC_ROUTES } from './public-routes.js';
import { forcedSession, useStaffLocks } from './staff-lock-world.js';

const world = useAccountWorld();
const locks = useStaffLocks();

const PROBE = 'GET /candidate/v1/test-staff-lock';

// A later route that reads only the session and does not know the lock.
@Controller('candidate/v1/test-staff-lock')
class ProbeController {
  @Get()
  read(@Req() req: Request) {
    return { id: sessionOf(req).record.accountId };
  }
}
@Module({ controllers: [ProbeController] })
class ProbeModule {}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

// The routes that are not public. Each parameter gets a value of its form.
function walkOf(c: ApiApp): { route: string; method: Method; path: string }[] {
  const routes = routesOf(c.app).filter((route) => !PUBLIC_ROUTES.includes(route));
  return routes.map((route) => {
    const [method = '', path = ''] = route.split(' ');
    return {
      route,
      method: method.toLowerCase() as Method,
      path: path.replace(':driveCode', 'kpsi26').replace(/:[A-Za-z]+/g, 'x1'),
    };
  });
}

function sendTo(c: ApiApp, method: Method, path: string, cookie: string) {
  return supertest(c.server)
    [method](path)
    .set('X-Forwarded-For', IPA)
    .set('User-Agent', UA)
    .set('Origin', ORIGIN)
    .set('Cookie', cookie);
}

// All rows of the central tables that a candidate route can write.
function rowsOf(w: AccountWorld): Promise<unknown[]> {
  return w.central(async (client) => {
    const accounts = await client.query('select * from public.candidate_account order by id');
    const profiles = await client.query('select * from public.candidate_profile order by 1');
    const requests = await client.query('select * from public.contact_request order by id');
    return [accounts.rows, profiles.rows, requests.rows];
  });
}

describe('each candidate route with a session refuses a locked account', () => {
  it('TC-R1-116-20, TC-R1-116-21 the walk of the routes of the running application', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const a2 = await w.seedA2();
    const c = await w.c({ modules: [ProbeModule] });
    const all = routesOf(c.app);
    const walk = walkOf(c);
    // The walk and the public list are all routes, and no public route is missing.
    expect(walk.length).toBeGreaterThan(70);
    expect(walk.length + PUBLIC_ROUTES.length).toBe(all.length);
    expect(all).toEqual(expect.arrayContaining(PUBLIC_ROUTES));
    const names = walk.map(({ route }) => route);
    expect(names).toEqual(
      expect.arrayContaining([
        PROBE,
        'GET /candidate/v1/session',
        'POST /candidate/v1/session/extend',
        'DELETE /candidate/v1/session',
        'PATCH /candidate/v1/drives/:driveCode/application/submit',
      ]),
    );

    await locks.lock(w, a1.id);
    const rows = await rowsOf(w);
    const counts = await w.auditCounts();
    w.at(30);
    for (const { route, method, path } of walk) {
      const cookie = await forcedSession(c, a1.id);
      const key = w.sessionKey(cookie.split('=')[1] ?? '');
      expect(await w.redis.exists(key), route).toBe(1);
      const res = await sendTo(c, method, path, cookie);
      expect(res.status, route).toBe(401);
      expectError(res, 401, 'unauthorized');
      // The session is gone: its idle end cannot move.
      expect(await w.redis.exists(key), route).toBe(0);
    }
    expect(await rowsOf(w)).toEqual(rows);
    expect(await w.auditCounts()).toEqual(counts);
    expect(await w.jobPayloads()).toEqual([]);

    // The same walk with A2, who is not locked: the guard refuses no route.
    for (const { route, method, path } of walk) {
      const res = await sendTo(c, method, path, await forcedSession(c, a2.id));
      expect(res.status, route).not.toBe(401);
      if (route === PROBE) expect(res.body).toStrictEqual({ id: a2.id });
    }
  });
});
