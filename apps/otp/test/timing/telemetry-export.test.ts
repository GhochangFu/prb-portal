// The telemetry of the built OTP service entry (dist/main.js) as a child process (R1-40): OTLP
// over HTTP to a fake receiver, a collector that is down, the console exporter, and the flush at
// the stop. The tests measure answer times and the stop, so they run in the timing run.
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  accountTestEnv,
  freePort,
  notifyTestEnv,
  otlpPoints,
  otlpSpans,
  startEntry,
  startOtlpReceiver,
  startOwnRedis,
  waitForHttp,
  type EntryProcess,
  type OtlpReceiver,
  type OwnRedis,
} from '@prb/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ORIGIN } from '../helpers.js';

const mainJs = fileURLToPath(new URL('../../dist/main.js', import.meta.url));
const MOB = '9876543210';

let redis: OwnRedis | undefined;
const processes: EntryProcess[] = [];
const receivers: OtlpReceiver[] = [];

beforeAll(async () => {
  redis = await startOwnRedis();
});

afterEach(async () => {
  for (const p of processes.splice(0)) await p.kill();
  for (const r of receivers.splice(0)) await r.stop();
});

afterAll(async () => {
  await redis?.stop();
});

async function receiver(): Promise<OtlpReceiver> {
  const r = await startOtlpReceiver();
  receivers.push(r);
  return r;
}

// Starts the entry with the valid environment of the OTP service and the changes. Waits for the
// answer 200 of GET /health. Returns the process and its base URL.
async function start(changes: Record<string, string>): Promise<{ p: EntryProcess; url: string }> {
  if (redis === undefined) throw new Error('no Redis');
  const port = await freePort();
  const p = startEntry(mainJs, {
    PATH: process.env.PATH,
    NODE_ENV: 'test',
    OTP_PORT: String(port),
    REDIS_URL: redis.url,
    OTP_DIRECTORY_DATABASE_URL: 'postgres://prb_otp_dir@127.0.0.1:1/prb_central',
    LOG_LEVEL: 'info',
    ...notifyTestEnv(),
    ...accountTestEnv(),
    ...changes,
  });
  processes.push(p);
  const url = `http://127.0.0.1:${String(port)}`;
  await waitForHttp(`${url}/health`);
  return { p, url };
}

async function until(check: () => boolean, limitMs: number): Promise<void> {
  const end = Date.now() + limitMs;
  while (!check()) {
    if (Date.now() > end) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function jsonLines(text: string): unknown[] {
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as unknown);
}

describe('telemetry of the OTP service entry', () => {
  it('TC-R1-40-12 the OTP service sends traces and metrics over OTLP HTTP', async () => {
    const r = await receiver();
    const { url } = await start({
      OTEL_EXPORTER_OTLP_ENDPOINT: r.url,
      OTEL_METRIC_EXPORT_INTERVAL: '1000',
    });
    const res = await fetch(`${url}/candidate/v1/otp/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ purpose: 'registration', channel: 'sms', recipient: MOB }),
    });
    expect(res.status).toBe(202);
    const server = () =>
      otlpSpans(r.requests).find(
        (s) =>
          s.kind === 2 &&
          s.attributes['http.request.method'] === 'POST' &&
          s.attributes['http.route'] === '/candidate/v1/otp/request',
      );
    const metric = () =>
      otlpPoints(r.requests).some((p) => p.metric === 'http.server.request.duration');
    await until(() => server() !== undefined && metric(), 15_000);

    expect(r.requests.some((q) => q.path === '/v1/traces')).toBe(true);
    expect(r.requests.some((q) => q.path === '/v1/metrics')).toBe(true);
    const s = server();
    expect(s?.service).toBe('prb-otp');
    const redisSpan = otlpSpans(r.requests).find(
      (span) =>
        span.kind === 3 &&
        span.attributes['db.system.name'] === 'redis' &&
        span.traceId === s?.traceId,
    );
    expect(redisSpan).toBeDefined();
    expect(metric()).toBe(true);
  });

  it('TC-R1-40-16 a collector that is down does not slow or stop the service', async () => {
    const { p, url } = await start({
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:1',
      OTEL_METRIC_EXPORT_INTERVAL: '1000',
    });
    for (let i = 0; i < 20; i += 1) {
      const started = performance.now();
      const res = await fetch(`${url}/health`);
      await res.arrayBuffer();
      const ms = performance.now() - started;
      expect(res.status).toBe(200);
      expect(ms).toBeLessThan(1000);
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, 500 - ms)));
    }
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    expect(p.running()).toBe(true);
    expect(() => jsonLines(p.stdout())).not.toThrow();
  });

  it('TC-R1-40-17 the console exporter writes the spans to the standard error', async () => {
    const { p, url } = await start({ NODE_ENV: 'development', TELEMETRY_EXPORTER: 'console' });
    expect((await fetch(`${url}/health`)).status).toBe(200);
    p.signal('SIGTERM');
    await p.exited;
    const spans = p
      .stderr()
      .split('\n')
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as { attributes?: Record<string, unknown> }];
        } catch {
          return [];
        }
      });
    expect(spans.some((s) => s.attributes?.['http.route'] === '/health')).toBe(true);
    expect(() => jsonLines(p.stdout())).not.toThrow();
  });

  it('TC-R1-40-18 the last spans go out at the stop', async () => {
    // (a) The span of GET /health is at the receiver before the exit; exit code 0.
    const ra = await receiver();
    const a = await start({ OTEL_EXPORTER_OTLP_ENDPOINT: ra.url });
    ra.requests.length = 0;
    expect((await fetch(`${a.url}/health`)).status).toBe(200);
    a.p.signal('SIGTERM');
    expect((await a.p.exited).code).toBe(0);
    expect(otlpSpans(ra.requests).some((s) => s.attributes['http.route'] === '/health')).toBe(true);

    // (b) With TELEMETRY_EXPORTER none: no request at the receiver; exit code 0.
    const rb = await receiver();
    const b = await start({ OTEL_EXPORTER_OTLP_ENDPOINT: rb.url, TELEMETRY_EXPORTER: 'none' });
    expect((await fetch(`${b.url}/health`)).status).toBe(200);
    b.p.signal('SIGTERM');
    expect((await b.p.exited).code).toBe(0);
    expect(rb.requests).toEqual([]);

    // (c) The receiver is stopped: exit code 0 in 10 s or less.
    const rc = await receiver();
    const c = await start({ OTEL_EXPORTER_OTLP_ENDPOINT: rc.url });
    await rc.stop();
    expect((await fetch(`${c.url}/health`)).status).toBe(200);
    const signalled = Date.now();
    c.p.signal('SIGTERM');
    expect((await c.p.exited).code).toBe(0);
    expect(Date.now() - signalled).toBeLessThanOrEqual(10_000);
  });
});
