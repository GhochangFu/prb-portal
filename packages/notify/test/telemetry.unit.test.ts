// The BullMQ telemetry adapter of @prb/telemetry goes to the queue `notification` (R1-40 Task 3).
import { Redis } from 'ioredis';
import { afterEach, describe, expect, it } from 'vitest';
import { openNotificationQueue } from '../src/index.js';

// Never connects: lazyConnect, and no command is sent.
const connection = new Redis({ lazyConnect: true, maxRetriesPerRequest: null });
const closers: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

describe('openNotificationQueue', () => {
  it('TC-R1-40-91 (notify) the queue gets the telemetry option only when it is given', async () => {
    const telemetry = { tracer: {}, contextManager: {} };
    const traced = openNotificationQueue({ connection, telemetry: telemetry as never });
    closers.push(() => traced.close());
    expect(traced.opts.telemetry).toBe(telemetry);
    const plain = openNotificationQueue({ connection });
    closers.push(() => plain.close());
    expect(plain.opts.telemetry).toBeUndefined();
    expect('telemetry' in plain.opts).toBe(false);
    await Promise.resolve();
  });
});
