// The spans of the summary jobs (R1-40): the trace of a failed job in its log line, a new trace
// for each scheduled run, 1 span for each drive of the copy with no personal data, and no change
// of the outbox and of the migrations (no migration in R1-40, TC-R1-40-47 is deferred).
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import type { SummaryHooks } from '@prb/summary';
import { startTelemetry, withSpan, withTraceCarrier, type TelemetryMemory } from '@prb/telemetry';
import {
  APP,
  CTX_C,
  driveDb,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
} from '@prb/test-world';
import { notifyTestEnv, startRedis, type StartedService } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import { QUEUES, SUMMARY_JOBS } from '../src/queues.js';
import { startWorker } from '../src/worker.js';
import { LogCapture } from './log-capture.js';

const run = promisify(execFile);
const OFF = {
  exporter: 'none',
  endpoint: null,
  metricIntervalMs: 60000,
  warnDisabled: false,
} as const;
const telemetry = startTelemetry(OFF, { serviceName: 'prb-worker', exporter: 'memory' });
const memory = telemetry.memory as TelemetryMemory;
const DRIVE_A = driveDb('drive_a');
const NAME_EN = 'RAHIM SK';
const NAME_BN = 'রহিম শেখ';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const MIGRATIONS = join(ROOT, 'packages/db/migrations');

let redis: StartedService;
let world: AuditWorld;
const closers: (() => Promise<unknown>)[] = [];

beforeAll(async () => {
  [redis, world] = await Promise.all([startRedis(), startAuditWorld()]);
});

afterAll(async () => {
  await telemetry.shutdown();
  await Promise.all([redis.stop(), world.stop()]);
});

beforeEach(() => {
  memory.clear();
});

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

// The worker environment of summary-jobs.test.ts.
function workerEnv(changes: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: world.appUrl,
    REDIS_URL: redis.url,
    LOG_LEVEL: 'info',
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
    AUDIT_RETENTION_DAYS: '3650',
    ...notifyTestEnv(),
    ...changes,
  };
}

async function setup(
  options: { schedule?: boolean; env?: Record<string, string>; hooks?: SummaryHooks } = {},
) {
  const config = loadWorkerConfig(workerEnv(options.env));
  const prefix = `t40-${randomUUID().slice(0, 8)}`;
  const log = new LogCapture();
  const worker = await startWorker(config, {
    prefix,
    schedule: options.schedule ?? false,
    logStream: log,
    telemetry,
    ...(options.hooks === undefined ? {} : { summaryHooks: options.hooks }),
  });
  const connection = new Redis(redis.url, { maxRetriesPerRequest: null });
  const queue = new Queue(QUEUES.summaryCopy, { connection, prefix });
  const events = new QueueEvents(QUEUES.summaryCopy, { connection: { url: redis.url }, prefix });
  await events.waitUntilReady();
  closers.push(
    () => connection.quit(),
    () => queue.close(),
    () => events.close(),
    () => worker.close(),
  );
  return { log, queue, events };
}

