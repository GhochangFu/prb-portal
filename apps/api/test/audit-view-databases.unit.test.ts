// R1-28 gate: the read pools of the audit log view. A read of the ready rows that started before a
// drive pool was made does not close that pool (an older reader with no drive row).
import type { AuditReadDatabase } from '@prb/audit';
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

function fakeRuntime(): { runtime: StaffRuntime; destroyed: string[] } {
  const destroyed: string[] = [];
  let n = 0;
  const openPool = (target: { database: string } | null): unknown => {
    n += 1;
    const name = `${target?.database ?? 'central'}#${String(n)}`;
    return {
      name,
      destroy: () => {
        destroyed.push(name);
        return Promise.resolve();
      },
    };
  };
  return { runtime: { openPool } as unknown as StaffRuntime, destroyed };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

describe('the read pools of the audit log view', () => {
  it('R1-28 gate: an older read of the ready rows does not close a drive pool made after it started', async () => {
    reads.queue.length = 0;
    const { runtime, destroyed } = fakeRuntime();
    const databases = new AuditReadDatabases(runtime);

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

    // A read that starts after the pool was made closes it when the row is gone.
    const later = databases.names();
    await flush();
    reads.queue[2]?.([CENTRAL]);
    await later;
    expect(destroyed).toEqual(['prb_kpsi26#2']);
    expect(databases.poolKeys()).toEqual([]);
  });
});
