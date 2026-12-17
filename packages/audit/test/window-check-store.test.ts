// R1-43: the windowed chain check with the write-once store (S3 with Object Lock). No key can
// remove or change a daily summary, and the check reads the oldest version of each summary key.
// A summary in the bucket does not change the check of R1-41 (no window). Each test uses a new
// bucket.
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  PutObjectCommand,
  PutObjectRetentionCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { startAuditWorld, type AuditWorld } from '@prb/test-world';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createS3AuditStore,
  runAuditDailyCopy,
  summaryBytes,
  summaryKey,
  type AuditChainCheckEntry,
  type AuditStore,
  type AuditTable,
} from '../src/index.js';
import { CENTRAL, DRIVE_A, DRIVE_B } from './support/audit-reset.js';
import {
  ANCHOR_TABLES,
  RETENTION_DAYS,
  lastLinked,
  listVersions,
  runAnchor,
  runCheck,
  stateK,
  summaryObjects,
  type CheckRun,
} from './support/anchor-world.js';
import { hashesOf, nonceOf, runWindowCheck } from './support/window-world.js';

const DATABASES = [CENTRAL, DRIVE_A, DRIVE_B];
const CHECK_AT = '2026-12-09T00:30:00+05:30';
const NOOP_LOGGER = { info: () => undefined, error: () => undefined };

let world: AuditWorld;
let s3: StartedObjectStore;
let root: S3Client;
let worker: S3Client;
let buckets = 0;

function s3Client(keys: { accessKeyId: string; secretAccessKey: string }): S3Client {
  return new S3Client({
    endpoint: s3.endpoint,
    region: s3.region,
    credentials: keys,
    forcePathStyle: true,
  });
}

beforeAll(async () => {
  [world, s3] = await Promise.all([startAuditWorld(), startObjectStore()]);
  root = s3Client(s3.rootKeys);
  worker = s3Client(s3.workerKeys);
});

afterAll(async () => {
  root.destroy();
  worker.destroy();
  await Promise.all([s3.stop(), world.stop()]);
});

async function fresh(): Promise<{ bucket: string; store: AuditStore }> {
  buckets += 1;
  const bucket = `prb-window-${String(buckets)}`;
  await root.send(new CreateBucketCommand({ Bucket: bucket, ObjectLockEnabledForBucket: true }));
  const store = createS3AuditStore({
    bucket,
    endpoint: s3.endpoint,
    region: s3.region,
    accessKeyId: s3.workerKeys.accessKeyId,
    secretAccessKey: s3.workerKeys.secretAccessKey,
  });
  return { bucket, store };
}

function isChange(database: string, table: AuditTable): boolean {
  return database === DRIVE_A && table === 'audit_change';
}

function entry(
  database: string,
  table: AuditTable,
  fields: Partial<AuditChainCheckEntry>,
): AuditChainCheckEntry {
  return {
    database,
    table,
    status: 'ok',
    checkedRows: 0,
    lastSeq: null,
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
    ...fields,
  };
}

// The 6 entries of state K after the runs: DA as given, the other 5 tables ok from seq 5.
function expectedK(da: AuditChainCheckEntry): AuditChainCheckEntry[] {
  return DATABASES.flatMap((database) =>
    ANCHOR_TABLES.map((table) =>
      isChange(database, table)
        ? da
        : entry(database, table, { firstCheckedSeq: 5, checkedRows: 1, lastSeq: 5 }),
    ),
  );
}

function expectEntries(run: CheckRun, entries: readonly AuditChainCheckEntry[]): void {
  expect(run.error).toBeUndefined();
  expect(run.entries).toEqual(entries);
}

