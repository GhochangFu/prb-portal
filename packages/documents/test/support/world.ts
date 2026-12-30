// A test support file (not a test): the world of the job tests of @prb/documents. 1 PostgreSQL
// server (startAuditWorld, state A: the drives drive_a and drive_b), 1 SeaweedFS (startObjectStore),
// a store of the file keys for the jobs and a store of the root keys for the setup, and a log
// capture. Each test starts with no application, no document and no account. The helpers change
// the rows as the superuser with the triggers off (a test setup, no audit row).
import { createHash, randomUUID } from 'node:crypto';
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { createFileStore, loadFilesConfig, type FileStore } from '@prb/files';
import {
  TEMPLATES,
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  createNotifier,
  loadNotifyConfig,
  openNotificationQueue,
  startNotificationWorker,
  type EmailMessage,
  type Notifier,
  type SmsMessage,
} from '@prb/notify';
import { startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import {
  notifyTestEnv,
  startObjectStore,
  startOwnRedis,
  type OwnRedis,
  type StartedObjectStore,
} from '@prb/testing';
import { Redis } from 'ioredis';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import type { DocumentsLogger } from '../../src/jobs/pdf-job.js';
import { H4 } from '../../src/test-support/efr-seed.js';
import { H2 } from '../../src/test-support/legacy-seed.js';
import { A1, seedSubmittedApplication, type SeedOptions } from '../../src/test-support/seed.js';

export const DRIVE = 'drive_a';
export const DATABASE = 'prb_drive_drive_a';

export interface LogEntry {
  level: 'info' | 'warn' | 'error';
  fields: Record<string, unknown>;
  message: string | undefined;
}

export interface DocumentRow {
  id: string;
  application_id: string;
  kind: string;
  source_digest: string;
  template_code: string;
  template_version: number;
  language: string;
  object_key: string;
  size_bytes: number;
  sha256: string;
}

export interface EventRow {
  id: string;
  action: string;
  actor_id: string | null;
  actor_role: string;
  ip: string | null;
  object_type: string | null;
  object_id: string | null;
  new_value: unknown;
  old_value: unknown;
  request_id: string | null;
  txid: string;
}

export interface MessageRow {
  id: string;
  application_id: string;
  kind: string;
  channel: string;
  state: string;
  job_id: string | null;
  template_code: string;
}

export interface ChangeRow {
  table_name: string;
  operation: string;
  txid: string;
}

export type SeedInput = Omit<SeedOptions, 'candidate'> & {
  candidate?: Partial<SeedOptions['candidate']>;
};

export interface DocumentsWorld {
  audit: AuditWorld;
  objects: StartedObjectStore;
  /** The store of the file keys (the store of the jobs). */
  store: FileStore;
  /** The store of the root keys (the setup). */
  root: FileStore;
  logger: DocumentsLogger;
  logs: LogEntry[];
  seed(options?: SeedInput): Promise<{ applicationId: string; candidateId: string }>;
  documents(applicationId: string): Promise<DocumentRow[]>;
  /** The application_message rows of the application, SMS first. */
  messages(applicationId: string): Promise<MessageRow[]>;
  events(prefix: string): Promise<EventRow[]>;
  changes(table: string): Promise<ChangeRow[]>;
  objectAt(key: string): Promise<Uint8Array | undefined>;
  /** The count of the objects under documents/ in the files bucket. */
  documentObjectCount(): Promise<number>;
  setPrintState(
    candidateId: string,
    slot: 'photo' | 'signature',
    state: 'none' | 'made' | 'skipped' | 'failed',
  ): Promise<void>;
  setPayment(applicationId: string, value: string | null): Promise<void>;
  setPlace(applicationId: string, place: string): Promise<void>;
  /** Runs SQL on a database as the superuser with the triggers off. */
  sql<R extends object>(
    database: string,
    run: (client: pg.Client) => Promise<{ rows: unknown[] }>,
  ): Promise<R[]>;
  /** No log line and no audit value of the test holds a candidate value, a key or a PDF part. */
  expectNoCandidateValue(): Promise<void>;
}

/** The values that no log line and no audit value may hold (R1-17, R1-76 and R1-88). */
export const CANDIDATE_VALUES = [
  'ANANYA',
  'SUBHAS',
  'রাহুল',
  '9876610001',
  'ananya@example.test',
  'WC24000001',
  'Kolkata',
  'কলকাতা',
  'documents/',
  'files/',
  'print/',
  'X-Amz-',
  '%PDF',
  '<html',
  'data:image',
  // R1-76: the values of the legacy candidates F1 to F4, their security marks and the key.
  'PRIYA',
  'GOUTAM',
  'MITA',
  '9876500002',
  'priya.sen@example.test',
  'TV26000001',
  'PC990731HN',
  'TV26000001FC990731',
  H2,
  'Testpur',
  'Test Para Road',
  'Sample Lane',
  'NCO-TEST-0042',
  'Test Municipality',
  'fake-application-pdf-checksum-key',
  // R1-88: the values of the EFR candidates E1 to E4 and ELONG, their security marks and lines.
  'BIKASH',
  'RABHA',
  'MANIK',
  'SITA',
  '9876500011',
  'bikash.rabha@example.test',
  'EF270000',
  'BT030415NA',
  H4,
  'WB-TEST-0099',
  'WB-OLD-0001',
  'WB-SECRET-VALUE',
  '14/04/2031',
  '2031-04-14',
  'কালচিনি',
  '168.5',
];

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('base64');
}

