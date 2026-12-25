// The answers of the 2 API groups for a browser and for an attacker (R1-35, design 16): the
// security headers on each kind of answer, no CORS header, and no technical detail for a path or a
// body that cannot be read.
import type { INestApplication } from '@nestjs/common';
import type { ApiGroup } from '@prb/config';
import request from 'supertest';
import { afterEach, describe, expect, inject, it } from 'vitest';
import { CANDIDATE_BODY_LIMIT_BYTES, createApp } from '../src/app.factory.js';
import { LogCapture, UUID_V4, routesOf, testConfig } from './helpers.js';

const urls = { postgresUrl: inject('postgresUrl'), redisUrl: inject('redisUrl') };
const open: INestApplication[] = [];

const EVIL = 'https://evil.example';
// A percent code that is no UTF-8 text, and a percent sign with no code.
const BAD_CODES = ['%E0%A4%A', '%C3%28', '%ZZ'];
const HSTS_SECONDS = 31_536_000;
// More than the limit of the JSON parser of Nest (100 KB) and of the candidate group.
const LARGE_BODY_BYTES = 150_000;

const GROUPS: Record<ApiGroup, { origin: string; login: string; own: string; meta: string }> = {
  candidate: {
    origin: 'https://portal.prb.example.test',
    login: '/candidate/v1/session',
    own: '/candidate/v1/account',
    meta: '/candidate/v1/meta',
  },
  admin: {
    origin: 'https://console.prb.example.test',
    login: '/admin/v1/session',
    own: '/admin/v1/me',
    meta: '/admin/v1/meta',
  },
};

// change: runs before the start of the app (the control of TC-R1-35-06).
async function start(
  group: ApiGroup,
  change?: (app: INestApplication) => void,
): Promise<{ app: INestApplication; server: Parameters<typeof request>[0] }> {
  const app = await createApp(testConfig(group, urls), { logStream: new LogCapture() });
  open.push(app);
  change?.(app);
  await app.init();
  return { app, server: app.getHttpServer() as Parameters<typeof request>[0] };
}

afterEach(async () => {
  await Promise.all(open.splice(0).map((app) => app.close()));
});

// The names of the CORS headers that give a right to another site.
function corsHeadersOf(res: request.Response): string[] {
  return Object.keys(res.headers).filter((name) =>
    name.toLowerCase().startsWith('access-control-allow-'),
  );
}

// The directives of a CSP, by name.
function directivesOf(csp: unknown): Map<string, string> {
  const parts = String(csp)
    .split(';')
    .map((part) => part.trim());
  return new Map(
    parts.map((part) => {
      const [name = '', ...values] = part.split(/\s+/);
      return [name, values.join(' ')];
    }),
  );
}

// The body has only the code and the request ID: no path, no text of the parser, no stack.
function expectNoDetail(res: request.Response, label: string): void {
  expect([400, 404], `${label}: ${String(res.status)}`).toContain(res.status);
  expect(res.body, label).toStrictEqual({
    error: res.status === 400 ? 'bad_request' : 'not_found',
    requestId: expect.stringMatching(UUID_V4) as unknown,
  });
}

describe.each(['candidate', 'admin'] as const)('the answers of the group %s', (group) => {
  const { origin, login, own, meta } = GROUPS[group];

  it('TC-R1-35-05 each kind of answer has the security headers', async () => {
    const { server } = await start(group);
    const large = { login: 'a'.repeat(LARGE_BODY_BYTES) };
    expect(LARGE_BODY_BYTES).toBeGreaterThan(CANDIDATE_BODY_LIMIT_BYTES);
    const answers: [number, request.Response][] = [
      [200, await request(server).get(meta)],
      [400, await request(server).post(login).set('Origin', origin).send({})],
      [401, await request(server).get(own)],
      [404, await request(server).get('/does-not-exist')],
      [413, await request(server).post(login).set('Origin', origin).send(large)],
    ];
    for (const [status, res] of answers) {
      const label = String(status);
      expect(res.status).toBe(status);
      const csp = directivesOf(res.headers['content-security-policy']);
      expect(csp.get('default-src'), label).toBe("'self'");
      expect(csp.get('script-src'), label).toBe("'self'");
      expect(csp.get('object-src'), label).toBe("'none'");
      expect(csp.get('frame-ancestors'), label).toMatch(/^'(self|none)'$/);
      expect(res.headers['x-frame-options'], label).toMatch(/^(SAMEORIGIN|DENY)$/);
      expect(res.headers['x-content-type-options'], label).toBe('nosniff');
      const hsts = /^max-age=([0-9]+); includeSubDomains/.exec(
        res.headers['strict-transport-security'] ?? '',
      );
      expect(Number(hsts?.[1]), label).toBeGreaterThanOrEqual(HSTS_SECONDS);
      expect(res.headers['x-powered-by'], label).toBeUndefined();
    }
  });

  it('TC-R1-35-06 no answer gives a right to another site (CORS)', async () => {
    // A preflight of each path, and a read of a public route and of a route with a login.
    const answersOf = async (
      app: INestApplication,
      server: Parameters<typeof request>[0],
    ): Promise<request.Response[]> => {
      const paths = [...new Set(routesOf(app).map((route) => route.split(' ')[1] ?? ''))];
      expect(paths).toContain(login);
      const answers: request.Response[] = [];
      for (const path of paths) {
        answers.push(
          await request(server)
            .options(path.replace(/:[A-Za-z0-9_]+/g, 'a1'))
            .set('Origin', EVIL)
            .set('Access-Control-Request-Method', 'POST')
            .set('Access-Control-Request-Headers', 'content-type'),
        );
      }
      const read = await request(server).get(meta).set('Origin', EVIL);
      expect(read.status).toBe(200);
      const refused = await request(server).get(own).set('Origin', EVIL);
      expect(refused.status).toBe(401);
      return [...answers, read, refused];
    };

    const { app, server } = await start(group);
    for (const res of await answersOf(app, server)) expect(corsHeadersOf(res)).toEqual([]);

    // Control: the same requests see the headers of an app with CORS on.
    const other = await start(group, (made) => {
      made.enableCors({ origin: EVIL });
    });
    for (const res of await answersOf(other.app, other.server)) {
      expect(corsHeadersOf(res)).toContain('access-control-allow-origin');
    }
  });

  it('TC-R1-35-07 a path that cannot be decoded gives no detail', async () => {
    const { app, server } = await start(group);
    // Each route with a path parameter: the router decodes the value.
    const routes = routesOf(app).filter((route) => route.includes('/:'));
    expect(routes.length).toBeGreaterThan(0);
    for (const bad of BAD_CODES) {
      expectNoDetail(await request(server).get(`/${group}/v1/${bad}`), bad);
      for (const route of routes) {
        const [method = '', pattern = ''] = route.split(' ');
        const path = pattern.replace(/:[A-Za-z0-9_]+/g, bad);
        const call = method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
        const res = await request(server)[call](path).set('Origin', origin);
        expect(res.status, `${route} with ${bad}`).toBe(400);
        expectNoDetail(res, `${route} with ${bad}`);
      }
    }
  });

  it('TC-R1-35-07 a JSON body that ends too early gives no detail', async () => {
    const { server } = await start(group);
    for (const text of ['{"login":', '{"login":"a', '[', '{"login":"a"']) {
      const res = await request(server)
        .post(login)
        .set('Origin', origin)
        .set('Content-Type', 'application/json')
        .send(text);
      expect(res.status, text).toBe(400);
      expectNoDetail(res, text);
    }
  });
});
