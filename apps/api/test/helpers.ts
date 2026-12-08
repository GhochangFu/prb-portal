import { Writable } from 'node:stream';
import type { ApiGroup } from '@prb/config';
import { accountTestEnv, notifyTestEnv } from '@prb/testing';
import { loadApiConfig, type ApiConfig } from '../src/config.js';

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// The settings of an app of the group. The candidate group gets the settings of the candidate
// accounts (S1: accountTestEnv and notifyTestEnv, with new keys at each call).
export function testConfig(
  group: ApiGroup,
  urls: { postgresUrl: string; redisUrl: string },
): ApiConfig {
  const candidate =
    group === 'candidate'
      ? loadApiConfig({
          NODE_ENV: 'test',
          API_GROUP: 'candidate',
          PORT: '3000',
          CENTRAL_DATABASE_URL: urls.postgresUrl,
          REDIS_URL: urls.redisUrl,
          LOG_LEVEL: 'info',
          ...accountTestEnv(),
          ...notifyTestEnv(),
        }).candidate
      : null;
  return {
    nodeEnv: 'test',
    apiGroup: group,
    port: 0,
    centralDatabaseUrl: urls.postgresUrl,
    redisUrl: urls.redisUrl,
    logLevel: 'info',
    trustProxyHops: 0,
    candidate,
  };
}

// Records each log line that the app writes.
export class LogCapture extends Writable {
  readonly lines: string[] = [];

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    done();
  }

  get text(): string {
    return this.lines.join('\n');
  }
}
