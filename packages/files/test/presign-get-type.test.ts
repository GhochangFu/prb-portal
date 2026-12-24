// R1-25 (store): the option contentType of presignGet. The signed query has
// response-content-type, and the store answers with that type whatever type the object has.
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFileStore, loadFilesConfig, newObjectKey } from '../src/index.js';
import type { FileStore } from '../src/index.js';
import { F1 } from '../src/test-support/index.js';

let objects: StartedObjectStore;
let store: FileStore;
let root: S3Client;
let key: string;

beforeAll(async () => {
  objects = await startObjectStore();
  store = createFileStore(
    loadFilesConfig({
      NODE_ENV: 'test',
      FILES_S3_BUCKET: objects.filesBucket,
      FILES_S3_ENDPOINT: objects.endpoint,
      FILES_S3_PUBLIC_ENDPOINT: objects.endpoint,
      FILES_S3_REGION: objects.region,
      FILES_S3_ACCESS_KEY_ID: objects.filesKeys.accessKeyId,
      FILES_S3_SECRET_ACCESS_KEY: objects.filesKeys.secretAccessKey,
    }),
  );
  root = new S3Client({
    endpoint: objects.endpoint,
    region: objects.region,
    credentials: objects.rootKeys,
    forcePathStyle: true,
  });
  // The object has another stored type, so a response type of the link is a real override.
  key = newObjectKey('t_drive');
  await root.send(
    new PutObjectCommand({
      Bucket: objects.filesBucket,
      Key: key,
      Body: F1,
      ContentType: 'application/octet-stream',
    }),
  );
}, 180_000);

afterAll(async () => {
  store.close();
  root.destroy();
  await objects.stop();
});

describe('presignGet options', () => {
  it('TC-R1-25-44 (store) presignGet with contentType image/jpeg signs the response type and gives the bytes', async () => {
    const link = await store.presignGet(key, { contentType: 'image/jpeg' });
    const query = new URL(link.url).searchParams;
    expect(query.get('X-Amz-Expires')).toBe('60');
    expect(query.get('response-content-type')).toBe('image/jpeg');
    expect(query.get('response-content-disposition')).toBeNull();
    const got = await fetch(link.url);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(F1);
  });

  it('TC-R1-25-46 (store) presignGet with attachment signs the disposition and no response type', async () => {
    const link = await store.presignGet(key, { attachment: true });
    const query = new URL(link.url).searchParams;
    expect(query.get('response-content-disposition')).toBe('attachment');
    expect(query.get('response-content-type')).toBeNull();
    const got = await fetch(link.url);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-disposition')).toMatch(/^attachment/);
    await got.arrayBuffer();
  });
});
