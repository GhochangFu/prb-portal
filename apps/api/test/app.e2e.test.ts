import type { INestApplication } from '@nestjs/common';
import type { ApiGroup } from '@prb/config';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { GROUP_MODULES } from '../src/groups.js';
import { AdminOnlyTestModule, CandidateTestModule, calls } from './fixtures.js';
import { LogCapture, testConfig, UUID_V4, expectNotInText } from './helpers.js';

const urls = { postgresUrl: inject('postgresUrl'), redisUrl: inject('redisUrl') };

const open: INestApplication[] = [];

async function app(group: ApiGroup, logs = new LogCapture()) {
  const created = await createApp(testConfig(group, urls), {
    modules: group === 'candidate' ? [CandidateTestModule] : [],
    logStream: logs,
  });
  await created.init();
  open.push(created);
  return { server: created.getHttpServer() as Parameters<typeof request>[0], logs };
}

afterEach(async () => {
  await Promise.all(open.splice(0).map((a) => a.close()));
});

const OTHER: Record<ApiGroup, ApiGroup> = { candidate: 'admin', admin: 'candidate' };

// The Origin of the portal: a request of the candidate group that changes data needs it (R1-06).
const ORIGIN = 'https://portal.prb.example.test';

describe.each(['candidate', 'admin'] as const)('group %s', (group) => {
  it('TC-R1-01-14 health reports up', async () => {
    const { server } = await app(group);
    const res = await request(server).get('/health');
    expect(res.status).toBe(200);
    // R1-39: the candidate group reports the Redis of the queues too. The admin group adds no job.
    expect(res.body).toEqual({
      status: 'ok',
      group,
      checks:
        group === 'candidate'
          ? { postgres: 'up', redis: 'up', queueRedis: 'up' }
          : { postgres: 'up', redis: 'up' },
    });
  });

  it('TC-R1-01-18 serves only the routes of its own group', async () => {
    const { server } = await app(group);
    const other = await request(server).get(`/${OTHER[group]}/v1/meta`);
    expect(other.status).toBe(404);
    expect(Object.keys(other.body as object).sort()).toEqual(['error', 'requestId']);
    expect((other.body as { error: string }).error).toBe('not_found');
    expect((other.body as { requestId: string }).requestId).toMatch(UUID_V4);

    const own = await request(server).get(`/${group}/v1/meta`);
    expect(own.status).toBe(200);
    expect(own.body).toEqual({ group });

    const unknown = await request(server).get('/does-not-exist');
    expect(unknown.status).toBe(404);
    expect(Object.keys(unknown.body as object).sort()).toEqual(['error', 'requestId']);
    expect((unknown.body as { error: string }).error).toBe('not_found');
    expect((unknown.body as { requestId: string }).requestId).toMatch(UUID_V4);
    expect(unknown.text).not.toContain('Cannot GET');
  });
});

describe('modules of a group', () => {
  beforeAll(() => {
    GROUP_MODULES.admin.push(AdminOnlyTestModule);
  });
  afterAll(() => {
    GROUP_MODULES.admin.splice(GROUP_MODULES.admin.indexOf(AdminOnlyTestModule), 1);
  });

  it('TC-R1-01-19 a module in GROUP_MODULES.admin is served by the admin group only', async () => {
    const admin = await app('admin');
    expect((await request(admin.server).get('/admin/v1/test-only')).status).toBe(200);
    const candidate = await app('candidate');
    const res = await request(candidate.server).get('/admin/v1/test-only');
    expect(res.status).toBe(404);
    expect(Object.keys(res.body as object).sort()).toEqual(['error', 'requestId']);
    expect((res.body as { error: string }).error).toBe('not_found');
    expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
  });
});

