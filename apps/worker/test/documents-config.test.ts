// The renderer settings of the worker (R1-17, planner decision P14).
import { ConfigError } from '@prb/config';
import { notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';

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
