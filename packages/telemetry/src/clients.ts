// Explicit client spans for PostgreSQL and Redis (planner decision P2; no auto-instrumentation).
// A PostgreSQL span has the SQL text with $1 parameters (2000 characters at most) and never a
// parameter value or an error message. A Redis span has only the command name, never a key or an
// argument. With no handle in the active context, no span is made.
import { SpanKind, SpanStatusCode, type Span } from '@opentelemetry/api';
import { activeTelemetry } from './context.js';

// The part of the LogEvent of Kysely 0.29 that this code reads.
export interface KyselyLogEvent {
  level: 'query' | 'error';
  query: { sql: string };
  queryDurationMillis: number;
}

// The part of an ioredis Command that this code reads.
export interface RedisCommandLike {
  name: string;
  promise: Promise<unknown>;
}

const MAX_SQL = 2000;

// The first word of the SQL text in upper case, when it has only letters (20 at most); else QUERY.
function operationOf(text: string): string {
  const first = text.trimStart().split(/\s+/, 1)[0] ?? '';
  return /^[A-Za-z]{1,20}$/.test(first) ? first.toUpperCase() : 'QUERY';
}

// The value for the option `log` of `new Kysely(...)`.
export function kyselyTraceLog(): (event: KyselyLogEvent) => void {
  return (event) => {
    const telemetry = activeTelemetry();
    if (telemetry === undefined) return;
    const sqlText = event.query.sql;
    // The query ended now. 1 read of the clock for the start and the end: a slow span start does
    // not make the span longer than the query.
    const endTime = Date.now();
    const span = telemetry.tracer.startSpan(operationOf(sqlText), {
      kind: SpanKind.CLIENT,
      startTime: endTime - event.queryDurationMillis,
      attributes: {
        'db.system.name': 'postgresql',
        'db.query.text': sqlText.slice(0, MAX_SQL),
      },
    });
    // Never event.query.parameters and never event.error: they can hold values.
    if (event.level === 'error') span.setStatus({ code: SpanStatusCode.ERROR });
    span.end(endTime);
  };
}

function startRedisSpan(command: unknown): Span | undefined {
  const telemetry = activeTelemetry();
  if (telemetry === undefined) return undefined;
  const raw = (command as { name?: unknown } | null)?.name;
  const name =
    typeof raw === 'string' && /^[A-Za-z.]{1,40}$/.test(raw) ? raw.toUpperCase() : 'COMMAND';
  return telemetry.tracer.startSpan(name, {
    kind: SpanKind.CLIENT,
    attributes: { 'db.system.name': 'redis', 'db.operation.name': name },
  });
}

function endRedisSpan(span: Span, command: unknown): void {
  const promise = (command as { promise?: unknown } | null)?.promise;
  if (!(promise instanceof Promise)) {
    span.end();
    return;
  }
  promise.then(
    () => {
      span.end();
    },
    () => {
      span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
    },
  );
}

// Wraps client.sendCommand. Returns the same client. An error in the span code does not change
// the command.
export function traceRedis<
  T extends { sendCommand(command: RedisCommandLike, ...rest: unknown[]): unknown },
>(client: T): T {
  const original = Reflect.get(client, 'sendCommand') as (
    this: unknown,
    command: RedisCommandLike,
    ...rest: unknown[]
  ) => unknown;
  const traced = function (this: unknown, command: RedisCommandLike, ...rest: unknown[]): unknown {
    let span: Span | undefined;
    try {
      span = startRedisSpan(command);
    } catch {
      span = undefined;
    }
    const result = original.call(this, command, ...rest);
    try {
      if (span !== undefined) endRedisSpan(span, command);
    } catch {
      // The command goes on with no span.
    }
    return result;
  };
  client.sendCommand = traced;
  return client;
}