describe('candidate app with test routes', () => {
  it('TC-R1-01-20 refuses a route without the public marker to a caller without a login', async () => {
    const { server } = await app('candidate');
    const before = calls.private;
    const res = await request(server).get('/candidate/v1/test-private');
    expect(res.status).toBe(401);
    expect(Object.keys(res.body as object).sort()).toEqual(['error', 'requestId']);
    expect((res.body as { error: string }).error).toBe('unauthorized');
    expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
    expect(calls.private).toBe(before);
  });

  it('TC-R1-01-21 an unknown error shows no detail', async () => {
    const { server, logs } = await app('candidate');
    const res = await request(server).get('/candidate/v1/test-error');
    expect(res.status).toBe(500);
    expect(Object.keys(res.body as object).sort()).toEqual(['error', 'requestId']);
    const body = res.body as { error: string; requestId: string };
    expect(body.error).toBe('internal_error');
    expect(body.requestId).toMatch(UUID_V4);
    expect(body.requestId).toBe(res.headers['x-request-id']);
    expect(res.text).not.toContain('p@ss');
    expect(res.text).not.toContain('Error');
    expect(res.text).not.toMatch(/\bat \S+/);
    const errorLines = logs.lines
      .map((l) => JSON.parse(l) as { level: number; requestId?: string })
      .filter((l) => l.level >= 50 && l.requestId === body.requestId);
    expect(errorLines).toHaveLength(1);
  });

  it('TC-R1-01-22 a body that is not JSON gives bad_request without detail', async () => {
    const { server } = await app('candidate');
    const res = await request(server)
      .post('/candidate/v1/test-echo')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{"name":');
    expect(res.status).toBe(400);
    expect(Object.keys(res.body as object).sort()).toEqual(['error', 'requestId']);
    expect((res.body as { error: string }).error).toBe('bad_request');
    expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
    expect(res.text).not.toContain('Unexpected');
    expect(res.text).not.toContain('JSON');
    expect(res.text).not.toContain('position');
  });

  it.each([{ name: 'Rahim', isAdmin: true }, { name: 42 }])(
    'TC-R1-01-23 rejects the body %j and does not run the handler',
    async (payload) => {
      const { server } = await app('candidate');
      const before = calls.echo;
      const res = await request(server)
        .post('/candidate/v1/test-echo')
        .set('Origin', ORIGIN)
        .send(payload);
      expect(res.status).toBe(400);
      expect(Object.keys(res.body as object).sort()).toEqual(['error', 'requestId']);
      expect((res.body as { error: string }).error).toBe('bad_request');
      expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
      expect(calls.echo).toBe(before);
    },
  );

  it.each(['রহিম শেখ', 'শেখ রহমান', 'Sk.  Rahaman '])(
    'TC-R1-01-24 keeps the text %j without change',
    async (name) => {
      const { server } = await app('candidate');
      const res = await request(server)
        .post('/candidate/v1/test-echo')
        .set('Origin', ORIGIN)
        .send({ name });
      expect(res.status).toBe(200);
      expect((res.body as { name: string }).name).toBe(name);
      expect(Buffer.from((res.body as { name: string }).name, 'utf8')).toEqual(
        Buffer.from(name, 'utf8'),
      );
      expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    },
  );

  it('TC-R1-01-25 sends the security headers on 200, 404 and 500 responses', async () => {
    const { server } = await app('candidate');
    const responses = await Promise.all([
      request(server).get('/health'),
      request(server).get('/does-not-exist'),
      request(server).get('/candidate/v1/test-error'),
    ]);
    expect(responses.map((r) => r.status)).toEqual([200, 404, 500]);
    for (const res of responses) {
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toBeTruthy();
    }
  });

  it('TC-R1-01-26 gives each of 2 parallel requests its own request ID', async () => {
    const { server } = await app('candidate');
    const [a, b] = await Promise.all([
      request(server).get('/health'),
      request(server).get('/health'),
    ]);
    const idA = a.headers['x-request-id'] as string;
    const idB = b.headers['x-request-id'] as string;
    expect(idA).toMatch(UUID_V4);
    expect(idB).toMatch(UUID_V4);
    expect(idA).not.toBe(idB);
  });

  it('TC-R1-01-27 does not use a request ID from the caller', async () => {
    const { server, logs } = await app('candidate');
    const res = await request(server).get('/health').set('x-request-id', 'abc; drop table x');
    expect(res.headers['x-request-id']).toMatch(UUID_V4);
    expect(res.headers['x-request-id']).not.toBe('abc; drop table x');
    expect(logs.lines.length).toBeGreaterThan(0);
    expect(logs.text).not.toContain('drop table');
  });

  it('TC-R1-01-28 removes secrets from the log, also in nested fields', async () => {
    const { server, logs } = await app('candidate');
    const res = await request(server)
      .post('/candidate/v1/test-log')
      .set('Origin', ORIGIN)
      .set('Authorization', 'Bearer tok-SECRET-1')
      .set('Cookie', 'sid=SECRET-2')
      .send({
        password: 'SECRET-3',
        otp: '482913',
        aadhaar: '999988887777',
        profile: { password: 'SECRET-4', aadhaar: '888877776666' },
        aadhaarNumber: '555544443333',
        mobileOtp: '771122',
        apiKey: 'SECRET-8',
        otpCode: '334455',
        headers: { 'x-api-key': 'SECRET-9', 'private-key': 'SECRET-10' },
        centralDatabaseUrl: 'postgres://u:SECRET-11@db/x',
        connectionString: 'postgres://u:SECRET-12@db/x',
        credentials: 'SECRET-13',
        slotPeriod: 'plain-value-1',
        rootPath: 'plain-value-2',
      });
    expect(res.status).toBe(201);
    for (const secret of [
      'tok-SECRET-1',
      'SECRET-2',
      'SECRET-3',
      '482913',
      '999988887777',
      'SECRET-4',
      '888877776666',
      '555544443333',
      '771122',
      'SECRET-8',
      '334455',
      'SECRET-9',
      'SECRET-10',
      'SECRET-11',
      'SECRET-12',
      'SECRET-13',
    ]) {
      expect(logs.text).not.toContain(secret);
    }
    // A key that only contains the letters o-t-p is not a secret.
    expect(logs.text).toContain('plain-value-1');
    expect(logs.text).toContain('plain-value-2');
    expect(logs.text).toContain('[Redacted]');
  });

  it('TC-R1-01-42 logs method, path and status of each request, without query or headers', async () => {
    const { server, logs } = await app('candidate');
    const res = await request(server)
      .get('/candidate/v1/meta?otp=123456')
      .set('Authorization', 'Bearer tok-SECRET-7');
    expect(res.status).toBe(200);
    const done = logs.lines
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((l) => l.msg === 'request completed');
    expect(done).toHaveLength(1);
    expect(done[0]?.req).toEqual({ method: 'GET', path: '/candidate/v1/meta' });
    expect(done[0]?.res).toEqual({ statusCode: 200 });
    expect(done[0]?.requestId).toBe(res.headers['x-request-id']);
    expectNotInText(logs.text, '123456');
    expect(logs.text).not.toContain('tok-SECRET-7');
  });

  it('TC-R1-01-43 removes secret fields of a thrown error from the log', async () => {
    const { server, logs } = await app('candidate');
    const res = await request(server).get('/candidate/v1/test-error-secret');
    expect(res.status).toBe(500);
    const errorLine = logs.lines
      .map((l) => JSON.parse(l) as { level: number; err?: { message?: string; stack?: string } })
      .find((l) => l.level >= 50);
    expect(errorLine?.err?.message).toBe('lookup failed');
    expect(errorLine?.err?.stack).toBeTruthy();
    expect(logs.text).not.toContain('SECRET-5');
    expect(logs.text).not.toContain('777766665555');
  });

  it('TC-R1-01-47 a server error with a 4xx status field gives 500 and one error log line', async () => {
    const { server, logs } = await app('candidate');
    const res = await request(server).get('/candidate/v1/test-error-status');
    expect(res.status).toBe(500);
    expect(Object.keys(res.body as object).sort()).toEqual(['error', 'requestId']);
    const body = res.body as { error: string; requestId: string };
    expect(body.error).toBe('internal_error');
    expect(body.requestId).toMatch(UUID_V4);
    const errorLines = logs.lines
      .map((l) => JSON.parse(l) as { level: number; requestId?: string })
      .filter((l) => l.level >= 50 && l.requestId === body.requestId);
    expect(errorLines).toHaveLength(1);
  });

  it('TC-R1-01-50 keeps a Date value in a log line', async () => {
    const { server, logs } = await app('candidate');
    expect((await request(server).get('/candidate/v1/test-log-date')).status).toBe(200);
    const line = logs.lines
      .map((l) => JSON.parse(l) as { msg?: string; at?: unknown })
      .find((l) => l.msg === 'test date');
    expect(line?.at).toBe('2026-01-02T03:04:05.000Z');
  });
});
