// The S3 store of @prb/files against a real S3 store (SeaweedFS in a container).
import {
  CreateBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFileStore, FileStorageError, loadFilesConfig, newObjectKey } from '../src/index.js';
import type { FileStore, FilesConfig } from '../src/index.js';
import { F1, J, sha } from '../src/test-support/index.js';

const PORTAL = 'http://portal.test:3000';
let objects: StartedObjectStore;
let config: FilesConfig;
let store: FileStore;
let root: S3Client;

function configFor(s: StartedObjectStore): FilesConfig {
  return loadFilesConfig({
    NODE_ENV: 'test',
    FILES_S3_BUCKET: s.filesBucket,
    FILES_S3_ENDPOINT: s.endpoint,
    FILES_S3_PUBLIC_ENDPOINT: s.endpoint,
    FILES_S3_REGION: s.region,
    FILES_S3_ACCESS_KEY_ID: s.filesKeys.accessKeyId,
    FILES_S3_SECRET_ACCESS_KEY: s.filesKeys.secretAccessKey,
  });
}

function put(url: string, bytes: Uint8Array, headers: Record<string, string>) {
  return fetch(url, { method: 'PUT', body: bytes, headers });
}

async function link(key: string, bytes: Uint8Array = F1, s: FileStore = store) {
  return s.presignPut({
    key,
    contentType: 'image/jpeg',
    sizeBytes: bytes.length,
    sha256: sha(bytes),
  });
}

beforeAll(async () => {
  objects = await startObjectStore();
  config = configFor(objects);
  store = createFileStore(config);
  root = new S3Client({
    endpoint: objects.endpoint,
    region: objects.region,
    credentials: objects.rootKeys,
    forcePathStyle: true,
  });
  await objects.allowOrigin(PORTAL);
}, 180_000);

afterAll(async () => {
  store.close();
  root.destroy();
  await objects.stop();
});

