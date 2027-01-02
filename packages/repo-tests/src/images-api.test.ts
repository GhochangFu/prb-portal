// TC-R1-01-37: the api image starts in the group of API_GROUP. Runs only when IMAGES has api
// (see vitest.images.config.ts). The image must be built first.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  accountTestEnv,
  notifyTestEnv,
  staffTestEnv,
  startPostgres,
  startRedis,
  type StartedService,
} from '@prb/testing';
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
    // The candidate group reads the OTP settings and the settings of the candidate accounts (R1-06);
    // the admin group reads none of them: it reads the settings of the staff accounts (R1-07). The
    // OTP routes are in the image otp (owner decision O1).
    const settings = { ...notifyTestEnv(), ...accountTestEnv(), ...staffTestEnv() };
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
      // TRUST_PROXY_HOPS has no default in production (R1-46): no proxy in this test.
      '-e',
      'TRUST_PROXY_HOPS=0',
      // FILES_SCAN has no default in production (R1-173). Only the admin group reads it.
      '-e',
      'FILES_SCAN=off',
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
      ...Object.entries(settings).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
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
