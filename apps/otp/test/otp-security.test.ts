// The security of the answers of the OTP service (R1-35): the headers of each answer, and requests
// from other sites, requests that cannot be read and a hostile client address. The routes come from
// the running app, so that a new route is tested with no change here.
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ORIGIN } from './helpers.js';
import { CHALLENGE, IPA, REQUEST, VERIFY, expectError, useOtpApiWorld } from './otp-world.js';
import type { CandidateApp, OtpApiWorld } from './otp-world.js';

const world = useOtpApiWorld();

const TARGET = { purpose: 'registration', channel: 'sms', recipient: '9876500001' };
// A good body of each present POST route. The guard refuses a bad Origin before it reads the body,
// so a new route also passes with an empty body.
const BODIES = new Map<string, object>([
  [REQUEST, TARGET],
  [VERIFY, { ...TARGET, code: '000000' }],
  [CHALLENGE, { action: 'otp_request' }],
]);

const EVIL = 'https://evil.example';
// The Origins of TC-R1-35-01: none, null, another site, a similar host, the http scheme, another
// port.
const BAD_ORIGINS: (string | null)[] = [
  null,
  'null',
  EVIL,
  `${ORIGIN}.evil.example`,
  ORIGIN.replace('https:', 'http:'),
  `${ORIGIN}:8443`,
];

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean> };
}

// The routes of the Express router of the app that change data.
function changingRoutes(app: INestApplication): { method: string; path: string }[] {
  // The types of Express 5 do not name the field methods of a route.
  const express = (app as NestExpressApplication).getHttpAdapter().getInstance() as unknown as {
    router: { stack: RouteLayer[] };
  };
  return express.router.stack.flatMap(({ route }) =>
    route === undefined
      ? []
      : Object.entries(route.methods)
          .filter(([method, on]) => on && !['get', 'head', 'options'].includes(method))
          .map(([method]) => ({ method, path: route.path })),
  );
}

function send(
  app: CandidateApp,
  route: { method: string; path: string },
  origin: string | null,
): request.Test {
  const agent = request(app.server) as unknown as Record<string, (path: string) => request.Test>;
  const start = agent[route.method];
  if (start === undefined) throw new Error(`supertest has no method ${route.method}`);
  const call = start.call(agent, route.path).set('X-Forwarded-For', IPA);
  if (origin !== null) call.set('Origin', origin);
  return call.send(BODIES.get(route.path) ?? {});
}

// No state in Redis changed (no OTP, no limit, no bot-check counter) and the queue has no job.
async function expectNoWork(w: OtpApiWorld, before: string): Promise<void> {
  expect(await w.dump()).toBe(before);
  expect(await w.jobs()).toEqual([]);
}

// 1 answer of each status of the test case.
async function answers(w: OtpApiWorld): Promise<Map<number, request.Response>> {
  const app = await w.candidate();
  const list = [
    await app.post(CHALLENGE, { action: 'otp_request' }),
    await app.post(REQUEST, TARGET),
    await app.post(REQUEST, { ...TARGET, channel: 'fax' }),
    await send(app, { method: 'post', path: REQUEST }, EVIL),
    await request(app.server).get('/candidate/v1/otp/messages'),
  ];
  expect(list.map((res) => res.status)).toEqual([200, 202, 400, 403, 404]);
  return new Map(list.map((res) => [res.status, res]));
}

describe('the headers of the OTP service', () => {
  it('TC-R1-35-13 each answer has the security headers', async () => {
    for (const [status, { headers }] of await answers(world())) {
      const at = String(status);
      expect(headers['content-security-policy'], at).toContain("default-src 'self'");
      expect(headers['x-frame-options'], at).toMatch(/^(SAMEORIGIN|DENY)$/);
      expect(headers['x-content-type-options'], at).toBe('nosniff');
      expect(headers['strict-transport-security'], at).toMatch(/^max-age=[1-9][0-9]{6,}/);
      expect(headers, at).not.toHaveProperty('x-powered-by');
    }
  });

  // An answer of the verify holds a token, so no cache may keep an answer.
  it('TC-R1-35-13 (no-store) each answer has Cache-Control: no-store', async () => {
    const found = [...(await answers(world()))].map(([status, res]) => [
      status,
      res.headers['cache-control'],
    ]);
    expect(found).toEqual([200, 202, 400, 403, 404].map((status) => [status, 'no-store']));
  });
});

describe('hostile requests to the OTP service', () => {
  it('TC-R1-35-14 (Origin) each route that changes data refuses each other Origin', async () => {
    const w = world();
    const app = await w.candidate();
    const routes = changingRoutes(app.app);
    expect(routes.map((route) => route.path)).toEqual(expect.arrayContaining([...BODIES.keys()]));
    const before = await w.dump();
    for (const route of routes) {
      for (const origin of BAD_ORIGINS) {
        const res = await send(app, route, origin);
        expect(res.status, `${route.path} ${String(origin)}`).toBe(403);
        expectError(res, 403, 'forbidden');
        await expectNoWork(w, before);
      }
    }
    // The control: with the Origin of the portal the guard lets the same requests through.
    for (const route of routes) {
      expect((await send(app, route, ORIGIN)).status, route.path).not.toBe(403);
    }
    expect(await w.jobs()).toHaveLength(1);
  });

  it('TC-R1-35-14 (preflight) no answer lets another site read it', async () => {
    const w = world();
    const app = await w.candidate();
    const routes = changingRoutes(app.app);
    expect(routes.length).toBeGreaterThan(0);
    const before = await w.dump();
    const list: request.Response[] = [];
    for (const origin of [EVIL, ORIGIN]) {
      for (const { method, path } of routes) {
        list.push(
          await request(app.server)
            .options(path)
            .set('Origin', origin)
            .set('Access-Control-Request-Method', method.toUpperCase())
            .set('Access-Control-Request-Headers', 'content-type'),
        );
      }
    }
    list.push(await request(app.server).get('/health').set('Origin', EVIL));
    expect(list.at(-1)?.status).toBe(200);
    await expectNoWork(w, before);
    for (const route of routes) list.push(await send(app, route, EVIL));
    for (const res of list) {
      const names = Object.keys(res.headers);
      expect(names).toContain('x-request-id');
      expect(names.filter((name) => name.startsWith('access-control-allow-'))).toEqual([]);
    }
  });

  it('TC-R1-35-14 (input) a bad path, a cut body and SQL text as the client address', async () => {
    const w = world();
    const app = await w.candidate();
    const before = await w.dump();

    for (const path of ['/%E0%A4%A', `${REQUEST}/%`, '/candidate/v1/%ZZ']) {
      const res = await request(app.server).get(path);
      expect([400, 404], path).toContain(res.status);
      // The body has only the code and the request ID: no text of the fault.
      expectError(res, res.status, res.status === 400 ? 'bad_request' : 'not_found');
    }

    const good = JSON.stringify(TARGET);
    const cut = await request(app.server)
      .post(REQUEST)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send(good.slice(0, -5));
    expectError(cut, 400, 'bad_request');
    await expectNoWork(w, before);

    for (const address of ["203.0.113.7'; drop table notification_log; --", "' or 1=1 --"]) {
      for (const path of [REQUEST, VERIFY]) {
        const res = await app.post(path, BODIES.get(path), address);
        expectError(res, 400, 'bad_request');
        await expectNoWork(w, before);
      }
    }

    // The control: the whole body from a good address gives 1 code and 1 job.
    expect((await app.post(REQUEST, TARGET)).status).toBe(202);
    expect(await w.keys('otp:state:*')).toHaveLength(1);
    expect(await w.jobs()).toHaveLength(1);
  });
});
