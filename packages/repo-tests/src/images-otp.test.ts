// TC-R1-05-77: the otp image (owner decision O1) starts with Redis only and serves the 2 OTP
// routes and the health route. Runs only when IMAGES has otp (see vitest.images.config.ts). The
// image must be built first.
import { execFileSync, spawnSync } from 'node:child_process';
import { accountTestEnv, notifyTestEnv, startRedis, type StartedService } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { image } from './images.js';

const PORT = 3203;
const NAME = 'prb-otp-test';

describe('otp image', () => {
  let redis: StartedService;

  beforeAll(async () => {
    redis = await startRedis();
  });

  afterAll(async () => {
    await redis.stop();
  });

  async function call(path: string, init?: RequestInit): Promise<Response> {
    const end = Date.now() + 30_000;
    for (;;) {
      try {
        return await fetch(`http://127.0.0.1:${String(PORT)}${path}`, init);
      } catch (e) {
        if (Date.now() > end) throw e;
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }

  it('TC-R1-05-77 starts without PostgreSQL and serves the health and the OTP routes', async () => {
    // The keys are made at run time. The URL of the directory is for a port with no server: the
    // pool connects at the first read, and a registration does not read the directory.
    const account = accountTestEnv();
    const keys = notifyTestEnv();
    execFileSync('docker', [
      'run',
      '--detach',
      '--rm',
      '--name',
      NAME,
      '--network',
      'host',
      '-e',
      'NODE_ENV=production',
      // TRUST_PROXY_HOPS has no default in production (R1-46): no proxy in this test.
      '-e',
      'TRUST_PROXY_HOPS=0',
      '-e',
      `OTP_PORT=${String(PORT)}`,
      '-e',
      'LOG_LEVEL=warn',
      '-e',
      `REDIS_URL=${redis.url}`,
      '-e',
      `OTP_HMAC_KEY=${keys.OTP_HMAC_KEY}`,
      '-e',
      `NOTIFY_JOB_KEY=${keys.NOTIFY_JOB_KEY}`,
      '-e',
      'OTP_DIRECTORY_DATABASE_URL=postgres://prb_otp_dir@127.0.0.1:1/prb_central',
      ...Object.entries(account).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
      image('otp'),
    ]);
    try {
      const health = await call('/health');
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({
        status: 'ok',
        service: 'otp',
        checks: { redis: 'up', queueRedis: 'up' },
      });
      const res = await call('/candidate/v1/otp/request', {
        method: 'POST',
        // A request that changes data needs the Origin of the portal (owner review 2 I2).
        headers: { 'content-type': 'application/json', origin: account.PORTAL_ORIGIN },
        body: JSON.stringify({ purpose: 'registration', channel: 'sms', recipient: '9876500001' }),
      });
      expect(res.status).toBe(202);
      expect((await call('/candidate/v1/meta')).status).toBe(404);
    } finally {
      spawnSync('docker', ['stop', NAME]);
    }
  });
});
