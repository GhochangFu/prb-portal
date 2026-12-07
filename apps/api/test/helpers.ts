import { Writable } from 'node:stream';
import type { ApiGroup } from '@prb/config';
import { loadOtpConfig } from '@prb/notify';
import { notifyTestEnv } from '@prb/testing';
import type { ApiConfig } from '../src/config.js';

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function testConfig(
  group: ApiGroup,
  urls: { postgresUrl: string; redisUrl: string },
): ApiConfig {
  return {
    nodeEnv: 'test',
    apiGroup: group,
    port: 0,
    centralDatabaseUrl: urls.postgresUrl,
    redisUrl: urls.redisUrl,
    logLevel: 'info',
    trustProxyHops: 0,
    // The candidate group has the OTP routes (R1-05): it needs the OTP settings, with new keys.
    ...(group === 'candidate'
      ? { otp: loadOtpConfig({ NODE_ENV: 'test', ...notifyTestEnv() }) }
      : {}),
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
