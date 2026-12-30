// The renderer settings of the worker (R1-17, planner decision P14) and the checksum key of the
// legacy application PDF (R1-76). The test changes runApplicationPdf of @prb/documents/jobs.
import { ConfigError } from '@prb/config';
import type { PdfRenderer } from '@prb/documents';
import { runApplicationPdf, type DocumentsLogger } from '@prb/documents/jobs';
import { K1 } from '@prb/documents/test-support';
import type { FileStore } from '@prb/files';
import { notifyTestEnv } from '@prb/testing';
import type { Job } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import { createDocumentsProcessor } from '../src/processors/documents.processor.js';
import { DOCUMENT_JOBS } from '../src/queues.js';

vi.mock('@prb/documents/jobs', async (importOriginal) => {
  const real = await importOriginal<typeof import('@prb/documents/jobs')>();
  return { ...real, runApplicationPdf: vi.fn(() => Promise.resolve({ status: 'made' as const })) };
});

// The worker environment of file-print-world.ts (with fixed values: no service is started).
function env(changes: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: 'postgres://prb_app@127.0.0.1:1/prb_central',
    REDIS_URL: 'redis://127.0.0.1:1',
    LOG_LEVEL: 'info',
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
    AUDIT_RETENTION_DAYS: '3650',
    ...notifyTestEnv(),
    FILES_S3_BUCKET: 'prb-files-test',
    FILES_S3_ENDPOINT: 'http://127.0.0.1:9',
    FILES_S3_PUBLIC_ENDPOINT: 'http://127.0.0.1:9',
    FILES_S3_REGION: 'us-east-1',
    FILES_S3_ACCESS_KEY_ID: 'test-id',
    FILES_S3_SECRET_ACCESS_KEY: 'test-secret',
    ...changes,
  };
}

describe('the renderer settings of the worker', () => {
  it('TC-R1-17-61 the worker loads the renderer settings', () => {
    expect(loadWorkerConfig(env()).documents).toEqual({
      chromiumPath: undefined,
      renderTimeoutMs: 30000,
    });
    expect(
      loadWorkerConfig(
        env({ PDF_CHROMIUM_PATH: '/usr/bin/chromium', PDF_RENDER_TIMEOUT_MS: '60000' }),
      ).documents,
    ).toEqual({ chromiumPath: '/usr/bin/chromium', renderTimeoutMs: 60000 });
    let error: unknown;
    try {
      loadWorkerConfig(env({ PDF_RENDER_TIMEOUT_MS: 'abc' }));
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).variables).toContain('PDF_RENDER_TIMEOUT_MS');
    expect((error as ConfigError).message).not.toContain('abc');
  });
});

describe('the checksum key of the worker', () => {
  it('TC-R1-76-15 the worker gives the checksum key of the settings to the PDF job', async () => {
    const config = loadWorkerConfig(env({ APPLICATION_PDF_CHECKSUM_KEY: K1 }));
    expect(config.documents.checksumKey).toBe(K1);
    expect(JSON.stringify(config)).not.toContain('fake-application-pdf');

    const processor = createDocumentsProcessor(
      {
        config,
        logger: {} as DocumentsLogger,
        store: {} as FileStore,
        renderer: {} as PdfRenderer,
        notifier: null,
        add: {
          pdf: () => Promise.resolve(true),
          confirmation: () => Promise.resolve(true),
          draftPdf: () => Promise.resolve(true),
          editNotice: () => Promise.resolve(true),
        },
      },
      [DOCUMENT_JOBS.applicationPdf],
    );
    const job = {
      name: DOCUMENT_JOBS.applicationPdf,
      id: 'pdf-drive_a-1',
      attemptsMade: 0,
      opts: { attempts: 3 },
      data: { driveCode: 'drive_a', applicationId: '1' },
    } as unknown as Job;
    expect(await processor(job)).toEqual({ status: 'made' });
    expect(vi.mocked(runApplicationPdf)).toHaveBeenCalledTimes(1);
    const deps = vi.mocked(runApplicationPdf).mock.calls[0]?.[0];
    expect(deps?.checksumKey).toBe(K1);
  });
});
