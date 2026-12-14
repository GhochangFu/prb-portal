// R1-28 gate: the read pools of the audit log view. A read of the ready rows that started before a
// drive pool was made does not close that pool (an older reader with no drive row).
import type { AuditReadDatabase } from '@prb/audit';
import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { AuditReadDatabases } from '../src/audit-view/audit-databases.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';

const reads = vi.hoisted(() => ({
  queue: [] as ((rows: AuditReadDatabase[]) => void)[],
}));

vi.mock('@prb/audit', async (original) => ({
  ...(await original<typeof import('@prb/audit')>()),
  readReadyAuditDatabases: () =>
    new Promise<AuditReadDatabase[]>((resolve) => {
      reads.queue.push(resolve);
    }),
}));

const CENTRAL: AuditReadDatabase = {
  database: 'prb_central',
  driveCode: null,
  host: null,
  port: null,
};
const KPSI: AuditReadDatabase = {
  database: 'prb_kpsi26',
  driveCode: 'kpsi26',
  host: 'db.example.test',
  port: 5432,
};

// close: the answer of destroy ('done', 'never': a pool that waits for a checked-out client, or
// 'fail').
function fakeRuntime(close: 'done' | 'never' | 'fail' = 'done'): {
  runtime: StaffRuntime;
  destroyed: string[];
} {
  const destroyed: string[] = [];
  let n = 0;
  const openPool = (target: { database: string } | null): unknown => {
    n += 1;
    const name = `${target?.database ?? 'central'}#${String(n)}`;
    return {
      name,
      destroy: () => {
        destroyed.push(name);
        if (close === 'never') return new Promise<void>(() => undefined);
        if (close === 'fail') return Promise.reject(new Error('close failed'));
        return Promise.resolve();
      },
    };
  };
  return { runtime: { openPool } as unknown as StaffRuntime, destroyed };
}

function fakeLogger(): { logger: Logger; warns: unknown[] } {
  const warns: unknown[] = [];
  const logger = {
    warn: (fields: unknown) => {
      warns.push(fields);
    },
    error: (fields: unknown) => {
      warns.push(fields);
    },
  } as unknown as Logger;
  return { logger, warns };
}

// The value of the promise, or 'waiting' when it has not settled after 500 ms.
async function within<T>(pending: Promise<T>): Promise<T | 'waiting'> {
  const timer = new Promise<'waiting'>((resolve) => {
    setTimeout(() => {
      resolve('waiting');
    }, 500);
  });
  return Promise.race([pending, timer]);
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

describe('the read pools of the audit log view', () => {
  it('R1-28 gate: an older read of the ready rows does not close a drive pool made after it started', async () => {
    reads.queue.length = 0;
    const { runtime, destroyed } = fakeRuntime();
    const databases = new AuditReadDatabases(runtime, fakeLogger().logger);

    // Read A starts first (its snapshot has no kpsi26 row) and answers last.
    const older = databases.names();
    await flush();
    // Read B (resolve kpsi26) starts later, sees the row and makes the pool.
    const resolving = databases.resolve('kpsi26');
    await flush();
    expect(reads.queue).toHaveLength(2);
    reads.queue[1]?.([CENTRAL, KPSI]);
    const source = await resolving;
    expect(source?.driveCode).toBe('kpsi26');
    expect(databases.poolKeys()).toEqual(['prb_kpsi26|db.example.test|5432']);

    reads.queue[0]?.([CENTRAL]);
    expect(await older).toEqual(['central']);
    expect(destroyed).toEqual([]);
    expect(databases.poolKeys()).toEqual(['prb_kpsi26|db.example.test|5432']);

    // A read that starts after the pool was made closes it when the row is gone (the request of
    // read B has released it).
    source?.release();
    const later = databases.names();
    await flush();
    reads.queue[2]?.([CENTRAL]);
    await later;
    expect(destroyed).toEqual(['prb_kpsi26#2']);
    expect(databases.poolKeys()).toEqual([]);
  });

  it('R1-28 review fix 1: a request with a stale pool that has a checked-out client does not wait for that client', async () => {
    reads.queue.length = 0;
    const { runtime, destroyed } = fakeRuntime('never');
    const databases = new AuditReadDatabases(runtime, fakeLogger().logger);

    // A request gets the pool of kpsi26 and holds it (a checked-out client: destroy waits).
    const resolving = databases.resolve('kpsi26');
    await flush();
    reads.queue[0]?.([CENTRAL, KPSI]);
    const source = await resolving;
    expect(source?.driveCode).toBe('kpsi26');

    // The row is gone: the next request answers at once, and the pool is not destroyed while the
    // first request uses it.
    const later = databases.names();
    await flush();
    reads.queue[1]?.([CENTRAL]);
    expect(await within(later)).toEqual(['central']);
    expect(databases.poolKeys()).toEqual([]);
    expect(destroyed).toEqual([]);

    // The release of the last user closes the pool in the background.
    source?.release();
    await flush();
    expect(destroyed).toEqual(['prb_kpsi26#2']);

    // A stale pool with no user: its close does not hold the request either.
    const again = databases.resolve('kpsi26');
    await flush();
    reads.queue[2]?.([CENTRAL, KPSI]);
    (await again)?.release();
    const last = databases.names();
    await flush();
    reads.queue[3]?.([CENTRAL]);
    expect(await within(last)).toEqual(['central']);
    expect(destroyed).toEqual(['prb_kpsi26#2', 'prb_kpsi26#3']);
  });

  it('R1-28 review fix 1: an error of the close of a stale pool is a log line, not an error of the request', async () => {
    reads.queue.length = 0;
    const { runtime, destroyed } = fakeRuntime('fail');
    const { logger, warns } = fakeLogger();
    const databases = new AuditReadDatabases(runtime, logger);
    const resolving = databases.resolve('kpsi26');
    await flush();
    reads.queue[0]?.([CENTRAL, KPSI]);
    (await resolving)?.release();
    const later = databases.names();
    await flush();
    reads.queue[1]?.([CENTRAL]);
    expect(await within(later)).toEqual(['central']);
    await flush();
    expect(destroyed).toEqual(['prb_kpsi26#2']);
    expect(warns).toHaveLength(1);
    expect(warns[0]).toMatchObject({ event: 'audit_view_pool_close_error' });
    expect(JSON.stringify(warns[0])).not.toContain('db.example.test');
  });
});