export { sha256 };

// Registers the hooks of the test file. The returned function gives the world.
export function useDocumentsWorld(): () => DocumentsWorld {
  let audit: AuditWorld | undefined;
  let objects: StartedObjectStore | undefined;
  let store: FileStore | undefined;
  let root: FileStore | undefined;
  let world: DocumentsWorld | undefined;

  beforeAll(async () => {
    const [pgWorld, s3] = await Promise.all([startAuditWorld(), startObjectStore()]);
    audit = pgWorld;
    objects = s3;
    await pgWorld.stateA();
    const files = loadFilesConfig({
      NODE_ENV: 'test',
      FILES_S3_BUCKET: s3.filesBucket,
      FILES_S3_ENDPOINT: s3.endpoint,
      FILES_S3_PUBLIC_ENDPOINT: s3.endpoint,
      FILES_S3_REGION: s3.region,
      FILES_S3_ACCESS_KEY_ID: s3.filesKeys.accessKeyId,
      FILES_S3_SECRET_ACCESS_KEY: s3.filesKeys.secretAccessKey,
    });
    store = createFileStore(files, { connectionTimeoutMs: 1000, requestTimeoutMs: 5000 });
    root = createFileStore({ ...files, s3: { ...files.s3, ...s3.rootKeys } });
  });

  afterAll(async () => {
    store?.close();
    root?.close();
    await audit?.stop();
    await objects?.stop();
  });

  beforeEach(async () => {
    if (audit === undefined || objects === undefined || store === undefined || root === undefined) {
      throw new Error('the world is not ready');
    }
    const pgWorld = audit;
    const s3 = objects;
    const rootStore = root;
    for (const database of [DATABASE, 'prb_drive_drive_b']) {
      await pgWorld.guardOff(database, (client) =>
        client.query(
          'delete from application_draft_pdf; delete from document_todo; delete from application_message; delete from application_document; delete from application_edit; delete from application_draft; delete from application; delete from application_file',
        ),
      );
    }
    await pgWorld.guardOff('prb_central', (client) =>
      client.query('delete from public.candidate_account'),
    );
    const baseline = await withAdmin(pgWorld, DATABASE, async (client) => {
      const result = await client.query<{ event: string; change: string }>(
        'select (select coalesce(max(id), 0)::text from audit_event) as event, (select coalesce(max(id), 0)::text from audit_change) as change',
      );
      return result.rows[0] ?? { event: '0', change: '0' };
    });
    const logs: LogEntry[] = [];
    const push =
      (level: LogEntry['level']) =>
      (fields: object, message?: string): void => {
        logs.push({ level, fields: { ...(fields as Record<string, unknown>) }, message });
      };
    const logger: DocumentsLogger = {
      info: push('info'),
      warn: push('warn'),
      error: push('error'),
    };
    const sql = async <R extends object>(
      database: string,
      run: (client: pg.Client) => Promise<{ rows: unknown[] }>,
    ): Promise<R[]> =>
      pgWorld.guardOff(database, async (client: pg.Client) => (await run(client)).rows as R[]);

    world = {
      audit: pgWorld,
      objects: s3,
      store,
      root: rootStore,
      logger,
      logs,
      seed: (options = {}) =>
        seedSubmittedApplication(
          { audit: pgWorld, store: rootStore },
          { ...options, candidate: { ...A1, ...options.candidate } },
        ),
      documents: (applicationId) =>
        sql<DocumentRow>(DATABASE, (client) =>
          client.query(
            'select id::text as id, application_id::text as application_id, kind, source_digest, template_code, template_version, language, object_key, size_bytes, sha256 from application_document where application_id = $1::bigint order by id',
            [applicationId],
          ),
        ),
      messages: (applicationId) =>
        sql<MessageRow>(DATABASE, (client) =>
          client.query(
            "select id::text as id, application_id::text as application_id, kind, channel, state, job_id::text as job_id, template_code from application_message where application_id = $1::bigint order by case channel when 'sms' then 0 else 1 end",
            [applicationId],
          ),
        ),
      events: (prefix) =>
        sql<EventRow>(DATABASE, (client) =>
          client.query(
            "select id::text as id, action, actor_id, actor_role, host(ip) as ip, object_type, object_id, new_value, old_value, request_id, txid::text as txid from audit_event where id > $1::bigint and action like $2 || '%' order by id",
            [baseline.event, prefix],
          ),
        ),
      changes: (table) =>
        sql<ChangeRow>(DATABASE, (client) =>
          client.query(
            'select table_name, operation, txid::text as txid from audit_change where id > $1::bigint and table_name = $2 order by id',
            [baseline.change, table],
          ),
        ),
      objectAt: (key) => rootStore.read(key, 50_000_000),
      async documentObjectCount() {
        const client = new S3Client({
          endpoint: s3.endpoint,
          region: s3.region,
          credentials: s3.rootKeys,
          forcePathStyle: true,
        });
        try {
          let count = 0;
          let token: string | undefined;
          do {
            const page = await client.send(
              new ListObjectsV2Command({
                Bucket: s3.filesBucket,
                Prefix: 'documents/',
                ContinuationToken: token,
              }),
            );
            count += page.KeyCount ?? 0;
            token = page.NextContinuationToken;
          } while (token !== undefined);
          return count;
        } finally {
          client.destroy();
        }
      },
      async setPrintState(candidateId, slot, state) {
        const rows = await sql<{ upload_id: string; object_key: string }>(DATABASE, (client) =>
          client.query(
            "select upload_id, object_key from application_file where candidate_id = $1 and slot = $2 and state = 'checked'",
            [candidateId, slot],
          ),
        );
        const row = rows[0];
        if (row === undefined) throw new Error('no file row');
        if (state === 'made') {
          const original = await rootStore.read(row.object_key, 10_000_000);
          if (original === undefined) throw new Error('no object');
          // A print copy with other bytes than the original: the last byte changes.
          const copy = Uint8Array.from(original);
          copy[copy.length - 1] = (copy.at(-1) ?? 0) ^ 0xff;
          const key = `print/${DRIVE}/${row.upload_id}`;
          await rootStore.put(key, copy, 'image/jpeg');
          await sql(DATABASE, (client) =>
            client.query(
              "update application_file set print_state = 'made', print_key = $3, print_size_bytes = $4, print_sha256 = $5 where candidate_id = $1 and slot = $2 and state = 'checked'",
              [candidateId, slot, key, copy.length, sha256(copy)],
            ),
          );
        } else {
          await sql(DATABASE, (client) =>
            client.query(
              "update application_file set print_state = $3, print_key = null, print_size_bytes = null, print_sha256 = null where candidate_id = $1 and slot = $2 and state = 'checked'",
              [candidateId, slot, state],
            ),
          );
        }
      },
      async setPayment(applicationId, value) {
        await sql(DATABASE, (client) =>
          client.query(
            "update application set payment_state = $2, fee = case when $2 = 'not_required' then 0 end where id = $1::bigint",
            [applicationId, value],
          ),
        );
      },
      async setPlace(applicationId, place) {
        await sql(DATABASE, (client) =>
          client.query('update application set place = $2 where id = $1::bigint', [
            applicationId,
            place,
          ]),
        );
      },
      sql,
      async expectNoCandidateValue() {
        const keys = await sql<{ key: string }>(DATABASE, (client) =>
          client.query(
            'select object_key as key from application_file union all select print_key from application_file where print_key is not null union all select object_key from application_document',
          ),
        );
        const events = await sql<{ value: unknown }>(DATABASE, (client) =>
          client.query(
            'select jsonb_build_array(new_value, old_value, object_id) as value from audit_event where id > $1::bigint',
            [baseline.event],
          ),
        );
        const texts = [
          JSON.stringify(logs),
          ...logs.map((entry) => entry.message ?? ''),
          JSON.stringify(events),
        ];
        for (const text of texts) {
          for (const value of [...CANDIDATE_VALUES, s3.endpoint, ...keys.map((row) => row.key)]) {
            expect(text, value).not.toContain(value);
          }
        }
      },
    };
  });

  afterEach(async () => {
    await world?.expectNoCandidateValue();
  });

  return () => {
    if (world === undefined) throw new Error('no world');
    return world;
  };
}

