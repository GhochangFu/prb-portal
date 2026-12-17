// Owner decision O1: the OTP service apps/otp serves the 2 OTP routes. The 2 groups of apps/api
// have no OTP route. After R1-06 the candidate group reads the OTP settings (owner answer Q1), the
// admin group reads none.
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { ConfigError, type ApiGroup } from '@prb/config';
import { accountTestEnv, notifyTestEnv, adminTestEnv } from '@prb/testing';
import request from 'supertest';
import { afterEach, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import { LogCapture, UUID_V4, routesOf, testConfig } from './helpers.js';

const urls = { postgresUrl: inject('postgresUrl'), redisUrl: inject('redisUrl') };
const open: INestApplication[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((a) => a.close()));
});

async function start(group: ApiGroup): Promise<INestApplication> {
  const app = await createApp(testConfig(group, urls), { logStream: new LogCapture() });
  await app.init();
  open.push(app);
  return app;
}

const sms = { purpose: 'registration', channel: 'sms', recipient: '9876500001' };

describe('no OTP route in apps/api', () => {
  it('TC-R1-05-75 the admin group starts without an OTP setting, the candidate group reads them, and no OTP route', async () => {
    // The settings of R1-01 only: no OTP key. The candidate group needs the OTP settings.
    const candidateConfig = loadApiConfig({
      NODE_ENV: 'test',
      API_GROUP: 'candidate',
      PORT: '3000',
      CENTRAL_DATABASE_URL: urls.postgresUrl,
      REDIS_URL: urls.redisUrl,
      LOG_LEVEL: 'info',
      ...notifyTestEnv(),
      ...accountTestEnv(),
    });
    expect(candidateConfig.candidate?.otp.otpTtlSeconds).toBe(600);
    expect(() =>
      loadApiConfig({
        NODE_ENV: 'test',
        API_GROUP: 'candidate',
        PORT: '3000',
        CENTRAL_DATABASE_URL: urls.postgresUrl,
        REDIS_URL: urls.redisUrl,
        LOG_LEVEL: 'info',
      }),
    ).toThrow(ConfigError);
    const config = loadApiConfig({
      NODE_ENV: 'test',
      API_GROUP: 'admin',
      PORT: '3000',
      CENTRAL_DATABASE_URL: urls.postgresUrl,
      REDIS_URL: urls.redisUrl,
      LOG_LEVEL: 'info',
      ...adminTestEnv(),
    });
    expect(config.candidate).toBeNull();
    expect('otp' in config).toBe(false);
    const app = await createApp(config, { logStream: new LogCapture() });
    await app.init();
    open.push(app);
    const res = await request(app.getHttpServer() as Parameters<typeof request>[0])
      .post('/candidate/v1/otp/request')
      .send(sms);
    expect(res.status).toBe(404);
    expect(res.body).toStrictEqual({ error: 'not_found', requestId: res.headers['x-request-id'] });

    const pkg = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as Record<string, Record<string, string> | undefined>;
    expect(Object.keys(pkg.dependencies ?? {})).toContain('@prb/notify');
  });

  it('TC-R1-05-66 (API) the 2 groups have no route of the OTP service', async () => {
    const candidate = await start('candidate');
    const admin = await start('admin');
    // The candidate group (R1-06, owner answer Q1) has OTP routes only behind the login (contact
    // change, R1-22 edit) and for the password reset. It has no route of the OTP service.
    const candidateRoutes = routesOf(candidate);
    expect(candidateRoutes).toContain('GET /candidate/v1/meta');
    expect(candidateRoutes).toContain('GET /health');
    expect(candidateRoutes.filter((route) => route.includes('/candidate/v1/otp'))).toEqual([]);
    expect(
      candidateRoutes.filter(
        (route) =>
          /otp/i.test(route) &&
          !/^[A-Z]+ \/candidate\/v1\/(account\/contact-change|password-reset)\//.test(route) &&
          // R1-22: the OTP of the edit of a submitted application, behind the login.
          !/^[A-Z]+ \/candidate\/v1\/drives\/:driveCode\/application\/edit\/otp(\/verify)?$/.test(
            route,
          ),
      ),
    ).toEqual([]);
    // The admin group has no OTP route (its routes: TC-R1-07-56).
    expect(routesOf(admin).filter((route) => /\/otp(\/|$)/.test(route))).toEqual([]);
    for (const path of ['/candidate/v1/otp/request', '/candidate/v1/otp/verify']) {
      const res = await request(candidate.getHttpServer() as Parameters<typeof request>[0])
        .post(path)
        .send(path.endsWith('verify') ? { ...sms, code: '482913' } : sms);
      expect(res.status, path).toBe(404);
    }

    const body = { ...sms, code: '482913' };
    for (const app of [candidate, admin]) {
      const server = app.getHttpServer() as Parameters<typeof request>[0];
      const answers = [
        await request(server).post('/admin/v1/otp/request').send(sms),
        await request(server).post('/admin/v1/otp/verify').send(body),
        await request(server).post('/candidate/v1/otp/request').send(sms),
        await request(server).post('/candidate/v1/otp/verify').send(body),
        await request(server).get('/candidate/v1/otp/request'),
        await request(server).get('/candidate/v1/otp'),
        await request(server).get('/candidate/v1/otp/messages'),
        await request(server).get('/candidate/v1/notifications'),
        await request(server).get('/admin/v1/notifications'),
        await request(server).get('/admin/v1/otp'),
      ];
      for (const res of answers) {
        expect([401, 404]).toContain(res.status);
        expect(Object.keys(res.body as object)).toEqual(['error', 'requestId']);
        expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
      }
    }
  });
});
