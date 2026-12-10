// The built entry file of the OTP service (dist/main.js) as a process (TC-R1-05-73 (d)). The test
// measures how long the process takes to stop, so it runs in the timing run, alone, after the
// parallel run of all packages (TC-R1-01-51).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { accountTestEnv, notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';

const mainJs = fileURLToPath(new URL('../../dist/main.js', import.meta.url));

describe('main.js', () => {
  it('TC-R1-05-73 (d) main.js stops with exit code 1 and writes only the names', async () => {
    const child = spawn(process.execPath, [mainJs], {
      env: { PATH: process.env.PATH },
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
    expect(stdout).toBe('');
    expect(stderr).toBe(
      'Invalid or missing settings: NODE_ENV, OTP_PORT, REDIS_URL, OTP_DIRECTORY_DATABASE_URL, LOG_LEVEL, PORTAL_ORIGIN, OTP_HMAC_KEY, NOTIFY_JOB_KEY, BOT_CHECK_ADAPTER\n',
    );
  });

  it('TC-R1-06-03 (main) main.js stops with exit code 1 and writes only the names', async () => {
    // All settings but OTP_DIRECTORY_DATABASE_URL.
    const child = spawn(process.execPath, [mainJs], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        OTP_PORT: '39125',
        REDIS_URL: 'redis://localhost:6379',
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
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toBe('Invalid or missing settings: OTP_DIRECTORY_DATABASE_URL\n');
  });

  it('TC-R1-39-15 (otp) main.js stops on a bad REDIS_QUEUE_URL', async () => {
    const child = spawn(process.execPath, [mainJs], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        OTP_PORT: '39126',
        REDIS_URL: 'redis://localhost:6379',
        REDIS_QUEUE_URL: 'ftp://:queue-pw-4471@queue-redis:6380',
        OTP_DIRECTORY_DATABASE_URL: 'postgres://prb_otp_dir@127.0.0.1:1/prb_central',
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

  it('TC-R1-40-11 (otp) main.js stops on a bad endpoint', async () => {
    const child = spawn(process.execPath, [mainJs], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        OTP_PORT: '39127',
        REDIS_URL: 'redis://localhost:6379',
        OTP_DIRECTORY_DATABASE_URL: 'postgres://prb_otp_dir@127.0.0.1:1/prb_central',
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
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    clearTimeout(timer);
    expect(code).toBe(1);
    expect(stderr).toBe('Invalid or missing settings: OTEL_EXPORTER_OTLP_ENDPOINT\n');
    expect(stdout).toBe('');
    for (const secret of ['otel-pw-5531', 'otel-collector']) {
      expect(stderr + stdout).not.toContain(secret);
    }
  });
});
