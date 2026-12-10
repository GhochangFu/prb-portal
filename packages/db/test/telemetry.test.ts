// The Kysely instances of @prb/db make PostgreSQL client spans (R1-40, planner decision P2): the
// central database of openDatabase and each drive database of createDriveConnections.
import { SpanKind } from '@opentelemetry/api';
import { startTelemetry, withTraceCarrier, type TelemetryMemory } from '@prb/telemetry';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, parseConnectionUrl } from '../src/connection.js';
import { createDriveConnections, loadDriveConnectionsConfig } from '../src/index.js';
import { startWorld, type World } from './support/world.js';

let world: World;
const M = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  { serviceName: 'prb-worker', exporter: 'memory' },
);
const memory = M.memory as TelemetryMemory;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
});

afterAll(async () => {
  await M.shutdown();
  await world.stop();
});

describe('the client spans of @prb/db', () => {
  it('TC-R1-40-92 (db) the central and the drive databases make pg CLIENT spans with no value', async () => {
    memory.clear();
    const central = openDatabase(parseConnectionUrl(world.appUrl), 1);
    const drives = createDriveConnections(
      loadDriveConnectionsConfig({ CENTRAL_DATABASE_URL: world.appUrl }),
    );
    try {
      await withTraceCarrier(
        {},
        'job',
        async () => {
          await sql`select ${'234123412346'}::text as v`.execute(central);
          const drive = await drives.get('drive_a');
          await drive.selectFrom('application').select('application_no').execute();
        },
        M,
      );
    } finally {
      await central.destroy();
      await drives.destroyAll();
    }
    const job = memory.spans.find((s) => s.name === 'job');
    const clients = memory.spans.filter((s) => s.kind === SpanKind.CLIENT);
    const texts = clients.map((s) => String(s.attributes['db.query.text']));
    expect(texts).toEqual(
      expect.arrayContaining([
        'select $1::text as v',
        expect.stringContaining('from "application"'),
      ]),
    );
    for (const span of clients) {
      expect(span.attributes['db.system.name']).toBe('postgresql');
      expect(span.spanContext().traceId).toBe(job?.spanContext().traceId);
      expect(JSON.stringify(span.attributes)).not.toContain('234123412346');
    }
  });
});
