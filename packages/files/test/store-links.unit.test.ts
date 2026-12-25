// The signed links of a store with no FILES_S3_ENDPOINT (AWS S3). A link needs no call to the
// store, so this test needs no container.
import { describe, expect, it } from 'vitest';
import { FileStorageError, createFileStore, loadFilesConfig } from '../src/index.js';
import { F1, sha } from '../src/test-support/index.js';

const PUBLIC = 'https://files.prb.example.test';

describe('file store links with no FILES_S3_ENDPOINT', () => {
  it('gate A1: the PUT and GET links use the public origin and the bucket in the path', async () => {
    const config = loadFilesConfig({
      NODE_ENV: 'test',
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

describe('the file name of a download link (R1-17)', () => {
  const config = loadFilesConfig({
    NODE_ENV: 'test',
    FILES_S3_BUCKET: 'prb-files',
    FILES_S3_PUBLIC_ENDPOINT: PUBLIC,
    FILES_S3_REGION: 'ap-south-1',
    FILES_S3_ACCESS_KEY_ID: 'fake-id',
    FILES_S3_SECRET_ACCESS_KEY: 'fake-secret',
  });
  const KEY = `documents/drive_a/${'a'.repeat(26)}`;

  function dispositionOf(link: string): string | null {
    return new URL(link).searchParams.get('response-content-disposition');
  }

  it('TC-R1-17-31 the link of a download has the file name', async () => {
    const store = createFileStore(config);
    try {
      const named = await store.presignGet(KEY, { attachment: true, fileName: 'WC24000001.pdf' });
      expect(dispositionOf(named.url)).toBe('attachment; filename="WC24000001.pdf"');
      const plain = await store.presignGet(KEY, { attachment: true });
      expect(dispositionOf(plain.url)).toBe('attachment');
      const inline = await store.presignGet(KEY);
      expect(dispositionOf(inline.url)).toBeNull();
      for (const fileName of ['a"b.pdf', '../x.pdf', '', `${'a'.repeat(61)}.pdf`, 'a b.pdf']) {
        await expect(store.presignGet(KEY, { attachment: true, fileName })).rejects.toBeInstanceOf(
          FileStorageError,
        );
      }
      await expect(store.presignGet(KEY, { fileName: 'WC24000001.pdf' })).rejects.toBeInstanceOf(
        FileStorageError,
      );
      await expect(
        store.presignGet(KEY, { attachment: false, fileName: 'WC24000001.pdf' }),
      ).rejects.toBeInstanceOf(FileStorageError);
      // A name of 64 characters is the longest name.
      const longest = `${'a'.repeat(60)}.pdf`;
      const long = await store.presignGet(KEY, { attachment: true, fileName: longest });
      expect(dispositionOf(long.url)).toBe(`attachment; filename="${longest}"`);
    } finally {
      store.close();
    }
  });
});
