// The route list of the 2 groups and the values of the caller that the OTP routes do not trust
// (R1-05; design 16; legacy problems 2, 5 and 8).
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { LogCapture, UUID_V4, testConfig } from './helpers.js';
import {
  REQUEST,
  VERIFY,
  expectAccepted,
  expectError,
  expectLimited,
  useOtpApiWorld,
} from './otp-world.js';
import type { Server } from './otp-world.js';

const world = useOtpApiWorld({ postgres: true });

const sms = (recipient: string, purpose = 'registration') => ({
  purpose,
  channel: 'sms',
  recipient,
});

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean> };
}

// The routes of the Express router of the app, as "METHOD /path", sorted.
function routesOf(app: INestApplication): string[] {
  // The types of Express 5 do not name the field methods of a route.
  const express = (app as NestExpressApplication).getHttpAdapter().getInstance() as unknown as {
    router: { stack: RouteLayer[] };
  };
  const routes: string[] = [];
  for (const layer of express.router.stack) {
    if (layer.route === undefined) continue;
    for (const [method, on] of Object.entries(layer.route.methods)) {
      if (on) routes.push(`${method.toUpperCase()} ${layer.route.path}`);
    }
  }
  return routes.sort();
}

describe('the OTP routes', () => {
  it('TC-R1-05-66 no route shows an OTP, a message or a log row, and the admin group has no OTP route', async () => {
    const w = world();
    await w.startW();
    const candidate = await w.candidate();
    const admin = await createApp(
      testConfig('admin', { postgresUrl: inject('postgresUrl'), redisUrl: w.own.url }),
      { logStream: new LogCapture() },
    );
    await admin.init();
    try {
      expect(routesOf(candidate.app)).toEqual([
        'GET /candidate/v1/meta',
        'GET /health',
        'POST /candidate/v1/otp/request',
        'POST /candidate/v1/otp/verify',
      ]);
      expect(routesOf(admin)).toEqual(['GET /admin/v1/meta', 'GET /health']);

      // 1 OTP state in Redis, 1 message in FS and 1 in FE.
      expectAccepted(await candidate.post(REQUEST, sms('9876500001')));
      expectAccepted(
        await candidate.post(REQUEST, {
          purpose: 'registration',
          channel: 'email',
          recipient: 'known@example.test',
        }),
      );
      await w.idle();
      expect(w.fs.sent).toHaveLength(1);
      expect(w.fe.sent).toHaveLength(1);
      expect(await w.keys('otp:state:*')).toHaveLength(2);
      const code = w.codeOf(await w.jobOf('9876500001'));
      const adminServer = admin.getHttpServer() as Server;
      const body = { ...sms('9876500001'), code };

      const answers = [
        await request(adminServer).post('/admin/v1/otp/request').send(sms('9876500001')),
        await request(adminServer).post('/admin/v1/otp/verify').send(body),
        await request(candidate.server).get('/candidate/v1/otp/request'),
        await request(candidate.server).get('/candidate/v1/otp'),
        await request(candidate.server).get('/candidate/v1/otp/messages'),
        await request(candidate.server).get('/candidate/v1/notifications'),
        await request(adminServer).get('/admin/v1/notifications'),
        await request(adminServer).get('/admin/v1/otp'),
      ];
      for (const res of answers) {
        expect([401, 404]).toContain(res.status);
        expect(Object.keys(res.body as object)).toEqual(['error', 'requestId']);
        for (const text of [code, '98765', 'known@', ' is your OTP']) {
          expect(res.text).not.toContain(text);
        }
      }
    } finally {
      await admin.close();
    }
  });

  // The test case has the IP limit 30 (before owner decision O12): the test sets it.
  it('TC-R1-05-67 the routes trust only X-Forwarded-For with TRUST_PROXY_HOPS, and no request ID of the caller', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '30' });
    const app = await w.candidate({ trustProxyHops: 1 });
    const answers: request.Response[] = [];
    for (let n = 1; n <= 31; n += 1) {
      const other = `198.51.100.${String(n)}`;
      const call = request(app.server)
        .post(REQUEST)
        .set('X-Forwarded-For', '203.0.113.7')
        .set(n % 2 === 0 ? 'X-Real-IP' : 'Forwarded', n % 2 === 0 ? other : `for=${other}`);
      answers.push(await call.send(sms(String(9876530000 + n))));
    }
    for (const res of answers.slice(0, 30)) expectAccepted(res);
    expectLimited(answers[30] as request.Response, 600);

    const res = await request(app.server)
      .post(REQUEST)
      .set('X-Forwarded-For', '203.0.113.8')
      .set('X-Request-Id', 'req-attack')
      .send(sms('9876530100'));
    expectAccepted(res);
    expect(res.headers['x-request-id']).toMatch(UUID_V4);

    expectError(
      await app.post(
        VERIFY,
        { ...sms('9876530100', 'contact_change'), code: '000001' },
        '203.0.113.8',
      ),
      400,
      'bad_request',
    );
    expectError(
      await app.post(REQUEST, sms('9876530101', 'contact_change'), '203.0.113.8'),
      400,
      'bad_request',
    );
  });
});
