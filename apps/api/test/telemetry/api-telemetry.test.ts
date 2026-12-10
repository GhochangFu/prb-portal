// The telemetry of the 2 API groups (R1-40, design §17.1): the SERVER span of each request, the
// trace fields of the log lines, the HTTP metric with the route template, no telemetry route, and
// no change of the audit rows. 1 memory for the file: the world gives C, M and O each a memory
// handle on it.
import { Controller, Get, Module } from '@nestjs/common';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { createTelemetryMemory, startTelemetry, type Telemetry } from '@prb/telemetry';
import { startOtlpReceiver } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { Public } from '../../src/common/public.decorator.js';
import { A1, ACCOUNT, P1, P2, SESSION, records, type ApiApp, type Row } from '../account-world.js';
import { MASTERS, useProfileWorld } from '../profile-world.js';

const memory = createTelemetryMemory();
const world = useProfileWorld({ telemetry: { memory } });

const WRONG = 'Wrong#Pass2026';
const MOB = A1.mobile;
const PASSWORD = `${ACCOUNT}/password`;
const HTTP_METRIC = 'http.server.request.duration';
const POINT_KEYS = [
  'http.request.method',
  'http.route',
  'http.response.status_code',
  'url.scheme',
  'network.protocol.name',
  'network.protocol.version',
  'error.type',
];

@Controller('candidate/v1/test')
class BoomController {
  @Public()
  @Get('boom')
  boom(): never {
    throw new Error('boom');
  }
}

@Module({ controllers: [BoomController] })
class BoomModule {}

function serverSpans(route: string): ReadableSpan[] {
  return memory.spans.filter(
    (s) => s.kind === SpanKind.SERVER && s.attributes['http.route'] === route,
  );
}

function onlyServerSpan(route: string): ReadableSpan {
  const spans = serverSpans(route);
  expect(spans).toHaveLength(1);
  return spans[0] as ReadableSpan;
}

async function candidatePoints() {
  return (await memory.points()).filter(
    (p) => p.service === 'prb-api-candidate' && p.metric === HTTP_METRIC,
  );
}

