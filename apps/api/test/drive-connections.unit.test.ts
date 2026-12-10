// The holder of the drive connections of the API (R1-14, planner decision P2): it makes the
// connections at the first get, not at the start, and destroys them at the module end.
import type { Kysely } from 'kysely';
import { describe, expect, it } from 'vitest';
import { DriveConnectionsHolder } from '../src/application/drive-connections.provider.js';

type Made = ConstructorParameters<typeof DriveConnectionsHolder>[0];
type Connections = ReturnType<NonNullable<Made>>;

// A fake DriveConnections: it counts the calls of get and destroyAll.
function fake(): {
  make: () => Connections;
  calls: { make: number; get: number; destroy: number };
} {
  const calls = { make: 0, get: 0, destroy: 0 };
  const instance = {} as Kysely<never>;
  const connections = {
    get: (code: string) => {
      calls.get += 1;
      expect(code).toBe('drive_a');
      return Promise.resolve(instance);
    },
    destroyAll: () => {
      calls.destroy += 1;
      return Promise.resolve();
    },
  } as unknown as Connections;
  return {
    make: () => {
      calls.make += 1;
      return connections;
    },
    calls,
  };
}

describe('DriveConnectionsHolder', () => {
  it('TC-R1-14-46 (holder) makes the connections at the first get, 1 time', async () => {
    const { make, calls } = fake();
    const holder = new DriveConnectionsHolder(make);
    expect(calls.make).toBe(0);
    const a = await holder.get('drive_a');
    const b = await holder.get('drive_a');
    expect(a).toBe(b);
    expect(calls).toStrictEqual({ make: 1, get: 2, destroy: 0 });
    await holder.onModuleDestroy();
    expect(calls.destroy).toBe(1);
  });

  it('TC-R1-14-46 (holder) destroys nothing when get was never called', async () => {
    const { make, calls } = fake();
    const holder = new DriveConnectionsHolder(make);
    await holder.onModuleDestroy();
    expect(calls).toStrictEqual({ make: 0, get: 0, destroy: 0 });
  });
});
