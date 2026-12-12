// The file settings of the worker and the worker with no file settings (R1-15, P11).
import { randomUUID } from 'node:crypto';
import { ConfigError } from '@prb/config';
import { notifyTestEnv, startOwnRedis, type OwnRedis } from '@prb/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import { startWorker } from '../src/worker.js';
import { LogCapture } from './log-capture.js';

let own: OwnRedis | undefined;

beforeAll(async () => {
  own = await startOwnRedis();
});

afterAll(async () => {
  await own?.stop();
});

function env(changes: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: 'postgres://prb_app@127.0.0.1:1/prb_central',
    REDIS_URL: own?.url ?? 'redis://127.0.0.1:1',
    LOG_LEVEL: 'info',
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
    AUDIT_RETENTION_DAYS: '3650',
    ...notifyTestEnv(),
    ...changes,
  };
}

const FILES = {
  FILES_S3_BUCKET: 'prb-files-test',
  FILES_S3_ENDPOINT: 'http://127.0.0.1:9',
  FILES_S3_PUBLIC_ENDPOINT: 'http://127.0.0.1:9',
  FILES_S3_REGION: 'us-east-1',
  FILES_S3_ACCESS_KEY_ID: 'test-id',
  FILES_S3_SECRET_ACCESS_KEY: 'test-secret',
};

describe('the file settings of the worker', () => {
  it('TC-R1-15-43 (worker) the worker reads the file settings', async () => {
    const config = loadWorkerConfig(env(FILES));
    expect(config.files).toEqual({
      s3: {
        bucket: 'prb-files-test',
        endpoint: 'http://127.0.0.1:9',
        publicEndpoint: 'http://127.0.0.1:9',
        region: 'us-east-1',
        accessKeyId: 'test-id',
        secretAccessKey: 'test-secret',
      },
      uploadLinkTtlSeconds: 300,
      readLinkTtlSeconds: 60,
      uploadConfirmTtlSeconds: 1800,
      uploadLinksPerHour: 20,
    });
    expect(loadWorkerConfig(env()).files).toBeNull();
    let error: unknown;
    try {
      loadWorkerConfig(env({ ...FILES, READ_LINK_TTL_SECONDS: '301' }));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).variables).toEqual(['READ_LINK_TTL_SECONDS']);
    expect((error as ConfigError).message).not.toContain('301');
    // The worker with no file settings starts and says so.
    const log = new LogCapture();
    const worker = await startWorker(loadWorkerConfig(env()), {
      prefix: `test-${randomUUID()}`,
      schedule: false,
      logStream: log,
    });
    try {
      const lines = log.parsed().filter((l) => l.event === 'file_print_worker_disabled');
      expect(lines).toHaveLength(1);
      expect(lines[0]?.level).toBe(40);
    } finally {
      await worker.close();
    }
  });
});
