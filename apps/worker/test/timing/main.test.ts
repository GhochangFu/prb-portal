// The test measures how long the process takes to stop, so it runs in the timing run, alone,
// after the parallel run of all packages (TC-R1-01-51).
// Tests of the built entry file (dist/main.js) as a process.
import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { notifyTestEnv, startRedis, testPassword, type StartedService } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { QUEUES } from '../../src/queues.js';

// Made at run time (no password text in the repository).
const DB_PASSWORD = testPassword('app');
const mainJs = fileURLToPath(new URL('../../dist/main.js', import.meta.url));

let redis: StartedService;

beforeAll(async () => {
  redis = await startRedis();
});

afterAll(async () => {
  await redis.stop();
});

function run(env: Record<string, string>) {
  const child = spawn(process.execPath, [mainJs], {
    env: { PATH: process.env.PATH ?? '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = { stdout: '', stderr: '' };
  child.stdout.on('data', (d: Buffer) => (output.stdout += d.toString()));
  child.stderr.on('data', (d: Buffer) => (output.stderr += d.toString()));
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    child.on('exit', (code, signal) => {
      resolve({ code, signal });
    }),
  );
  return { child, output, exited };
}

function base(redisUrl: string): Record<string, string> {
  return {
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: `postgres://prb_app:${DB_PASSWORD}@localhost:5432/prb_central`,
    REDIS_URL: redisUrl,
    LOG_LEVEL: 'info',
    // Fake audit settings: main.js starts the audit and summary schedules. Their first jobs fail
    // (no database answers); the worker goes on.
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
    AUDIT_RETENTION_DAYS: '3650',
    // The notify settings (R1-05): the fake SMS adapter and the memory email adapter.
    ...notifyTestEnv(),
  };
}

describe('worker main.js', () => {
  it('TC-R1-01-48 stops with exit code 1 on a bad setting, and on SIGTERM after a job with exit code 0', async () => {
    const bad = run({ ...base(redis.url), REDIS_URL: 'http://localhost:6379' });
    const started = Date.now();
    const badExit = await bad.exited;
    expect(badExit.code).toBe(1);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(bad.output.stderr).toContain('REDIS_URL');
    // Only the message of the settings error: no stack trace, no other error.
    expect(bad.output.stderr).not.toMatch(/\bat \S+/);
    expect(bad.output.stderr).not.toContain('TypeError');
    expect(bad.output.stderr + bad.output.stdout).not.toContain(DB_PASSWORD);

    const good = run(base(redis.url));
    let child: ChildProcess | undefined = good.child;
    const queue = new Queue(QUEUES.system, { connection: { url: redis.url } });
    const events = new QueueEvents(QUEUES.system, { connection: { url: redis.url } });
    try {
      await events.waitUntilReady();
      const job = await queue.add('system.ping', {}, { jobId: `main-${randomUUID()}` });
      expect(await job.waitUntilFinished(events, 20_000)).toEqual({ pong: true });
      const stopped = Date.now();
      good.child.kill('SIGTERM');
      const goodExit = await good.exited;
      child = undefined;
      expect(goodExit).toEqual({ code: 0, signal: null });
      expect(Date.now() - stopped).toBeLessThan(10_000);
      expect(good.output.stderr + good.output.stdout).not.toContain(DB_PASSWORD);
    } finally {
      child?.kill('SIGKILL');
      await events.close();
      await queue.close();
    }
  });

  it('TC-R1-39-15 (worker) main.js stops on a bad REDIS_QUEUE_URL', async () => {
    const bad = run({
      ...base(redis.url),
      REDIS_QUEUE_URL: 'ftp://:queue-pw-4471@queue-redis:6380',
    });
    // A process that starts is stopped after 10 s: the test then fails, and no process stays.
    const timer = setTimeout(() => bad.child.kill('SIGKILL'), 10_000);
    const exit = await bad.exited;
    clearTimeout(timer);
    expect(exit.code).toBe(1);
    expect(bad.output.stderr).toBe('Invalid or missing settings: REDIS_QUEUE_URL\n');
    expect(bad.output.stdout).toBe('');
    for (const secret of ['queue-pw-4471', 'queue-redis']) {
      expect(bad.output.stderr + bad.output.stdout).not.toContain(secret);
    }
  });

  it('TC-R1-39-42 a password in REDIS_QUEUE_URL is not in an output', async () => {
    // Made at run time (no password text in the repository).
    const password = testPassword('queue-pw');
    const started = run({
      ...base(redis.url),
      REDIS_QUEUE_URL: `redis://:${password}@127.0.0.1:1`,
    });
    await new Promise((resolve) => setTimeout(resolve, 5000));
    started.child.kill('SIGTERM');
    // At most 10 s for the exit, then SIGKILL.
    const timer = setTimeout(() => started.child.kill('SIGKILL'), 10_000);
    await started.exited;
    clearTimeout(timer);
    for (const line of [
      ...started.output.stdout.split('\n'),
      ...started.output.stderr.split('\n'),
    ]) {
      expect(line).not.toContain(password);
    }
    for (const line of started.output.stdout.split('\n').filter((l) => l !== '')) {
      expect(() => JSON.parse(line) as unknown, line).not.toThrow();
    }
  });

  it('TC-R1-40-11 (worker) main.js stops on a bad endpoint', async () => {
    const bad = run({
      ...base(redis.url),
      OTEL_EXPORTER_OTLP_ENDPOINT: 'ftp://user:otel-pw-5531@otel-collector:4318',
    });
    // A process that starts is stopped after 10 s: the test then fails, and no process stays.
    const timer = setTimeout(() => bad.child.kill('SIGKILL'), 10_000);
    const exit = await bad.exited;
    clearTimeout(timer);
    expect(exit.code).toBe(1);
    expect(bad.output.stderr).toBe('Invalid or missing settings: OTEL_EXPORTER_OTLP_ENDPOINT\n');
    expect(bad.output.stdout).toBe('');
    for (const secret of ['otel-pw-5531', 'otel-collector']) {
      expect(bad.output.stderr + bad.output.stdout).not.toContain(secret);
    }
  });
});
