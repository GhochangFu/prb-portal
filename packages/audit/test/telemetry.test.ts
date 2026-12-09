// The Kysely instance of openDatabase of @prb/audit makes PostgreSQL client spans (R1-40, planner
// decision P2).
import { SpanKind } from '@opentelemetry/api';
import { startTelemetry, withTraceCarrier, type TelemetryMemory } from '@prb/telemetry';
import { startPostgres, type StartedService } from '@prb/testing';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, parseConnectionUrl } from '../src/index.js';

let postgres: StartedService;
const M = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  { serviceName: 'prb-worker', exporter: 'memory' },
);
const memory = M.memory as TelemetryMemory;

beforeAll(async () => {
  postgres = await startPostgres();
});

afterAll(async () => {
  await M.shutdown();
  await postgres.stop();
});

describe('the client spans of @prb/audit', () => {
  it('TC-R1-40-92 (audit) a query of openDatabase makes 1 pg CLIENT span with no value', async () => {
    memory.clear();
    const db = openDatabase<unknown>(parseConnectionUrl(postgres.url), 1);
    try {
      await withTraceCarrier(
        {},
        'job',
        async () => {
          await sql`select ${'234123412346'}::text as v`.execute(db);
        },
        M,
      );
    } finally {
      await db.destroy();
    }
    const job = memory.spans.find((s) => s.name === 'job');
    const clients = memory.spans.filter((s) => s.kind === SpanKind.CLIENT);
    expect(clients.map((s) => [s.name, s.attributes])).toEqual([
      ['SELECT', { 'db.system.name': 'postgresql', 'db.query.text': 'select $1::text as v' }],
    ]);
    expect(clients[0]?.parentSpanContext?.spanId).toBe(job?.spanContext().spanId);
  });
});
