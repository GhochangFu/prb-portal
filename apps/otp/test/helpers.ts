import { Writable } from 'node:stream';
import { loadOtpConfig } from '@prb/notify';
import { notifyTestEnv } from '@prb/testing';
import type { OtpAppConfig } from '../src/config.js';

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// The settings of the OTP service for a test: the Redis of the test and the OTP settings of S0,
// with new keys.
export function testConfig(redisUrl: string): OtpAppConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    redisUrl,
    logLevel: 'info',
    trustProxyHops: 0,
    otp: loadOtpConfig({ NODE_ENV: 'test', ...notifyTestEnv() }),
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
