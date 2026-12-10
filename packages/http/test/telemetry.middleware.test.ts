// The HTTP middleware of @prb/telemetry (R1-40, planner decisions P4 and P5): 1 SERVER root span
// for each request with a fixed attribute list, and the HTTP metric.
import 'reflect-metadata';
import type { Server } from 'node:http';
import { Writable } from 'node:stream';
import { Controller, Get, Logger, Module, Param } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SpanKind } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { startTelemetry, type Telemetry, type TelemetryMemory } from '@prb/telemetry';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHttpLogger, createLogger, httpTelemetry } from '../src/index.js';

const OFF = {
  exporter: 'none',
  endpoint: null,
  metricIntervalMs: 60000,
  warnDisabled: false,
} as const;
const M = startTelemetry(OFF, { serviceName: 'prb-api-candidate', exporter: 'memory' });
const memory = M.memory as TelemetryMemory;

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const METRIC_KEYS = [
  'http.request.method',
  'http.route',
  'http.response.status_code',
  'error.type',
];

@Controller()
class TestController {
  @Get('a/:id')
  a(@Param('id') id: string): { ok: boolean } {
    return { ok: id.length > 0 };
  }

  @Get('plain')
  plain(): { ok: boolean } {
    return { ok: true };
  }

  @Get('boom')
  boom(): never {
    throw new Error('boom-9876543210');
  }
}

@Module({ controllers: [TestController] })
class TestModule {
  readonly name = 'telemetry-test';
}

class LogCapture extends Writable {
  readonly lines: string[] = [];

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    done();
  }
}

async function makeApp(telemetry: Telemetry, log?: LogCapture): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(TestModule);
  app.use(httpTelemetry(telemetry));
  if (log !== undefined) {
    app.use(
      createHttpLogger(createLogger({ logLevel: 'info', base: { group: 'candidate' } }, log)),
    );
  }
  await app.init();
  return app;
}

function http(nest: INestApplication): Server {
  return nest.getHttpServer() as Server;
}

// No Nest start lines in the test output.
Logger.overrideLogger(false);

let app: INestApplication;
const log = new LogCapture();

beforeAll(async () => {
  app = await makeApp(M, log);
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  memory.clear();
  log.lines.length = 0;
});

function servers(): ReadableSpan[] {
  return memory.spans.filter((s) => s.kind === SpanKind.SERVER);
}

function text(span: ReadableSpan): string {
  return JSON.stringify([span.name, span.attributes, span.events, span.links]);
}

describe('httpTelemetry', () => {
  it('TC-R1-40-93 (span) a request gives 1 SERVER root span with the route template', async () => {
    const res = await request(http(app))
      .get('/a/9876543210?mobile=9876543210')
      .set('traceparent', `00-${TRACE}-00f067aa0ba902b7-01`)
      .set('Cookie', '__Host-prb=sess-9876543210')
      .set('Authorization', 'Bearer tok-9876543210');
    expect(res.status).toBe(200);
    expect(res.headers.traceparent).toBeUndefined();
    expect(res.headers.traceresponse).toBeUndefined();
    const [span] = servers();
    expect(servers()).toHaveLength(1);
    expect(span?.name).toBe('GET /a/:id');
    expect(span?.parentSpanContext).toBeUndefined();
    expect(span?.spanContext().traceId).not.toBe(TRACE);
    expect(span?.attributes).toEqual({
      'http.request.method': 'GET',
      'http.route': '/a/:id',
      'http.response.status_code': 200,
    });
    expect(text(span as ReadableSpan)).not.toContain('9876543210');

    memory.clear();
    await request(http(app)).get('/plain?x=1').expect(200);
    expect(servers()[0]?.attributes).toEqual({
      'http.request.method': 'GET',
      'http.route': '/plain',
      'http.response.status_code': 200,
      'url.path': '/plain',
    });
  });

  it('TC-R1-40-93 (no route) a path with no route has no http.route and no url.path', async () => {
    await request(http(app)).get('/candidate/v1/9876543210').expect(404);
    const [span] = servers();
    expect(span?.name).toBe('GET');
    expect(span?.attributes).toEqual({
      'http.request.method': 'GET',
      'http.response.status_code': 404,
    });
  });

  it('TC-R1-40-93 (error) a 500 gives the status ERROR and error.type', async () => {
    await request(http(app)).get('/boom').expect(500);
    const [span] = servers();
    expect(span?.status).toEqual({ code: 2 });
    expect(span?.attributes['error.type']).toBe('500');
    expect(span?.attributes['http.response.status_code']).toBe(500);
    expect(text(span as ReadableSpan)).not.toContain('boom-9876543210');
  });

  it('TC-R1-40-93 (metric) each request records http.server.request.duration with the fixed keys', async () => {
    const server = http(app);
    await request(server).get('/a/1').expect(200);
    await request(server).get('/a/2').expect(200);
    await request(server).get('/boom').expect(500);
    await request(server).propfind('/plain').expect(404);
    const points = (await memory.points()).filter(
      (p) => p.metric === 'http.server.request.duration',
    );
    for (const point of points) {
      for (const key of Object.keys(point.attributes)) expect(METRIC_KEYS).toContain(key);
      expect(point.service).toBe('prb-api-candidate');
      expect(point.sum).toBeGreaterThan(0);
    }
    const sorted = (attributes: Record<string, unknown>) =>
      JSON.stringify(Object.entries(attributes).sort(([a], [b]) => a.localeCompare(b)));
    const count = (attributes: Record<string, unknown>) =>
      points.find((p) => sorted(p.attributes) === sorted(attributes))?.count;
    expect(
      count({
        'http.request.method': 'GET',
        'http.route': '/a/:id',
        'http.response.status_code': 200,
      }),
    ).toBe(2);
    expect(
      count({
        'http.request.method': 'GET',
        'http.route': '/boom',
        'http.response.status_code': 500,
        'error.type': '500',
      }),
    ).toBe(1);
    expect(count({ 'http.request.method': '_OTHER', 'http.response.status_code': 404 })).toBe(1);
    expect(servers().find((s) => s.name === '_OTHER')).toBeDefined();
  });

  it('TC-R1-40-93 (log) the line of pino-http at the end of the request has the trace_id of the span', async () => {
    await request(http(app)).get('/plain').expect(200);
    const [span] = servers();
    const lines = log.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    const done = lines.find((line) => line.msg === 'request completed');
    expect(done?.trace_id).toBe(span?.spanContext().traceId);
    expect(done?.span_id).toBe(span?.spanContext().spanId);
  });

  it('TC-R1-40-93 (off) a handle that is not enabled makes no span and the request works', async () => {
    const off = startTelemetry(OFF, { serviceName: 'prb-api-candidate' });
    const offApp = await makeApp(off);
    try {
      await request(http(offApp)).get('/a/1').expect(200);
      await request(http(offApp)).get('/boom').expect(500);
    } finally {
      await offApp.close();
    }
    expect(memory.spans).toEqual([]);
  });
});
