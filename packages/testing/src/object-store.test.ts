import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetBucketVersioningCommand,
  GetObjectCommand,
  GetObjectLockConfigurationCommand,
  GetObjectRetentionCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
  PutObjectRetentionCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freePort } from './free-port.js';
import { startObjectStore, type StartedObjectStore } from './object-store.js';

let store: StartedObjectStore;
let hostPort = 0;

function client(keys: { accessKeyId: string; secretAccessKey: string }): S3Client {
  return new S3Client({
    endpoint: store.endpoint,
    region: store.region,
    credentials: keys,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

async function body(output: { Body?: { transformToString(): Promise<string> } }): Promise<string> {
  return (await output.Body?.transformToString()) ?? '';
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : String(error);
}

beforeAll(async () => {
  hostPort = await freePort();
  store = await startObjectStore({ hostPort });
}, 180_000);

afterAll(async () => {
  await store.stop();
});

describe('test S3 store', () => {
  it('TC-R1-03-68 the test S3 store keeps a locked object version', async () => {
    const root = client(store.rootKeys);
    await root.send(
      new CreateBucketCommand({ Bucket: 'prb-lock-probe', ObjectLockEnabledForBucket: true }),
    );
    const lock = await root.send(
      new GetObjectLockConfigurationCommand({ Bucket: 'prb-lock-probe' }),
    );
    expect(lock.ObjectLockConfiguration?.ObjectLockEnabled).toBe('Enabled');
    const versioning = await root.send(
      new GetBucketVersioningCommand({ Bucket: 'prb-lock-probe' }),
    );
    expect(versioning.Status).toBe('Enabled');

    const worker = client(store.workerKeys);
    const retainUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const first = await worker.send(
      new PutObjectCommand({
        Bucket: 'prb-lock-probe',
        Key: 'a.txt',
        Body: 'first',
        ObjectLockMode: 'COMPLIANCE',
        ObjectLockRetainUntilDate: retainUntil,
      }),
    );
    const firstVersion = first.VersionId;
    expect(firstVersion).toBeTruthy();

    for (const c of [worker, root]) {
      const earlier = new Date(retainUntil.getTime() - 60 * 60 * 1000);
      await expect(
        c.send(
          new DeleteObjectCommand({
            Bucket: 'prb-lock-probe',
            Key: 'a.txt',
            VersionId: firstVersion,
          }),
        ),
      ).rejects.toMatchObject({ name: 'AccessDenied' });
      await expect(
        c.send(
          new PutObjectRetentionCommand({
            Bucket: 'prb-lock-probe',
            Key: 'a.txt',
            VersionId: firstVersion,
            Retention: { Mode: 'COMPLIANCE', RetainUntilDate: earlier },
          }),
        ),
      ).rejects.toMatchObject({ name: 'AccessDenied' });
      await expect(
        c.send(
          new PutObjectRetentionCommand({
            Bucket: 'prb-lock-probe',
            Key: 'a.txt',
            VersionId: firstVersion,
            BypassGovernanceRetention: true,
            Retention: { Mode: 'COMPLIANCE', RetainUntilDate: earlier },
          }),
        ),
      ).rejects.toMatchObject({ name: 'AccessDenied' });
      const retention = await c.send(
        new GetObjectRetentionCommand({
          Bucket: 'prb-lock-probe',
          Key: 'a.txt',
          VersionId: firstVersion,
        }),
      );
      expect(retention.Retention?.Mode).toBe('COMPLIANCE');
      expect(retention.Retention?.RetainUntilDate?.getTime()).toBe(
        Math.floor(retainUntil.getTime() / 1000) * 1000,
      );
    }

    await worker.send(
      new PutObjectCommand({ Bucket: 'prb-lock-probe', Key: 'a.txt', Body: 'second' }),
    );
    const listed = await root.send(new ListObjectVersionsCommand({ Bucket: 'prb-lock-probe' }));
    const versions = (listed.Versions ?? []).filter((v) => v.Key === 'a.txt');
    expect(versions).toHaveLength(2);
    const firstEntry = versions.find((v) => v.VersionId === firstVersion);
    const otherEntry = versions.find((v) => v.VersionId !== firstVersion);
    expect(firstEntry).toBeDefined();
    expect(otherEntry?.IsLatest).toBe(true);
    expect(firstEntry?.IsLatest).toBe(false);
    const old = await root.send(
      new GetObjectCommand({ Bucket: 'prb-lock-probe', Key: 'a.txt', VersionId: firstVersion }),
    );
    expect(await body(old)).toBe('first');
  });

  it('TC-R1-03-76 the test S3 store tells that a bucket has no Object Lock', async () => {
    const root = client(store.rootKeys);
    await root.send(new CreateBucketCommand({ Bucket: 'prb-plain-probe' }));
    const result = await root
      .send(new GetObjectLockConfigurationCommand({ Bucket: 'prb-plain-probe' }))
      .then(
        (r) => r.ObjectLockConfiguration?.ObjectLockEnabled,
        (error: unknown) => errorName(error),
      );
    expect([undefined, 'ObjectLockConfigurationNotFoundError']).toContain(result);
  });

  it('TC-R1-03-68 (SSE) the test S3 store accepts a locked put with SSE-S3 and reads it after a restart', async () => {
    const root = client(store.rootKeys);
    await root.send(
      new CreateBucketCommand({ Bucket: 'prb-sse-probe', ObjectLockEnabledForBucket: true }),
    );
    const worker = client(store.workerKeys);
    const put = await worker.send(
      new PutObjectCommand({
        Bucket: 'prb-sse-probe',
        Key: 'e.txt',
        Body: 'encrypted',
        ObjectLockMode: 'COMPLIANCE',
        ObjectLockRetainUntilDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
        ChecksumAlgorithm: 'SHA256',
        ServerSideEncryption: 'AES256',
      }),
    );
    expect(put.ServerSideEncryption).toBe('AES256');
    const version = { Bucket: 'prb-sse-probe', Key: 'e.txt', VersionId: put.VersionId };
    const head = await root.send(new HeadObjectCommand(version));
    expect(head.ServerSideEncryption).toBe('AES256');
    // The key-encryption key stays with the container: the object is readable after a restart.
    await store.stopServer();
    await store.startServer();
    const got = await root.send(new GetObjectCommand(version));
    expect(got.ServerSideEncryption).toBe('AES256');
    expect(await body(got)).toBe('encrypted');
  });

  it('TC-R1-03-75 the test S3 store stops and starts with the same endpoint and data', async () => {
    const root = client(store.rootKeys);
    await root.send(new CreateBucketCommand({ Bucket: 'prb-restart-probe' }));
    await root.send(
      new PutObjectCommand({ Bucket: 'prb-restart-probe', Key: 'k.txt', Body: 'kept' }),
    );
    const endpoint = store.endpoint;
    await store.stopServer();
    await expect(
      root.send(new PutObjectCommand({ Bucket: 'prb-restart-probe', Key: 'x', Body: 'x' })),
    ).rejects.toBeInstanceOf(Error);
    await store.startServer();
    expect(store.endpoint).toBe(endpoint);
    const got = await root.send(
      new GetObjectCommand({ Bucket: 'prb-restart-probe', Key: 'k.txt' }),
    );
    expect(await body(got)).toBe('kept');
  });

  it('TC-R1-15-19 (store) the test S3 store has the files bucket with no Object Lock and a files identity', async () => {
    expect(store.endpoint).toContain(`:${String(hostPort)}`);
    const root = client(store.rootKeys);
    const lock = await root
      .send(new GetObjectLockConfigurationCommand({ Bucket: store.filesBucket }))
      .then(
        (r) => r.ObjectLockConfiguration?.ObjectLockEnabled,
        (error: unknown) => errorName(error),
      );
    expect([undefined, 'ObjectLockConfigurationNotFoundError']).toContain(lock);
    const files = client(store.filesKeys);
    await files.send(
      new PutObjectCommand({ Bucket: store.filesBucket, Key: 'k.txt', Body: 'files' }),
    );
    const got = await files.send(new GetObjectCommand({ Bucket: store.filesBucket, Key: 'k.txt' }));
    expect(await body(got)).toBe('files');
    await root.send(new CreateBucketCommand({ Bucket: 'prb-other-probe' }));
    await expect(
      files.send(new PutObjectCommand({ Bucket: 'prb-other-probe', Key: 'k.txt', Body: 'no' })),
    ).rejects.toMatchObject({ name: 'AccessDenied' });
  });
});
