import { Writable } from 'node:stream';
import { loadBotCheckConfig } from '@prb/bot-check';
import { loadOtpConfig } from '@prb/notify';
import { accountTestEnv, notifyTestEnv } from '@prb/testing';
import type { OtpAppConfig } from '../src/config.js';

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// The URL of the recipient directory that no test connects to.
const DIRECTORY_URL = 'postgres://prb_otp_dir@127.0.0.1:1/prb_central';
// The origin of the portal (PORTAL_ORIGIN of S1). Each test request that changes data has it.
export const ORIGIN = 'https://portal.prb.example.test';

// The settings of the OTP service for a test: the Redis of the test, the OTP settings of S0 and the
// settings of the bot check, with new keys.
export function testConfig(redisUrl: string, directoryDatabaseUrl = DIRECTORY_URL): OtpAppConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    redisUrl,
    redisQueueUrl: redisUrl,
    directoryDatabaseUrl,
    logLevel: 'info',
    trustProxyHops: 0,
    portalOrigin: ORIGIN,
    otp: loadOtpConfig({ NODE_ENV: 'test', ...notifyTestEnv() }),
    botCheck: loadBotCheckConfig({ NODE_ENV: 'test', ...accountTestEnv() }),
    telemetry: { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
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