describe('the windowed chain check with the write-once store', () => {
  it('TC-R1-43-09 no key can remove or change a summary, and the check reads its oldest version', async () => {
    const { bucket, store } = await fresh();
    const { r10, r11 } = await stateK(world, store);
    expect(r10.error).toBeUndefined();
    expect(r11.error).toBeUndefined();
    expect((await runAnchor(world, store, '2026-12-08T01:05:00+05:30')).error).toBeUndefined();
    await runAuditDailyCopy({
      centralDatabaseUrl: world.appUrl,
      logger: NOOP_LOGGER,
      now: () => new Date('2026-12-08T01:00:00+05:30'),
      store,
      retentionDays: RETENTION_DAYS,
    });
    expect((await runAnchor(world, store, '2026-12-09T00:05:00+05:30')).error).toBeUndefined();
    const [first] = await summaryObjects(root, bucket);
    expect(first).toBeDefined();
    const y = first?.key ?? '';
    const versionId = first?.versionId ?? '';
    const ok = expectedK(
      entry(DRIVE_A, 'audit_change', { firstCheckedSeq: 40, checkedRows: 1, lastSeq: 40 }),
    );
    const expectOk = async (): Promise<void> => {
      expectEntries(await runWindowCheck(world, store, CHECK_AT, 1), ok);
    };
    await expectOk();

    const h40 = (await lastLinked(world, DRIVE_A, 'audit_change')).hash ?? '';
    const changed = summaryBytes(
      '2026-12-07',
      [{ database: DRIVE_A, table: 'audit_change', seq: 40n, hash: 'a'.repeat(64) }],
      2,
    );
    expect(h40).not.toBe('a'.repeat(64));
    for (const [index, client] of [worker, root].entries()) {
      // (1) Delete the version of Y.
      await expect(
        client.send(new DeleteObjectCommand({ Bucket: bucket, Key: y, VersionId: versionId })),
      ).rejects.toMatchObject({ name: 'AccessDenied' });
      await expectOk();
      // (2) Put retention GOVERNANCE on Y.
      await expect(
        client.send(
          new PutObjectRetentionCommand({
            Bucket: bucket,
            Key: y,
            VersionId: versionId,
            Retention: { Mode: 'GOVERNANCE', RetainUntilDate: new Date('2037-01-01T00:00:00Z') },
          }),
        ),
      ).rejects.toMatchObject({ name: 'AccessDenied' });
      await expectOk();
      // (3) A delete marker on Y.
      const marker = await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: y }));
      expect(marker.DeleteMarker).toBe(true);
      expect((await listVersions(root, bucket, 'audit-anchor-day/')).markers).toBe(index + 1);
      await expectOk();
      // (4) A new version at Y with the point of DA seq 40 and 64 times a.
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: y, Body: changed }));
      await expectOk();
    }
    const kept = (await summaryObjects(root, bucket)).find((o) => o.versionId === versionId);
    expect(kept?.bytes).toEqual(first?.bytes);
    expect(kept?.mode).toBe('COMPLIANCE');
    expect(kept?.retainUntil?.toISOString()).toBe(first?.retainUntil?.toISOString());

    // (5) With the worker keys: a new summary key of 2026-12-07 with the point of DA seq 38.
    const h38 = (await hashesOf(world, DRIVE_A, 'audit_change')).get(38) ?? '';
    await worker.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: summaryKey('2026-12-07', nonceOf(38)),
        Body: summaryBytes(
          '2026-12-07',
          [{ database: DRIVE_A, table: 'audit_change', seq: 38n, hash: h38 }],
          2,
        ),
      }),
    );

    expectEntries(
      await runWindowCheck(world, store, CHECK_AT, 1),
      expectedK(
        entry(DRIVE_A, 'audit_change', {
          status: 'broken',
          reason: 'anchor_mismatch',
          firstBrokenSeq: 38,
          firstCheckedSeq: 38,
          checkedRows: 3,
          lastSeq: 40,
        }),
      ),
    );
  }, 180_000);

  it('TC-R1-43-24 (bucket) a summary in the bucket does not change the R1-41 check', async () => {
    const { bucket, store } = await fresh();
    const { r10, r11 } = await stateK(world, store);
    expect(r10.error).toBeUndefined();
    expect(r11.error).toBeUndefined();
    expect((await runAnchor(world, store, '2026-12-08T01:05:00+05:30')).error).toBeUndefined();
    expect(await summaryObjects(root, bucket)).toHaveLength(1);

    const run = await runCheck(world, store, '2026-12-08T01:30:00+05:30');

    expectEntries(
      run,
      DATABASES.flatMap((database) =>
        ANCHOR_TABLES.map((table) => {
          const rows = isChange(database, table) ? 40 : 5;
          return entry(database, table, { checkedRows: rows, lastSeq: rows });
        }),
      ),
    );
  });
});