/** The real notifier on a BullMQ queue `notification` of an own Redis (TC-R1-17-43, -44). */
export interface NotificationQueueWorld {
  notifier: Notifier;
  /** The IDs of the jobs of the queue `notification`. */
  jobIds(): Promise<string[]>;
  /**
   * Starts `workers` notification workers with 1 fake SMS and 1 memory e-mail adapter, waits until
   * each job of the queue is completed or failed, and stops the workers.
   */
  sendAll(
    centralDatabaseUrl: string,
    workers: number,
  ): Promise<{ sms: SmsMessage[]; email: EmailMessage[]; failed: number; completed: number }>;
}

// Registers the hooks of an own Redis for the test file. Each test gets a new queue prefix.
export function useNotificationQueue(): () => NotificationQueueWorld {
  let own: OwnRedis | undefined;
  let world: NotificationQueueWorld | undefined;
  const closers: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    own = await startOwnRedis();
  });

  afterAll(async () => {
    await own?.stop();
  });

  beforeEach(() => {
    if (own === undefined) throw new Error('no Redis');
    const connection = new Redis(own.url, { maxRetriesPerRequest: null });
    const queue = openNotificationQueue({ connection, prefix: `test-${randomUUID()}` });
    closers.push(
      () => queue.close(),
      () => connection.quit(),
    );
    const config = loadNotifyConfig({ NODE_ENV: 'test', ...notifyTestEnv() });
    world = {
      notifier: createNotifier({
        queue,
        jobKey: config.notifyJobKey,
        attempts: config.attempts,
        backoffMs: config.backoffMs,
        templates: TEMPLATES,
      }),
      async jobIds() {
        const jobs = await queue.getJobs();
        return jobs.map((job) => job.id ?? '').sort();
      },
      async sendAll(centralDatabaseUrl, workers) {
        if (own === undefined) throw new Error('no Redis');
        const sms = createFakeSmsAdapter();
        const email = createMemoryEmailAdapter();
        const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
        const running: { close(): Promise<void> }[] = [];
        const connections: Redis[] = [];
        try {
          for (let index = 0; index < workers; index += 1) {
            const workerConnection = new Redis(own.url, { maxRetriesPerRequest: null });
            connections.push(workerConnection);
            running.push(
              await startNotificationWorker({
                connection: workerConnection,
                prefix: queue.opts.prefix ?? 'bull',
                centralDatabaseUrl,
                config,
                logger: silent,
                sms,
                email,
                templates: TEMPLATES,
              }),
            );
          }
          await expect
            .poll(
              async () => {
                const counts = await queue.getJobCounts('wait', 'active', 'delayed', 'prioritized');
                return Object.values(counts).reduce((sum, count) => sum + count, 0);
              },
              { timeout: 30_000, interval: 100 },
            )
            .toBe(0);
        } finally {
          for (const worker of running) await worker.close();
          for (const workerConnection of connections) await workerConnection.quit();
        }
        const counts = await queue.getJobCounts('completed', 'failed');
        return {
          sms: [...sms.sent],
          email: [...email.sent],
          failed: counts.failed ?? 0,
          completed: counts.completed ?? 0,
        };
      },
    };
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
    world = undefined;
  });

  return () => {
    if (world === undefined) throw new Error('no notification queue');
    return world;
  };
}
