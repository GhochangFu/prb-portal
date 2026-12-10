// The explicit client spans (planner decision P2): fake Kysely log events and a fake ioredis
// client; no database.
import { SpanKind } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  kyselyTraceLog,
  startTelemetry,
  traceRedis,
  withTraceCarrier,
  type KyselyLogEvent,
  type RedisCommandLike,
  type TelemetryMemory,
} from './index.js';

// Test events and commands with more fields than the types (the real objects have them).
function event(value: object): KyselyLogEvent {
  return value as KyselyLogEvent;
}

function command(value: object): RedisCommandLike {
  return value as RedisCommandLike;
}

const M = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  { serviceName: 'prb-api-candidate', exporter: 'memory' },
);
const memory = M.memory as TelemetryMemory;

beforeEach(() => {
  memory.clear();
});

function text(span: ReadableSpan): string {
  return JSON.stringify([span.name, span.attributes, span.events, span.links, span.status]);
}

function inJob(fn: () => void | Promise<void>): Promise<void> {
  return withTraceCarrier({}, 'job', fn, M);
}

function job(): ReadableSpan {
  const found = memory.spans.find((s) => s.name === 'job');
  if (found === undefined) throw new Error('no job span');
  return found;
}

describe('kyselyTraceLog', () => {
  it('TC-R1-40-92 (pg) a query event in a span gives 1 CLIENT span with the SQL text and no value', async () => {
    const log = kyselyTraceLog();
    await inJob(() => {
      log(
        event({
          level: 'query',
          query: { sql: 'select * from t where a = $1', parameters: ['234123412346'] },
          queryDurationMillis: 12,
        }),
      );
      log(
        event({
          level: 'error',
          error: new Error('duplicate key 234123412346'),
          query: { sql: 'insert into t (a) values ($1)', parameters: ['234123412346'] },
          queryDurationMillis: 3,
        }),
      );
      log(
        event({
          level: 'query',
          query: { sql: `  ${'x'.repeat(5000)}`, parameters: [] },
          queryDurationMillis: 1,
        }),
      );
      log(
        event({
          level: 'query',
          query: { sql: '(select 1)', parameters: [] },
          queryDurationMillis: 1,
        }),
      );
    });
    const parent = job();
    const spans = memory.spans.filter((s) => s.kind === SpanKind.CLIENT);
    expect(spans.map((s) => s.name)).toEqual(['SELECT', 'INSERT', 'QUERY', 'QUERY']);
    const [select, insert, long] = spans as [ReadableSpan, ReadableSpan, ReadableSpan];
    expect(select.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
    expect(select.spanContext().traceId).toBe(parent.spanContext().traceId);
    expect(select.attributes).toEqual({
      'db.system.name': 'postgresql',
      'db.query.text': 'select * from t where a = $1',
    });
    const ms = (s: ReadableSpan) => s.duration[0] * 1000 + s.duration[1] / 1e6;
    expect(ms(select)).toBeGreaterThanOrEqual(11);
    expect(ms(select)).toBeLessThanOrEqual(13);
    expect(select.resource.attributes['service.name']).toBe('prb-api-candidate');
    expect(insert.status).toEqual({ code: 2 });
    expect(long.attributes['db.query.text']).toHaveLength(2000);
    for (const span of spans) {
      expect(text(span)).not.toContain('234123412346');
      expect(text(span)).not.toContain('duplicate key');
    }
  });

  it('TC-R1-40-92 (pg, slow start) the span lasts exactly the query time when the span start is slow', async () => {
    // Each read of the clock is 10 ms after the last one, as on a busy CI runner where the first
    // span takes time to start. The span ends when the query ended, not when the span start ended.
    let clock = Date.now();
    const slow = vi.spyOn(Date, 'now').mockImplementation(() => (clock += 10));
    try {
      const log = kyselyTraceLog();
      await inJob(() => {
        log(
          event({
            level: 'query',
            query: { sql: 'select 1', parameters: [] },
            queryDurationMillis: 12,
          }),
        );
      });
    } finally {
      slow.mockRestore();
    }
    const [span] = memory.spans.filter((s) => s.kind === SpanKind.CLIENT) as [ReadableSpan];
    expect(span.duration[0] * 1000 + span.duration[1] / 1e6).toBe(12);
  });

  it('TC-R1-40-92 (pg, no span) a query event with no handle in the context makes no span', () => {
    kyselyTraceLog()({ level: 'query', query: { sql: 'select 1' }, queryDurationMillis: 1 });
    expect(memory.spans).toEqual([]);
  });
});

describe('traceRedis', () => {
  function fakeClient() {
    const calls: unknown[][] = [];
    const client = {
      marker: 'me',
      sendCommand(
        this: { marker: string },
        command: { name: string; promise: Promise<unknown> },
        ...rest: unknown[]
      ) {
        calls.push([this.marker, command.name, ...rest]);
        return command.promise;
      },
    };
    return { client, calls };
  }

  it('TC-R1-40-92 (redis) a command in a span gives 1 CLIENT span with only the command name', async () => {
    const { client, calls } = fakeClient();
    expect(traceRedis(client)).toBe(client);
    await inJob(async () => {
      const promise = Promise.resolve('OK');
      const result: unknown = client.sendCommand(
        command({ name: 'set', args: ['otp:state:x', '482913'], promise }),
        'stream',
      );
      expect(result).toBe(promise);
      await promise;
      const failed = Promise.reject(new Error('WRONGTYPE 482913'));
      await expect(client.sendCommand(command({ name: 'get', promise: failed }))).rejects.toThrow();
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(calls).toEqual([
      ['me', 'set', 'stream'],
      ['me', 'get'],
    ]);
    const parent = job();
    const spans = memory.spans.filter((s) => s.kind === SpanKind.CLIENT);
    expect(spans.map((s) => s.name)).toEqual(['SET', 'GET']);
    const [set, get] = spans as [ReadableSpan, ReadableSpan];
    expect(set.attributes).toEqual({ 'db.system.name': 'redis', 'db.operation.name': 'SET' });
    expect(set.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
    expect(get.status).toEqual({ code: 2 });
    for (const span of spans) {
      expect(text(span)).not.toContain('482913');
      expect(text(span)).not.toContain('otp:state');
      expect(text(span)).not.toContain('WRONGTYPE');
    }
  });

  it('TC-R1-40-92 (redis, no span) outside a span the command passes through and makes no span', async () => {
    const { client, calls } = fakeClient();
    traceRedis(client);
    const promise = Promise.resolve(1);
    expect(client.sendCommand(command({ name: 'ping', promise }))).toBe(promise);
    await promise;
    expect(calls).toEqual([['me', 'ping']]);
    expect(memory.spans).toEqual([]);
  });

  it('TC-R1-40-92 (redis, odd command) a command with no name or no promise still passes through', async () => {
    const { client, calls } = fakeClient();
    traceRedis(client);
    await inJob(() => {
      void client.sendCommand(command({ name: 42, promise: undefined }));
    });
    expect(calls).toEqual([['me', 42]]);
    const spans = memory.spans.filter((s) => s.kind === SpanKind.CLIENT);
    expect(spans.map((s) => s.name)).toEqual(['COMMAND']);
    expect(spans[0]?.ended).toBe(true);
  });
});
