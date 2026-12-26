// The audit acceptance test of the official PDF of an advertisement, for the staff (R1-131) (R1-36).
// The public link of the PDF is in audit-acceptance-application.test.ts.
import { CODE } from '@prb/drive-config/test-support';
import { HTML, PDF, sha } from '@prb/files/test-support';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { usePublishWorld, type PublishName } from './publish-world.js';

const world = usePublishWorld();
const log = useAcceptance('official-pdf', () => world().pg);

const PATH = `/admin/v1/drives/${CODE}/official-pdf`;

let objects: StartedObjectStore;

beforeAll(async () => {
  objects = await startObjectStore();
});

beforeEach(() => {
  vi.stubEnv('FILES_S3_BUCKET', objects.filesBucket);
  vi.stubEnv('FILES_S3_ENDPOINT', objects.endpoint);
  vi.stubEnv('FILES_S3_PUBLIC_ENDPOINT', objects.endpoint);
  vi.stubEnv('FILES_S3_REGION', objects.region);
  vi.stubEnv('FILES_S3_ACCESS_KEY_ID', objects.filesKeys.accessKeyId);
  vi.stubEnv('FILES_S3_SECRET_ACCESS_KEY', objects.filesKeys.secretAccessKey);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await objects.stop();
});

describe('the official PDF of an advertisement in the audit log', () => {
  const get = async (path: string): Promise<void> => {
    const res = await world().send('SA1', 'get', path);
    expect(res.status, `${path} ${res.text}`).toBe(200);
  };
  const act = async (
    name: PublishName,
    uploadId: string,
    action: 'confirm' | 'approve' | 'remove',
    status = 200,
    body: object = {},
  ): Promise<void> => {
    const res = await world().send(name, 'post', `${PATH}/${uploadId}/${action}`, { body });
    expect(res.status, `${action} ${res.text}`).toBe(status);
  };
  // A link, and the file in the store.
  const put = async (file: Uint8Array): Promise<string> => {
    const res = await world().send('SA1', 'post', `${PATH}/uploads`, {
      body: { contentType: 'application/pdf', sizeBytes: file.length, sha256: sha(file) },
    });
    expect(res.status, res.text).toBe(200);
    const link = res.body as { uploadId: string; url: string; headers: Record<string, string> };
    const stored = await fetch(link.url, { method: 'PUT', body: file, headers: link.headers });
    expect(stored.status).toBe(200);
    return link.uploadId;
  };

  it('TC-R1-36-08 (d) a PDF is refused, uploaded, read, approved, replaced and removed', async () => {
    await act('SA1', await put(HTML(3000)), 'confirm', 422);

    const first = await put(PDF(5000));
    await act('SA1', first, 'confirm');
    await act('SA1', first, 'confirm'); // changes nothing
    await get(PATH);
    await get(`${PATH}/${first}/link`);
    await act('SA2', first, 'approve');

    const second = await put(PDF(6000));
    await act('SA1', second, 'confirm');
    await act('SA2', second, 'approve'); // the first one is replaced
    await act('SA1', second, 'remove', 200, { state: 'public', reason: 'Order 12/2026' });
  });

  it('TC-R1-36-08 (e) each function of the official PDF is proved', () => {
    log.expectAreaProved();
  });
});
