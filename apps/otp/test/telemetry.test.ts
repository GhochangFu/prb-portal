// The telemetry of the OTP service (R1-40, design §17.1): the SERVER span of each request, the
// trace fields of the log lines, the HTTP metric, and no query, cookie or Authorization header in a
// span. 1 memory handle prb-otp for the file.
import { SpanKind } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { startTelemetry, type TelemetryMemory } from '@prb/telemetry';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ORIGIN } from './helpers.js';
import { REQUEST, VERIFY, useOtpApiWorld } from './otp-world.js';

const OFF = {
  exporter: 'none',
  endpoint: null,
  metricIntervalMs: 60000,
  warnDisabled: false,
} as const;
const telemetry = startTelemetry(OFF, { serviceName: 'prb-otp', exporter: 'memory' });
const memory = telemetry.memory as TelemetryMemory;
const MOB = '9876543210';

const world = useOtpApiWorld();

afterAll(async () => {
  await telemetry.shutdown();
});

beforeEach(() => {
  memory.clear();
});

// JSON.stringify of the attributes, the events, the links and the resource attributes.
function spanText(span: ReadableSpan): string {
  return JSON.stringify([span.attributes, span.events, span.links, span.resource.attributes]);
}

function serverSpan(route: string): ReadableSpan {
  const spans = memory.spans.filter(
    (s) => s.kind === SpanKind.SERVER && s.attributes['http.route'] === route,
  );
  expect(spans).toHaveLength(1);
  return spans[0] as ReadableSpan;
}

function parsed(lines: string[]): Record<string, unknown>[] {
  return lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('telemetry of the OTP service', () => {
  it('TC-R1-40-23 the line otp_request has the trace of the SERVER span', async () => {
    const app = await world().candidate({ telemetry });
    const res = await app.post(REQUEST, {
      purpose: 'registration',
      channel: 'sms',
      recipient: MOB,
    });
    expect(res.status).toBe(202);
    const s = serverSpan(REQUEST);
    const line = parsed(app.logs.lines).find(
      (l) => l.event === 'otp_request' && l.result === 'accepted',
    );
    expect(line?.trace_id).toBe(s.spanContext().traceId);
    const ids = memory.spans
      .filter((span) => span.spanContext().traceId === s.spanContext().traceId)
      .map((span) => span.spanContext().spanId);
    expect(ids).toContain(line?.span_id);
  });

  it('TC-R1-40-27 with the exporter none no line has a trace field', async () => {
    const app = await world().candidate();
    const res = await app.post(REQUEST, {
      purpose: 'registration',
      channel: 'sms',
      recipient: MOB,
    });
    expect(res.status).toBe(202);
    const lines = parsed(app.logs.lines);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      for (const key of ['trace_id', 'span_id', 'trace_flags'])
        expect(line).not.toHaveProperty(key);
    }
    const line = lines.find((l) => l.event === 'otp_request');
    expect(line?.requestId).toBe(res.headers['x-request-id']);
  });

  it('TC-R1-40-51 the HTTP metric of the OTP service counts by route and status', async () => {
    const app = await world().candidate({ telemetry });
    const body = { purpose: 'registration', channel: 'sms', recipient: MOB };
    expect((await app.post(REQUEST, body)).status).toBe(202);
    expect((await app.post(REQUEST, body)).status).toBe(429);
    const points = (await memory.points()).filter(
      (p) =>
        p.service === 'prb-otp' &&
        p.metric === 'http.server.request.duration' &&
        p.attributes['http.route'] === REQUEST,
    );
    const count = (status: number): number | undefined =>
      points.find((p) => p.attributes['http.response.status_code'] === status)?.count;
    expect(count(202)).toBe(1);
    expect(count(429)).toBe(1);
  });

  it('TC-R1-40-54 the span has no query, no cookie and no Authorization header', async () => {
    const app = await world().candidate({ telemetry });
    await request(app.server)
      .post(`${VERIFY}?code=482913&recipient=${MOB}`)
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '203.0.113.7')
      .set('Cookie', '__Host-prb=sess-cookie-3391')
      .set('Authorization', 'Bearer auth-tok-7720')
      .send({ purpose: 'registration', channel: 'sms', recipient: MOB, code: '482913' });
    const s = serverSpan(VERIFY);
    expect(s.attributes).not.toHaveProperty('url.query');
    expect(s.attributes['url.path']).toBe(VERIFY);
    for (const key of Object.keys(s.attributes)) {
      expect(key.startsWith('http.request.header.')).toBe(false);
      expect(key.startsWith('http.response.header.')).toBe(false);
    }
    const trace = memory.spans.filter(
      (span) => span.spanContext().traceId === s.spanContext().traceId,
    );
    for (const span of trace) {
      const text = spanText(span);
      for (const value of ['482913', 'sess-cookie-3391', 'auth-tok-7720', '?code=']) {
        expect(text).not.toContain(value);
      }
    }
  });
});