describe('file store', () => {
  it('TC-R1-15-18 (store) a PUT link accepts only its key, its headers and its time', async () => {
    const key = newObjectKey('t_drive');
    const L = await link(key);
    const url = new URL(L.url);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-SignedHeaders')?.split(';')).toEqual([
      'content-length',
      'content-type',
      'host',
      'x-amz-checksum-sha256',
    ]);
    const date = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(
      url.searchParams.get('X-Amz-Date') ?? '',
    );
    const signed = Date.UTC(
      Number(date?.[1]),
      Number(date?.[2]) - 1,
      Number(date?.[3]),
      Number(date?.[4]),
      Number(date?.[5]),
      Number(date?.[6]),
    );
    expect(L.expiresAt.getTime()).toBe(signed + 300_000);
    expect(Object.keys(L.headers).sort()).toEqual([
      'Content-Length',
      'Content-Type',
      'x-amz-checksum-sha256',
    ]);

    // (b) another content type
    const wrongType = await put(L.url, F1, { ...L.headers, 'Content-Type': 'image/png' });
    expect(wrongType.status).toBe(403);
    // (c) another length
    const other = J(138, 177, 20480);
    const wrongLength = await put(L.url, other, {
      ...L.headers,
      'Content-Length': String(other.length),
    });
    expect(wrongLength.status).toBe(403);
    // (d) GET of the PUT url
    expect((await fetch(L.url)).status).toBe(403);
    // (e) the query on another key
    const otherKey = newObjectKey('t_drive');
    const moved = new URL(L.url);
    moved.pathname = `/${config.s3.bucket}/${otherKey}`;
    expect((await put(moved.toString(), F1, L.headers)).status).toBe(403);
    expect(await store.sizeOf(otherKey)).toBeUndefined();
    // (f) a link signed 301 s ago
    const late = createFileStore(config, { now: () => new Date(Date.now() - 301_000) });
    const old = await link(newObjectKey('t_drive'), F1, late);
    late.close();
    expect((await put(old.url, F1, old.headers)).status).toBe(403);

    // (g) the signed checksum of A with a body B of the same length: the store refuses the body
    const keyG = newObjectKey('t_drive');
    const LG = await link(keyG);
    const B = new Uint8Array(F1);
    B[B.length - 1] = (B[B.length - 1] ?? 0) ^ 0xff;
    expect((await put(LG.url, B, LG.headers)).status).toBe(400);
    expect(await store.sizeOf(keyG)).toBeUndefined();
    // (h) a checksum header other than the signed one
    const keyH = newObjectKey('t_drive');
    const LH = await link(keyH);
    const wrongSum = await put(LH.url, B, { ...LH.headers, 'x-amz-checksum-sha256': sha(B) });
    expect(wrongSum.status).toBe(403);
    expect(await store.sizeOf(keyH)).toBeUndefined();

    // (a) at last the right request
    const ok = await put(L.url, F1, L.headers);
    expect(ok.status).toBe(200);
    expect(await store.sizeOf(key)).toBe(F1.length);
  });

  it('TC-R1-15-19 (store) no object is public', async () => {
    const key = newObjectKey('t_drive');
    const L = await link(key);
    expect((await put(L.url, F1, L.headers)).status).toBe(200);
    expect((await fetch(`${objects.endpoint}/${config.s3.bucket}/${key}`)).status).toBe(403);
    expect((await fetch(`${objects.endpoint}/${config.s3.bucket}?list-type=2`)).status).toBe(403);

    // The identity of the files cannot read another bucket.
    await root.send(new CreateBucketCommand({ Bucket: 'prb-audit-test' }));
    await root.send(new PutObjectCommand({ Bucket: 'prb-audit-test', Key: 'a', Body: 'x' }));
    const files = new S3Client({
      endpoint: objects.endpoint,
      region: objects.region,
      credentials: objects.filesKeys,
      forcePathStyle: true,
    });
    await expect(
      files.send(new ListObjectsV2Command({ Bucket: 'prb-audit-test' })),
    ).rejects.toMatchObject({ name: 'AccessDenied' });
    files.destroy();
  });

  it('TC-R1-15-38 (store) a GET link gives the bytes for 60 s', async () => {
    const key = newObjectKey('t_drive');
    const L = await link(key);
    expect((await put(L.url, F1, L.headers)).status).toBe(200);

    const G = await store.presignGet(key);
    expect(new URL(G.url).searchParams.get('X-Amz-Expires')).toBe('60');
    const got = await fetch(G.url);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/jpeg');
    expect(got.headers.get('content-disposition')).toBeNull();
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(F1);

    const late = createFileStore(config, { now: () => new Date(Date.now() - 61_000) });
    const old = await late.presignGet(key);
    late.close();
    expect((await fetch(old.url)).status).toBe(403);

    const download = await store.presignGet(key, { attachment: true });
    const attached = await fetch(download.url);
    expect(attached.status).toBe(200);
    expect(attached.headers.get('content-disposition')).toMatch(/^attachment/);
    await attached.arrayBuffer();
  });

  it('the read stops after maxBytes + 1 bytes', async () => {
    const key = newObjectKey('t_drive');
    const L = await link(key);
    expect((await put(L.url, F1, L.headers)).status).toBe(200);
    expect((await store.read(key, 100))?.length).toBe(101);
    expect((await store.read(key, F1.length))?.length).toBe(F1.length);
    expect(await store.read(key, F1.length + 50)).toEqual(F1);
  });

  it('a missing key gives undefined', async () => {
    const key = newObjectKey('t_drive');
    expect(await store.sizeOf(key)).toBeUndefined();
    expect(await store.read(key, 10)).toBeUndefined();
  });

  it('put makes the print copy', async () => {
    const key = `print/${newObjectKey('t_drive')}`;
    await store.put(key, F1, 'image/jpeg');
    expect(await store.sizeOf(key)).toBe(F1.length);
    const got = await fetch((await store.presignGet(key)).url);
    expect(got.headers.get('content-type')).toBe('image/jpeg');
    await got.arrayBuffer();
  });

  it('presignPut and presignGet make no call', async () => {
    const dead = createFileStore({
      ...config,
      s3: { ...config.s3, endpoint: 'http://127.0.0.1:1', publicEndpoint: 'http://127.0.0.1:1' },
    });
    const key = newObjectKey('t_drive');
    expect((await link(key, F1, dead)).url).toContain(key);
    expect((await dead.presignGet(key)).url).toContain(key);
    dead.close();
  });

  it('a stopped store gives FileStorageError with no address in String(error)', async () => {
    const quick = createFileStore(config, {
      connectionTimeoutMs: 500,
      requestTimeoutMs: 1000,
      maxAttempts: 1,
    });
    await objects.stopServer();
    try {
      const key = newObjectKey('t_drive');
      for (const call of [
        () => quick.sizeOf(key),
        () => quick.read(key, 10),
        () => quick.put(key, F1, 'image/jpeg'),
      ]) {
        const error = await call().then(
          () => undefined,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(FileStorageError);
        expect((error as FileStorageError).message).toBe('file_storage_error');
        expect((error as FileStorageError).cause).toBeDefined();
        expect((error as FileStorageError).code).toMatch(/^[A-Za-z][A-Za-z0-9]{0,63}$/);
        expect(String(error)).not.toContain(objects.endpoint);
        expect(String(error)).not.toContain(key);
      }
    } finally {
      quick.close();
      await objects.startServer();
    }
  });

  it('a missing bucket gives FileStorageError, and a bad signing gives it too', async () => {
    const other = createFileStore({
      ...config,
      s3: { ...config.s3, bucket: 'prb-no-such-bucket' },
    });
    await expect(other.read('k', 10)).rejects.toBeInstanceOf(FileStorageError);
    other.close();
    const broken = createFileStore(config, {
      now: () => {
        throw new Error('clock');
      },
    });
    await expect(broken.presignGet('k')).rejects.toBeInstanceOf(FileStorageError);
    await expect(link('k', F1, broken)).rejects.toBeInstanceOf(FileStorageError);
    broken.close();
  });

  it('the browser preflight is allowed for the portal origin only', async () => {
    const L = await link(newObjectKey('t_drive'));
    const preflight = (origin: string) =>
      fetch(L.url, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'PUT',
          'Access-Control-Request-Headers': 'content-type,x-amz-checksum-sha256',
        },
      });
    const good = await preflight(PORTAL);
    expect(good.headers.get('access-control-allow-origin')).toBe(PORTAL);
    const bad = await preflight('https://evil.example');
    expect(bad.headers.get('access-control-allow-origin')).toBeNull();
  });
});
