// TC-R1-01-37: the api image starts in the group of API_GROUP. Runs only when IMAGES has api
// (see vitest.images.config.ts). The image must be built first.
import { execFileSync, spawnSync } from 'node:child_process';
import { notifyTestEnv, startPostgres, startRedis, type StartedService } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { image } from './images.js';

describe('api image', () => {
  let postgres: StartedService;
  let redis: StartedService;

  beforeAll(async () => {
    [postgres, redis] = await Promise.all([startPostgres(), startRedis()]);
  });

  afterAll(async () => {
    await Promise.all([postgres.stop(), redis.stop()]);
  });

  async function get(port: number, path: string): Promise<Response> {
    const end = Date.now() + 30_000;
    for (;;) {
      try {
        return await fetch(`http://127.0.0.1:${String(port)}${path}`);
      } catch (e) {
        if (Date.now() > end) throw e;
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }

  it.each([
    ['admin', 'candidate', 3201],
    ['candidate', 'admin', 3202],
  ] as const)('TC-R1-01-37 group %s serves its routes only', async (group, other, port) => {
    const name = `prb-api-test-${group}`;
    // The candidate group has the OTP routes (R1-05): it needs the 2 keys, made at run time. The
    // admin group reads no OTP key.
    const keys = notifyTestEnv();
    const otpKeys =
      group === 'candidate'
        ? ['-e', `OTP_HMAC_KEY=${keys.OTP_HMAC_KEY}`, '-e', `NOTIFY_JOB_KEY=${keys.NOTIFY_JOB_KEY}`]
        : [];
    execFileSync('docker', [
      'run',
      '--detach',
      '--rm',
      '--name',
      name,
      '--network',
      'host',
      '-e',
      'NODE_ENV=production',
      '-e',
      `API_GROUP=${group}`,
      '-e',
      `PORT=${String(port)}`,
      '-e',
      'LOG_LEVEL=warn',
      '-e',
      `CENTRAL_DATABASE_URL=${postgres.url}`,
      '-e',
      `REDIS_URL=${redis.url}`,
      ...otpKeys,
      image('api'),
    ]);
    try {
      const own = await get(port, `/${group}/v1/meta`);
      expect(own.status).toBe(200);
      expect(await own.json()).toEqual({ group });
      expect((await get(port, `/${other}/v1/meta`)).status).toBe(404);
    } finally {
      spawnSync('docker', ['stop', name]);
    }
  });
});