// 1 audited insert of an application as prb_app (as the R1-04 worker tests make it), with the
// name and the candidate of the test.
async function insertApplication(
  applicationNo: string,
  name: string,
  candidateId: string | null,
): Promise<void> {
  await withLogin(world, APP, DRIVE_A, async (client) => {
    await client.query('begin');
    try {
      await client.query(
        "select pg_catalog.set_config('prb.actor_id', $1, true), pg_catalog.set_config('prb.actor_role', $2, true), pg_catalog.set_config('prb.ip', $3, true), pg_catalog.set_config('prb.device', '', true), pg_catalog.set_config('prb.request_id', $4, true), pg_catalog.set_config('prb.reason', '', true), pg_catalog.set_config('prb.order_no', '', true)",
        [CTX_C.actorId, CTX_C.actorRole, CTX_C.ip, CTX_C.requestId],
      );
      await client.query(
        "insert into application (application_no, name, candidate_id, state, stage) values ($1, $2, $3, 'submitted', 'application')",
        [applicationNo, name, candidateId],
      );
      await client.query(
        'insert into public.audit_event (actor_id, actor_role, action, object_type, object_id, ip, request_id) values ($1, $2, $3, $4, $5, $6::inet, $7)',
        [
          CTX_C.actorId,
          CTX_C.actorRole,
          CTX_C.action,
          CTX_C.objectType,
          applicationNo,
          CTX_C.ip,
          CTX_C.requestId,
        ],
      );
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  });
}

function copyConsumers(): ReadableSpan[] {
  return memory.spans.filter(
    (s) =>
      s.kind === SpanKind.CONSUMER &&
      s.attributes['messaging.destination.name'] === QUEUES.summaryCopy &&
      s.attributes['prb.job.name'] === SUMMARY_JOBS.copy,
  );
}

async function until(check: () => boolean, limitMs = 20_000): Promise<void> {
  const end = Date.now() + limitMs;
  while (!check()) {
    if (Date.now() > end) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function spanText(span: ReadableSpan): string {
  return JSON.stringify([span.attributes, span.events, span.links, span.resource.attributes]);
}

function filesOf(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesOf(path) : [relative(ROOT, path)];
  });
}

describe('the spans of the summary jobs', () => {
  it('TC-R1-40-24 the line of a failed summary job has the trace of its CONSUMER span', async () => {
    await world.stateA();
    await insertApplication('A-0001', NAME_EN, 'C-0001');
    const s = await setup({
      hooks: {
        beforeCentralWrite: () => Promise.reject(new Error('hook_failed')),
      },
    });
    const job = await s.queue.add(SUMMARY_JOBS.copy, {});
    await expect(job.waitUntilFinished(s.events, 45_000)).rejects.toThrow();
    await until(
      () =>
        copyConsumers().length > 0 &&
        s.log.parsed().some((line) => line.event === 'summary_job_failed'),
    );
    const line = s.log.parsed().find((l) => l.event === 'summary_job_failed');
    const spans = copyConsumers();
    expect(spans).toHaveLength(1);
    const c = spans[0] as ReadableSpan;
    expect(line?.trace_id).toBe(c.spanContext().traceId);
    expect(c.status.code).toBe(SpanStatusCode.ERROR);
  });

  it('TC-R1-40-39 each scheduled run has its own trace', async () => {
    await world.stateA();
    await setup({ schedule: true, env: { SUMMARY_COPY_INTERVAL_SECONDS: '1' } });
    await until(() => copyConsumers().length >= 2, 30_000);
    const spans = copyConsumers().slice(0, 2);
    expect(spans).toHaveLength(2);
    for (const span of spans) expect(span.parentSpanContext).toBeUndefined();
    const [first, second] = spans as [ReadableSpan, ReadableSpan];
    expect(first.spanContext().traceId).not.toBe(second.spanContext().traceId);
  });

  it('TC-R1-40-46 the outbox and the migrations do not change', async () => {
    await world.stateA();
    await withTraceCarrier(
      {},
      'test.request',
      () => withSpan('test.insert', {}, () => insertApplication('A-0001', NAME_EN, 'C-0001')),
      telemetry,
    );
    const { payload, columns, check } = await withAdmin(world, DRIVE_A, async (admin) => {
      const row = await admin.query<{ payload: Record<string, unknown> }>(
        'select payload from summary_outbox order by id desc limit 1',
      );
      const cols = await admin.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'summary_outbox' order by ordinal_position",
      );
      const def = await admin.query<{ def: string }>(
        "select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'summary_outbox_payload_check'",
      );
      return {
        payload: row.rows[0]?.payload ?? {},
        columns: cols.rows.map((r) => r.column_name),
        check: def.rows[0]?.def ?? '',
      };
    });
    expect(Object.keys(payload).sort()).toEqual(
      [
        'application_id',
        'application_no',
        'candidate_id',
        'application_state',
        'payment_state',
        'current_stage',
        'changed_at',
        'version',
        'deleted',
        // R1-84 and R1-86 (drive 0039).
        'edit_count',
        'config_version',
      ].sort(),
    );
    expect(columns).toEqual([
      'id',
      'application_id',
      'version',
      'payload',
      'created_at',
      'processed_at',
    ]);
    expect(check).not.toBe('');
    expect(check).not.toContain('trace');

    const files = filesOf(MIGRATIONS).sort();
    const remote = await run('git', ['rev-parse', '--verify', '--quiet', 'origin/main'], {
      cwd: ROOT,
    }).then(
      () => true,
      () => false,
    );
    if (remote) {
      const { stdout } = await run(
        'git',
        ['ls-tree', '-r', '--name-only', 'origin/main', '--', 'packages/db/migrations'],
        { cwd: ROOT },
      );
      // Each migration of main stays, with its name. A later item may add a migration (R1-14).
      expect(files).toEqual(expect.arrayContaining(stdout.split('\n').filter(Boolean)));
    }
    for (const file of files) {
      for (const text of [file, readFileSync(join(ROOT, file), 'utf8')]) {
        expect(text).not.toContain('traceparent');
        expect(text).not.toContain('trace_id');
      }
    }
  });

  it('TC-R1-40-48 the summary copy has 1 span for each drive and no personal data', async () => {
    await world.stateA();
    await insertApplication('A-0001', NAME_EN, 'C-0001');
    await insertApplication('A-0002', NAME_BN, 'C-0002');
    await insertApplication('A-0003', 'Test A-0003', null);
    const s = await setup();
    const job = await s.queue.add(SUMMARY_JOBS.copy, {});
    const result = (await job.waitUntilFinished(s.events, 45_000)) as {
      entries: { drive: string; processed: number }[];
    };
    expect(result.entries.find((e) => e.drive === 'drive_a')?.processed).toBe(3);
    await until(() => copyConsumers().length > 0);
    const consumers = copyConsumers();
    expect(consumers).toHaveLength(1);
    const c = consumers[0] as ReadableSpan;
    const { traceId, spanId } = c.spanContext();
    const drives = memory.spans.filter((span) => span.name === 'summary.copy.drive');
    expect(drives).toHaveLength(2);
    for (const span of drives) expect(span.parentSpanContext?.spanId).toBe(spanId);
    expect(drives.map((span) => span.attributes['prb.drive']).sort()).toEqual([
      'drive_a',
      'drive_b',
    ]);
    const driveA = drives.find((span) => span.attributes['prb.drive'] === 'drive_a');
    expect(driveA?.attributes['prb.summary.processed']).toBe(3);
    const trace = memory.spans.filter((span) => span.spanContext().traceId === traceId);
    expect(trace.some((span) => span.attributes['db.system.name'] === 'postgresql')).toBe(true);
    for (const span of trace) {
      const text = spanText(span);
      for (const value of [
        'A-0001',
        'A-0002',
        'A-0003',
        'C-0001',
        'C-0002',
        'Rahim Sk',
        NAME_EN,
        NAME_BN,
      ]) {
        expect(text).not.toContain(value);
      }
    }
  });
});
