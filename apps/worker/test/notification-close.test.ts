// The close of the worker when the close of the notification worker fails: the other workers, the
// queues and the shared Redis connection close all the same, and the error goes to the caller.
// The test changes startNotificationWorker of @prb/notify, so it has its own file.
import { startNotificationWorker } from '@prb/notify';
import { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startWorker } from '../src/worker.js';
import { useNotifyWorld } from './notify-world.js';

vi.mock('@prb/notify', async (importOriginal) => {
  const real = await importOriginal<typeof import('@prb/notify')>();
  return { ...real, startNotificationWorker: vi.fn(real.startNotificationWorker) };
});

const world = useNotifyWorld();

let admin: Redis | undefined;

beforeEach(() => {
  admin = new Redis(world().config.redisUrl);
});

afterEach(() => {
  admin?.disconnect();
});

// The count of the client connections of the Redis server.
async function clients(): Promise<number> {
  if (admin === undefined) throw new Error('no admin client');
  const list = (await admin.call('CLIENT', 'LIST')) as string;
  return list.split('\n').filter(Boolean).length;
}

describe('the close of the worker', () => {
  it('TC-R1-05-47 (close) a failed close of the notification worker closes the rest', async () => {
    const w = world();
    const { startNotificationWorker: realStart } =
      await vi.importActual<typeof import('@prb/notify')>('@prb/notify');
    vi.mocked(startNotificationWorker).mockImplementationOnce(async (deps) => {
      const running = await realStart(deps);
      return {
        close: async () => {
          await running.close();
          throw new Error('notification close failed');
        },
      };
    });
    const before = await clients();
    const running = await startWorker(w.config, w.workerOptions());
    expect(await clients()).toBeGreaterThan(before);

    await expect(running.close()).rejects.toThrow('notification close failed');
    // The workers, the queues and the shared connection of startWorker are closed.
    await w.until(async () => (await clients()) === before);
  });
});
