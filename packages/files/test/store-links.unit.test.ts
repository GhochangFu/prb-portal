// The signed links of a store with no FILES_S3_ENDPOINT (AWS S3). A link needs no call to the
// store, so this test needs no container.
import { describe, expect, it } from 'vitest';
import { createFileStore, loadFilesConfig } from '../src/index.js';
import { F1, sha } from '../src/test-support/index.js';

const PUBLIC = 'https://files.prb.example.test';

describe('file store links with no FILES_S3_ENDPOINT', () => {
  it('gate A1: the PUT and GET links use the public origin and the bucket in the path', async () => {
    const config = loadFilesConfig({
      FILES_S3_BUCKET: 'prb-files',
      FILES_S3_PUBLIC_ENDPOINT: PUBLIC,
      FILES_S3_REGION: 'ap-south-1',
      FILES_S3_ACCESS_KEY_ID: 'fake-id',
      FILES_S3_SECRET_ACCESS_KEY: 'fake-secret',
    });
    expect(config.s3.endpoint).toBeUndefined();
    const store = createFileStore(config);
    try {
      const put = await store.presignPut({
        key: 'files/t_drive/abc',
        contentType: 'image/jpeg',
        sizeBytes: F1.length,
        sha256: sha(F1),
      });
      const get = await store.presignGet('files/t_drive/abc');
      for (const link of [put.url, get.url]) {
        const url = new URL(link);
        expect(url.origin).toBe(PUBLIC);
        expect(url.pathname.startsWith('/prb-files/')).toBe(true);
      }
    } finally {
      store.close();
    }
  });
});