describe('telemetry of the API', () => {
  it('TC-R1-40-22 each line of a request has the trace of its SERVER span', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const res = await c.send('post', SESSION, { body: { login: MOB, password: WRONG } });
    expect(res.status).toBe(401);
    const s = onlyServerSpan(SESSION);
    const traceId = s.spanContext().traceId;
    const requestId = res.headers['x-request-id'] as string;
    const lines = records(c);
    const own = lines.filter((l) => l.requestId === requestId);
    expect(own.length).toBeGreaterThan(0);
    // The line of pino-http at the end of the request is one of them.
    expect(own.some((l) => l.res !== undefined)).toBe(true);
    for (const line of own) expect(line.trace_id, JSON.stringify(line)).toBe(traceId);
    for (const line of lines.filter((l) => l.requestId !== requestId)) {
      expect(line.trace_id).not.toBe(traceId);
    }
  });

  it('TC-R1-40-25 a 500 has no trace in the answer and the status ERROR in the span', async () => {
    const w = world();
    const c = await w.c({ modules: [BoomModule] });
    const res = await c.send('get', '/candidate/v1/test/boom');
    expect(res.status).toBe(500);
    const requestId = res.headers['x-request-id'] as string;
    expect(res.body).toStrictEqual({ error: 'internal_error', requestId });
    expect(res.headers.traceparent).toBeUndefined();
    expect(res.headers.traceresponse).toBeUndefined();
    const s = onlyServerSpan('/candidate/v1/test/boom');
    const line = records(c).find((l) => l.msg === 'unhandled error');
    expect(line?.trace_id).toBe(s.spanContext().traceId);
    expect(s.status.code).toBe(SpanStatusCode.ERROR);
    expect(s.attributes['http.response.status_code']).toBe(500);
  });

  it('TC-R1-40-49 the HTTP metric of the API counts by route template and status', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    // The police-station routes need a session: the login is 1 more point (200).
    const cookie = await w.login(c, MOB, P1);
    expect((await c.send('get', '/health')).status).toBe(200);
    // The districts TD1 and TD2 of the masters fixture M0 (each active).
    for (const code of ['TD1', 'TD2']) {
      const res = await c.send('get', `${MASTERS}/districts/${code}/police-stations`, { cookie });
      expect(res.status).toBe(200);
    }
    const wrong = await c.send('post', SESSION, { body: { login: MOB, password: WRONG } });
    expect(wrong.status).toBe(401);

    const points = await candidatePoints();
    const countOf = (route: string, status: number) =>
      points
        .filter(
          (p) =>
            p.attributes['http.route'] === route &&
            p.attributes['http.response.status_code'] === status,
        )
        .reduce((sum, p) => sum + p.count, 0);
    expect(countOf('/health', 200)).toBe(1);
    expect(countOf(`${MASTERS}/districts/:code/police-stations`, 200)).toBe(2);
    expect(countOf(SESSION, 401)).toBe(1);
    for (const p of points) {
      expect(p.sum).toBeGreaterThan(0);
      for (const key of Object.keys(p.attributes)) expect(POINT_KEYS).toContain(key);
      for (const value of Object.values(p.attributes)) {
        expect(String(value)).not.toMatch(/TD1|TD2/);
      }
    }
  });

  it('TC-R1-40-50 a path with no route is not a metric attribute', async () => {
    const w = world();
    const c = await w.c();
    const res = await c.send('get', '/candidate/v1/9876543210?mobile=9876543210');
    expect(res.status).toBe(404);
    const points = await candidatePoints();
    const own = points.filter((p) => p.attributes['http.response.status_code'] === 404);
    expect(own).toHaveLength(1);
    expect(own[0]?.attributes['http.route']).toBeUndefined();
    for (const p of await memory.points()) {
      for (const value of Object.values(p.attributes)) {
        expect(String(value)).not.toContain('9876543210');
      }
    }
  });

  it('TC-R1-40-66 no telemetry route is open', async () => {
    const w = world();
    const receiver = await startOtlpReceiver();
    const handles: Telemetry[] = [];
    const otlp = (serviceName: 'prb-api-candidate' | 'prb-api-admin' | 'prb-otp') => {
      const made = startTelemetry(
        { exporter: 'otlp', endpoint: receiver.url, metricIntervalMs: 60000, warnDisabled: false },
        { serviceName },
      );
      handles.push(made);
      return made;
    };
    try {
      const apps: ApiApp[] = [
        await w.c({ telemetry: otlp('prb-api-candidate') }),
        await w.m(undefined, { telemetry: otlp('prb-api-admin') }),
        await w.o({ telemetry: otlp('prb-otp') }),
      ];
      for (const app of apps) {
        for (const path of ['/metrics', '/v1/traces']) {
          const res = await app.send('get', path);
          expect(res.status, path).toBe(404);
          expect(res.body).toStrictEqual({
            error: 'not_found',
            requestId: res.headers['x-request-id'] as string,
          });
        }
      }
    } finally {
      for (const app of handles) await app.shutdown();
      await receiver.stop();
    }
  });

  it('TC-R1-40-67 the audit rows are the same with and without telemetry', async () => {
    const w = world();
    // The login with P1 and the password change to P2. Gives the account ID.
    const run = async (c: ApiApp): Promise<string> => {
      const account = await w.seedA1();
      const cookie = await w.login(c, MOB, P1);
      const res = await c.send('put', PASSWORD, {
        body: { currentPassword: P1, newPassword: P2 },
        cookie,
      });
      expect(res.status).toBe(204);
      return account.id;
    };
    // The columns of the row ID, the time, the request ID, the transaction and the hash chain go;
    // the account ID of the run is replaced by a mark.
    const dropped = ['id', 'seq', 'prev_hash', 'hash', 'linked_at', 'recorded_at', 'txid'];
    const same = (rows: Row[], accountId: string): unknown[] =>
      rows.map((row) => {
        const kept = Object.fromEntries(
          Object.entries(row).filter(([key]) => !dropped.includes(key) && key !== 'request_id'),
        );
        return JSON.parse(JSON.stringify(kept).replaceAll(accountId, '<account>')) as unknown;
      });

    // (a) No handle.
    w.at(0);
    const a = await run(await w.c({ telemetry: false }));
    const eventsA = await w.auditEvents();
    const changesA = await w.auditChanges();

    // A new world state: no account, the first registration number, no Redis key of the run (a),
    // the same clock.
    await w.pg.guardOff('prb_central', async (client) => {
      await client.query('delete from public.candidate_profile');
      await client.query('delete from public.candidate_account');
      await client.query('alter sequence public.candidate_registration_no_seq restart with 1');
    });
    const ids = {
      event: eventsA.map((r) => String(r.id)),
      change: changesA.map((r) => String(r.id)),
    };
    // The keys of the run (a); the queue of the world stays.
    const keys = (await w.keys('*')).filter((key) => !key.startsWith(w.queuePrefix));
    if (keys.length > 0) await w.redis.del(...keys);
    w.at(0);

    // (b) Memory handles.
    const b = await run(await w.c());
    expect(memory.spans.length).toBeGreaterThan(0);
    const eventsB = (await w.auditEvents()).filter((r) => !ids.event.includes(String(r.id)));
    const changesB = (await w.auditChanges()).filter((r) => !ids.change.includes(String(r.id)));

    expect(eventsA.length).toBeGreaterThan(0);
    expect(changesA.length).toBeGreaterThan(0);
    expect(same(eventsB, b)).toStrictEqual(same(eventsA, a));
    expect(same(changesB, b)).toStrictEqual(same(changesA, a));
    for (const row of [...eventsB, ...changesB]) {
      for (const key of Object.keys(row)) expect(key).not.toMatch(/trace/i);
      expect(JSON.stringify(row)).not.toMatch(/trace/i);
    }
  });
});
