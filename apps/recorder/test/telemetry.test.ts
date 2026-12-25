// The telemetry of the recorder (R1-108, design §17.1): 1 span for each run, 1 counter of the runs
// by their result, and the trace identifier in the log lines. No attribute has personal data or a
// text of a draft.
import { SpanStatusCode } from '@opentelemetry/api';
import { startTelemetry, type TelemetryMemory } from '@prb/telemetry';
import { RECORDER } from '@prb/test-world';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startRecorder, type RunningRecorder } from '../src/app.js';
import { LogCapture } from './log-capture.js';
import { NEW_CODE, startRecorderWorld, type RecorderWorld } from './recorder-world.js';

const OFF = {
  exporter: 'none',
  endpoint: null,
  metricIntervalMs: 60_000,
  warnDisabled: false,
} as const;
const telemetry = startTelemetry(OFF, { serviceName: 'prb-recorder', exporter: 'memory' });
const memory = telemetry.memory as TelemetryMemory;

let w: RecorderWorld;
const open: RunningRecorder[] = [];

beforeAll(async () => {
  w = await startRecorderWorld();
});

afterAll(async () => {
  await telemetry.shutdown();
  await w.stop();
});

beforeEach(async () => {
  await w.clean();
  memory.clear();
});

afterEach(async () => {
  for (const recorder of open.splice(0)) await recorder.close();
});

async function start(reserved: string[] = ['kp_cons_2028']) {
  const log = new LogCapture();
  const recorder = await startRecorder(
    {
      databaseUrl: w.pg.recorderUrl,
      reservedDriveCodes: new Set(reserved),
      logLevel: 'info',
      telemetry: OFF,
    },
    { logStream: log, idleMs: 50, faultMs: 50, telemetry },
  );
  open.push(recorder);
  return { recorder, log };
}

const runs = (result: string) =>
  memory.spans.filter(
    (span) => span.name === 'recorder.run' && span.attributes['prb.recorder.result'] === result,
  );

// The value of the counter for a result.
async function counted(result: string): Promise<number> {
  const point = (await memory.points()).find(
    ({ metric, attributes }) =>
      metric === 'prb.recorder.runs' && attributes['prb.recorder.result'] === result,
  );
  return point?.sum ?? 0;
}

const lineOf = (log: LogCapture, event: string) =>
  log.parsed().find((line) => line.event === event);

describe('the telemetry of the recorder', () => {
  it('TC-R1-108-146 a recorded request has 1 span, 1 count and the trace in its log line', async () => {
    const id = await w.sent();
    const { log } = await start();
    await expect.poll(() => runs('recorded').length, { timeout: 30_000 }).toBe(1);
    await expect.poll(() => runs('idle').length, { timeout: 10_000 }).toBeGreaterThan(0);

    const [span] = runs('recorded');
    // A root span: each run starts its own trace.
    expect(span?.parentSpanContext).toBeUndefined();
    expect(span?.attributes).toEqual({ 'prb.recorder.result': 'recorded' });
    expect(span?.status.code).toBe(SpanStatusCode.UNSET);
    const trace = span?.spanContext();
    expect(lineOf(log, 'recorder_request_done')).toMatchObject({
      requestId: id,
      trace_id: trace?.traceId,
      span_id: trace?.spanId,
    });
    // The queries of the run are in its trace.
    const queries = memory.spans.filter(
      (other) =>
        other.attributes['db.system.name'] === 'postgresql' &&
        other.parentSpanContext?.spanId === trace?.spanId,
    );
    expect(queries.length).toBeGreaterThan(3);

    expect(await counted('recorded')).toBe(1);
    // The sign of life: a run with no request counts too.
    expect(await counted('idle')).toBeGreaterThan(0);
    expect((await memory.points()).every(({ service }) => service === 'prb-recorder')).toBe(true);
  });

  it('TC-R1-108-146 (data) no span and no metric has a value of the request or of the draft', async () => {
    const id = await w.sent();
    await start();
    await expect.poll(() => runs('recorded').length, { timeout: 30_000 }).toBe(1);
    const row = await w.superuser(async (client) => {
      const result = await client.query<Record<string, string>>(
        'select r.reason, r.requested_by::text as sender, r.content_hash as hash, left(d.config, 60) as config from drive_config_record_request r join drive_config_draft d on d.id = r.draft_id where r.id = $1',
        [id],
      );
      return result.rows[0] ?? {};
    });
    const spans = memory.spans.map(({ name, attributes, events, status }) => ({
      name,
      attributes,
      events,
      status,
    }));
    const all = JSON.stringify([spans, await memory.points()]);
    const values = [...Object.values(row), id, NEW_CODE, RECORDER.password];
    expect(values).toHaveLength(7);
    for (const value of values) {
      expect(value.length).toBeGreaterThan(5);
      // JSON.stringify also escapes the quotes of the text in the span.
      expect(all).not.toContain(JSON.stringify(value).slice(1, -1));
    }
  });

  it('TC-R1-108-146 (refused) the span has the result code, and a refusal is no error', async () => {
    await w.sent();
    await start([NEW_CODE]);
    await expect.poll(() => runs('refused').length, { timeout: 30_000 }).toBe(1);
    const [span] = runs('refused');
    expect(span?.attributes).toEqual({
      'prb.recorder.result': 'refused',
      'prb.recorder.code': 'drive_code_reserved',
    });
    expect(span?.status.code).toBe(SpanStatusCode.UNSET);
    expect(await counted('refused')).toBe(1);
    expect(await counted('recorded')).toBe(0);
  });

  it('TC-R1-108-146 (fault) a run with a fault is an error, also with no connection at the start', async () => {
    const { log } = await start();
    await expect.poll(() => runs('idle').length, { timeout: 30_000 }).toBeGreaterThan(0);
    await w.superuser((client) => client.query('alter role prb_recorder nologin'));
    try {
      await w.superuser((client) =>
        client.query(
          "select pg_terminate_backend(pid) from pg_stat_activity where usename = 'prb_recorder'",
        ),
      );
      await expect.poll(() => runs('fault').length, { timeout: 30_000 }).toBeGreaterThan(0);
      const [span] = runs('fault');
      expect(span?.status).toEqual({ code: SpanStatusCode.ERROR });
      expect(lineOf(log, 'recorder_fault')?.trace_id).toBe(span?.spanContext().traceId);
      expect(await counted('fault')).toBeGreaterThan(0);

      for (const recorder of open.splice(0)) await recorder.close();
      memory.clear();
      await start();
      await expect.poll(() => counted('fault'), { timeout: 30_000 }).toBeGreaterThan(0);
      // No run started, so there is no span.
      expect(memory.spans.filter(({ name }) => name === 'recorder.run')).toEqual([]);
    } finally {
      await w.superuser((client) => client.query('alter role prb_recorder login'));
    }
  });
});
