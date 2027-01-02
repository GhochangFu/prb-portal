// The scan result of an object in a real S3 store (R1-173, SeaweedFS in a container). The tests
// write the tag with the root login, as GuardDuty does in AWS.
import {
  CreateBucketCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
  PutObjectTaggingCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createFileStore,
  FileStorageError,
  loadFilesConfig,
  newObjectKey,
  SCAN_TAG_KEY,
  type FileStore,
} from '../src/index.js';
import { F1, sha } from '../src/test-support/index.js';

const VERSIONED = 'prb-files-versions';
let objects: StartedObjectStore;
let store: FileStore;
let root: S3Client;

function storeOf(changes: NodeJS.ProcessEnv = {}, options = {}): FileStore {
  return createFileStore(
    loadFilesConfig({
      NODE_ENV: 'test',
      FILES_S3_BUCKET: objects.filesBucket,
      FILES_S3_ENDPOINT: objects.endpoint,
      FILES_S3_PUBLIC_ENDPOINT: objects.endpoint,
      FILES_S3_REGION: objects.region,
      FILES_S3_ACCESS_KEY_ID: objects.filesKeys.accessKeyId,
      FILES_S3_SECRET_ACCESS_KEY: objects.filesKeys.secretAccessKey,
      ...changes,
    }),
    options,
  );
}

// The upload of a candidate: the signed link, with more headers when the test gives them.
async function upload(key: string, more: Record<string, string> = {}): Promise<Response> {
  const link = await store.presignPut({
    key,
    contentType: 'image/jpeg',
    sizeBytes: F1.length,
    sha256: sha(F1),
  });
  return fetch(link.url, { method: 'PUT', body: F1, headers: { ...link.headers, ...more } });
}

beforeAll(async () => {
  objects = await startObjectStore();
  store = storeOf();
  root = new S3Client({
    endpoint: objects.endpoint,
    region: objects.region,
    credentials: objects.rootKeys,
    forcePathStyle: true,
  });
}, 180_000);

afterAll(async () => {
  store.close();
  root.destroy();
  await objects.stop();
});

describe('scanOf', () => {
  it('TC-R1-173-04 no tag, each tag, and a second upload after a clean result', async () => {
    const key = newObjectKey('t_drive');
    expect((await upload(key)).status).toBe(200);
    expect(await store.scanOf(key)).toEqual({ result: 'pending' });
    for (const [value, result] of [
      ['THREATS_FOUND', 'threat'],
      ['UNSUPPORTED', 'unsupported'],
      ['ACCESS_DENIED', 'access_denied'],
      ['FAILED', 'failed'],
      ['SOMETHING_NEW', 'unknown'],
      ['NO_THREATS_FOUND', 'clean'],
    ] as const) {
      await objects.tagObject(key, { [SCAN_TAG_KEY]: value });
      expect(await store.scanOf(key), value).toEqual({ result });
    }
    expect((await upload(key)).status).toBe(200);
    expect(await store.scanOf(key)).toEqual({ result: 'pending' });
  });

  it('TC-R1-173-05 each failure is a FileStorageError with no key in its message', async () => {
    const missing = newObjectKey('t_drive');
    const refused = storeOf({ FILES_S3_SECRET_ACCESS_KEY: 'another-secret' });
    const silent = storeOf({ FILES_S3_ENDPOINT: 'http://127.0.0.1:1' }, { maxAttempts: 1 });
    try {
      const failures: [FileStore, AbortSignal | undefined, string | undefined][] = [
        [store, undefined, 'NoSuchKey'],
        [refused, undefined, 'SignatureDoesNotMatch'],
        [silent, undefined, undefined],
        [store, AbortSignal.abort(), 'AbortError'],
      ];
      for (const [s, signal, code] of failures) {
        const error: unknown = await s
          .scanOf(missing, signal === undefined ? {} : { signal })
          .catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(FileStorageError);
        expect((error as FileStorageError).message).toBe('file_storage_error');
        if (code !== undefined) expect((error as FileStorageError).code).toBe(code);
      }
    } finally {
      refused.close();
      silent.close();
    }
  });

  it('TC-R1-173-06 in a bucket with versioning, the result and the link are for 1 version', async () => {
    await root.send(new CreateBucketCommand({ Bucket: VERSIONED }));
    await root.send(
      new PutBucketVersioningCommand({
        Bucket: VERSIONED,
        VersioningConfiguration: { Status: 'Enabled' },
      }),
    );
    const s = storeOf({
      FILES_S3_BUCKET: VERSIONED,
      FILES_S3_ACCESS_KEY_ID: objects.rootKeys.accessKeyId,
      FILES_S3_SECRET_ACCESS_KEY: objects.rootKeys.secretAccessKey,
    });
    try {
      const object = { Bucket: VERSIONED, Key: newObjectKey('t_drive') };
      const first = await root.send(new PutObjectCommand({ ...object, Body: 'version 1' }));
      await root.send(
        new PutObjectTaggingCommand({
          ...object,
          Tagging: { TagSet: [{ Key: SCAN_TAG_KEY, Value: 'NO_THREATS_FOUND' }] },
        }),
      );
      const scan = await s.scanOf(object.Key);
      expect(scan).toEqual({ result: 'clean', versionId: first.VersionId });
      const versionId = scan.versionId ?? '';
      const link = await s.presignGet(object.Key, { versionId });

      const second = await root.send(new PutObjectCommand({ ...object, Body: 'version 2' }));
      expect(second.VersionId).not.toBe(versionId);
      expect(await s.scanOf(object.Key)).toEqual({
        result: 'pending',
        versionId: second.VersionId,
      });
      // The link still gives the version that was checked, and no other version.
      expect(await (await fetch(link.url)).text()).toBe('version 1');
      const other = new URL(link.url);
      other.searchParams.set('versionId', second.VersionId ?? '');
      expect((await fetch(other)).status).toBe(403);
    } finally {
      s.close();
    }
  });

  it('TC-R1-173-25 a candidate cannot write the clean tag with the upload', async () => {
    const key = newObjectKey('t_drive');
    const res = await upload(key, { 'x-amz-tagging': `${SCAN_TAG_KEY}=NO_THREATS_FOUND` });
    const result = res.ok ? (await store.scanOf(key)).result : 'refused';
    expect(['refused', 'pending']).toContain(result);
  });
});
