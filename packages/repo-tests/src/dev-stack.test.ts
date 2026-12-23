// TC-R1-01-38: the local development stack starts, and the API answers with it. TC-R1-05-78: the
// OTP service apps/otp also starts with it (lead change L8: the apps are not in the compose file).
// Needs Docker with Compose. Run: pnpm --filter @prb/repo-tests test:dev-stack
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { Redis } from 'ioredis';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const composeFile = `${repoRoot}infra/dev/docker-compose.yml`;
// R1-12: .env.example has the 2 Aadhaar key settings only in comment lines. The test adds them, with
// a key made at run time (README "Getting started", step 2).
const env: Record<string, string | undefined> = {
  ...parseEnv(readFileSync(`${repoRoot}.env.example`, 'utf8')),
  AADHAAR_ENC_KEYS: `k1:${randomBytes(32).toString('base64')}`,
  AADHAAR_ENC_ACTIVE_KEY_ID: 'k1',
};
const apps: ChildProcess[] = [];

// The dev stack publishes its ports on this address only (TC-R1-01-39).
const local = (port: number, path: string) => `http://127.0.0.1:${String(port)}${path}`;

function compose(...args: string[]) {
  execFileSync('docker', ['compose', '-f', composeFile, '-p', 'prb-dev-test', ...args], {
    stdio: 'inherit',
  });
}

beforeAll(() => {
  compose('pull', '--quiet');
}, 600_000);

afterAll(() => {
  for (const app of apps) if (app.pid !== undefined) process.kill(-app.pid, 'SIGTERM');
  compose('down', '--volumes');
}, 120_000);

// Starts `pnpm --filter <app> dev` with the values of .env.example, in a process group of its own.
function startApp(app: string): void {
  apps.push(
    spawn('pnpm', ['--filter', app, 'dev'], {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      detached: true,
      stdio: 'inherit',
    }),
  );
}

async function waitForHealth(url: string, ms: number): Promise<Response> {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await fetch(url);
    } catch (e) {
      if (Date.now() > end) throw e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

describe('dev stack', () => {
  it('TC-R1-01-38 TC-R1-05-78 starts PostgreSQL, Redis, S3 storage and Mailpit, and the API and the OTP service are healthy', async () => {
    const started = Date.now();
    compose('up', '--detach', '--wait', '--wait-timeout', '60');
    expect(Date.now() - started).toBeLessThan(65_000);

    // The roles and the databases come from @prb/db, not from a file of the stack.
    const run = (...args: string[]) => {
      execFileSync('pnpm', ['--filter', '@prb/db', ...args], {
        cwd: repoRoot,
        env: { ...process.env, ...env },
        stdio: 'inherit',
      });
    };
    run('cli', 'bootstrap');
    run('migrate');
    run('cli', 'create-drive', 'dev');
    run('migrate'); // a second run changes nothing and ends with exit code 0

    const client = new pg.Client({ connectionString: env.CENTRAL_DATABASE_URL });
    await client.connect();
    try {
      const version = await client.query<{ server_version_num: string }>('show server_version_num');
      const num = Number(version.rows[0]?.server_version_num);
      expect(num).toBeGreaterThanOrEqual(160000);
      expect(num).toBeLessThanOrEqual(169999);
      const dbs = await client.query<{ datname: string }>('select datname from pg_database');
      expect(dbs.rows.map((r) => r.datname)).toEqual(
        expect.arrayContaining(['prb_central', 'prb_drive_dev']),
      );
      const user = await client.query<{ current_user: string }>('select current_user');
      expect(user.rows[0]?.current_user).toBe('prb_app');
      // R1-117: bootstrap made the login of the admin group too.
      const admin = await client.query<{ member: boolean }>(
        "select pg_has_role('prb_admin', 'prb_app', 'USAGE') as member",
      );
      expect(admin.rows).toEqual([{ member: true }]);
      const drive = await client.query<{ state: string }>(
        "select state from drive_database where drive_code = 'dev'",
      );
      expect(drive.rows[0]?.state).toBe('ready');
    } finally {
      await client.end();
    }

    const redis = new Redis(env.REDIS_URL ?? '');
    try {
      expect(await redis.ping()).toBe('PONG');
    } finally {
      redis.disconnect();
    }

    const bucket = await fetch(local(9000, '/prb-dev'), { method: 'HEAD' });
    expect(bucket.status).toBe(200);
    // R1-15 (L8): the browser of the portal can put a file in prb-dev; another origin cannot.
    const preflight = (origin: string) =>
      fetch(local(9000, '/prb-dev/files/dev-check'), {
        method: 'OPTIONS',
        headers: {
          origin,
          'access-control-request-method': 'PUT',
          'access-control-request-headers': 'content-type,x-amz-checksum-sha256',
        },
      });
    const portal = await preflight('http://localhost:3101');
    expect(portal.headers.get('access-control-allow-origin')).toBe('http://localhost:3101');
    const other = await preflight('http://other.example.test');
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
    const mail = await fetch(local(8025, '/api/v1/messages'));
    expect(mail.status).toBe(200);

    startApp('api');
    const res = await waitForHealth(local(Number(env.PORT), '/health'), 60_000);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; group: string };
    expect(body.status).toBe('ok');
    expect(body.group).toBe('candidate');

    startApp('otp');
    const otp = await waitForHealth(local(Number(env.OTP_PORT), '/health'), 60_000);
    expect(otp.status).toBe(200);
    expect(await otp.json()).toEqual({
      status: 'ok',
      service: 'otp',
      checks: { redis: 'up', queueRedis: 'up' },
    });
  }, 300_000);
});
