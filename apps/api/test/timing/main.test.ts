// The test measures how long the process takes to stop, so it runs in the timing run, alone,
// after the parallel run of all packages (TC-R1-01-51).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { accountTestEnv, notifyTestEnv, adminTestEnv, testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';

// Made at run time (no password text in the repository).
const DB_PASSWORD = testPassword('app');
const mainJs = fileURLToPath(new URL('../../dist/main.js', import.meta.url));

describe('main.js', () => {
  it('TC-R1-01-29 stops with exit code 1 on a bad setting and does not show a secret', async () => {
    const child = spawn(process.execPath, [mainJs], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        API_GROUP: 'public',
        PORT: '39123',
        CENTRAL_DATABASE_URL: `postgres://prb_app:${DB_PASSWORD}@localhost:5432/prb_central`,
        REDIS_URL: 'redis://localhost:6379',
        LOG_LEVEL: 'info',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    const started = Date.now();
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    expect(code).toBe(1);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(stderr).toContain('API_GROUP');
    expect(stderr + stdout).not.toContain(DB_PASSWORD);
  });

  it('TC-R1-06-03 (main) main.js stops with exit code 1 and writes only the names', async () => {
    const env = accountTestEnv();
    const child = spawn(process.execPath, [mainJs], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        API_GROUP: 'candidate',
        PORT: '39124',
        CENTRAL_DATABASE_URL: `postgres://prb_app:${DB_PASSWORD}@localhost:5432/prb_central`,
        REDIS_URL: 'redis://localhost:6379',
        LOG_LEVEL: 'info',
        ...notifyTestEnv(),
        ...env,
        // 31 characters: 1 less than the lowest length.
        SESSION_HMAC_KEY: env.SESSION_HMAC_KEY.slice(0, 31),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toBe('Invalid or missing settings: SESSION_HMAC_KEY\n');
  });

  it('TC-R1-12-02 (m) main.js of the candidate group does not start with no key in production', async () => {
    const env: Record<string, string> = { ...accountTestEnv() };
    const keys = env.AADHAAR_ENC_KEYS ?? '';
    delete env.AADHAAR_ENC_KEYS;
    const child = spawn(process.execPath, [mainJs], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'production',
        TRUST_PROXY_HOPS: '2',
        API_GROUP: 'candidate',
        PORT: '39125',
        CENTRAL_DATABASE_URL: `postgres://prb_app:${DB_PASSWORD}@localhost:5432/prb_central`,
        REDIS_URL: 'redis://localhost:6379',
        LOG_LEVEL: 'info',
        ...notifyTestEnv(),
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    // A process that starts is stopped after 10 s: the test then fails, and no process stays.
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    clearTimeout(timer);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toBe('Invalid or missing settings: AADHAAR_ENC_KEYS\n');
    expect(keys).not.toBe('');
    for (const item of keys.split(',')) {
      const key = item.slice(item.indexOf(':') + 1);
      for (let at = 0; at + 8 <= key.length; at += 1) {
        expect(stderr + stdout).not.toContain(key.slice(at, at + 8));
      }
    }
  });

  it('TC-R1-07-02 (main) main.js stops with exit code 1 and writes only the name', async () => {
    const env = adminTestEnv();
    // 31 characters: 1 less than the lowest length.
    const short = env.STAFF_SESSION_HMAC_KEY.slice(0, 31);
    const child = spawn(process.execPath, [mainJs], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        API_GROUP: 'admin',
        PORT: '39125',
        CENTRAL_DATABASE_URL: `postgres://prb_admin:${DB_PASSWORD}@localhost:5432/prb_central`,
        REDIS_URL: 'redis://localhost:6379',
        LOG_LEVEL: 'info',
        ...env,
        STAFF_SESSION_HMAC_KEY: short,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toBe('Invalid or missing settings: STAFF_SESSION_HMAC_KEY\n');
    expect(stderr).not.toContain(short);
  });

  it('TC-R1-39-15 (api) main.js stops on a bad REDIS_QUEUE_URL', async () => {
    const child = spawn(process.execPath, [mainJs], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        API_GROUP: 'candidate',
        PORT: '39126',
        CENTRAL_DATABASE_URL: `postgres://prb_app:${DB_PASSWORD}@localhost:5432/prb_central`,
        REDIS_URL: 'redis://localhost:6379',
        REDIS_QUEUE_URL: 'ftp://:queue-pw-4471@queue-redis:6380',
        LOG_LEVEL: 'info',
        ...notifyTestEnv(),
        ...accountTestEnv(),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    // A process that starts is stopped after 10 s: the test then fails, and no process stays.
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    clearTimeout(timer);
    expect(code).toBe(1);
    expect(stderr).toBe('Invalid or missing settings: REDIS_QUEUE_URL\n');
    expect(stdout).toBe('');
    for (const secret of ['queue-pw-4471', 'queue-redis']) {
      expect(stderr + stdout).not.toContain(secret);
    }
  });

  it('TC-R1-40-11 (api) main.js stops on a bad endpoint', async () => {
    const child = spawn(process.execPath, [mainJs], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        API_GROUP: 'candidate',
        PORT: '39127',
        CENTRAL_DATABASE_URL: `postgres://prb_app:${DB_PASSWORD}@localhost:5432/prb_central`,
        REDIS_URL: 'redis://localhost:6379',
        LOG_LEVEL: 'info',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'ftp://user:otel-pw-5531@otel-collector:4318',
        ...notifyTestEnv(),
        ...accountTestEnv(),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    // A process that starts is stopped after 10 s: the test then fails, and no process stays.
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    clearTimeout(timer);
    expect(code).toBe(1);
    expect(stderr).toBe('Invalid or missing settings: OTEL_EXPORTER_OTLP_ENDPOINT\n');
    expect(stdout).toBe('');
    for (const secret of ['otel-pw-5531', 'otel-collector', DB_PASSWORD]) {
      expect(stderr + stdout).not.toContain(secret);
    }
  });
});
