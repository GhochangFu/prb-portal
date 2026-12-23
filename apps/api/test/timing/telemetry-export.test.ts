// The telemetry of the built API entry (dist/main.js) as a child process (R1-40): OTLP over HTTP
// to a fake receiver, for the candidate group and the admin group. The tests start processes and
// wait for the export, so they run in the timing run.
import { fileURLToPath } from 'node:url';
import {
  freePort,
  otlpPoints,
  otlpSpans,
  adminTestEnv,
  startEntry,
  startOtlpReceiver,
  waitForHttp,
  type EntryProcess,
  type OtlpReceiver,
} from '@prb/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { A1, ORIGIN, P1, SESSION, useAccountWorld } from '../account-world.js';

const mainJs = fileURLToPath(new URL('../../dist/main.js', import.meta.url));

const world = useAccountWorld();
const processes: EntryProcess[] = [];
const receivers: OtlpReceiver[] = [];

afterEach(async () => {
  for (const p of processes.splice(0)) await p.kill();
  for (const r of receivers.splice(0)) await r.stop();
});

async function receiver(): Promise<OtlpReceiver> {
  const r = await startOtlpReceiver();
  receivers.push(r);
  return r;
}

// Starts the entry of the group with the environment of the world and the receiver. Waits for the
// answer 200 of GET /health. Returns its base URL.
async function start(group: 'candidate' | 'admin', r: OtlpReceiver): Promise<string> {
  const w = world();
  const port = await freePort();
  const p = startEntry(mainJs, {
    PATH: process.env.PATH,
    ...w.env,
    NODE_ENV: 'test',
    API_GROUP: group,
    PORT: String(port),
    CENTRAL_DATABASE_URL: group === 'admin' ? w.pg.adminGroupUrl : w.pg.appUrl,
    REDIS_URL: w.ra.url,
    LOG_LEVEL: 'info',
    TRUST_PROXY_HOPS: '1',
    OTEL_EXPORTER_OTLP_ENDPOINT: r.url,
    OTEL_METRIC_EXPORT_INTERVAL: '1000',
    ...(group === 'admin' ? adminTestEnv() : {}),
  });
  processes.push(p);
  const url = `http://127.0.0.1:${String(port)}`;
  await waitForHttp(`${url}/health`);
  return url;
}

async function until(check: () => boolean, limitMs: number): Promise<void> {
  const end = Date.now() + limitMs;
  while (!check()) {
    if (Date.now() > end) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

describe('telemetry of the API entry', () => {
  it('TC-R1-40-13 the candidate group sends traces and metrics over OTLP HTTP', async () => {
    const w = world();
    await w.seedA1();
    const r = await receiver();
    const url = await start('candidate', r);
    const res = await fetch(`${url}${SESSION}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: ORIGIN,
        'x-forwarded-for': '203.0.113.7',
      },
      body: JSON.stringify({ login: A1.mobile, password: P1 }),
    });
    expect(res.status).toBe(200);
    const server = () =>
      otlpSpans(r.requests).find((s) => s.kind === 2 && s.attributes['http.route'] === SESSION);
    const inTrace = (system: string) =>
      otlpSpans(r.requests).some(
        (s) =>
          s.kind === 3 &&
          s.attributes['db.system.name'] === system &&
          s.traceId === server()?.traceId,
      );
    const metric = () =>
      otlpPoints(r.requests).some((p) => p.metric === 'http.server.request.duration');
    await until(
      () => server() !== undefined && inTrace('postgresql') && inTrace('redis') && metric(),
      15_000,
    );
    expect(server()?.service).toBe('prb-api-candidate');
    expect(inTrace('postgresql')).toBe(true);
    expect(inTrace('redis')).toBe(true);
    expect(metric()).toBe(true);
  });

  it('TC-R1-40-14 the admin group has the service name prb-api-admin', async () => {
    const r = await receiver();
    const url = await start('admin', r);
    expect((await fetch(`${url}/health`)).status).toBe(200);
    const health = () =>
      otlpSpans(r.requests).find((s) => s.kind === 2 && s.attributes['http.route'] === '/health');
    await until(() => health() !== undefined, 15_000);
    expect(health()?.service).toBe('prb-api-admin');
  });
});
