// The login check of the masters loader (R1-107, planner decision P2): a login that is not a
// member of prb_owner is refused before the transaction and before the lock (7266, 1). Thus the
// column rights of prb_admin for the console do not open the loader.
import { MIGRATOR, withAdmin, withLogin } from '@prb/test-world';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MasterLoadError, loadMasters } from '../src/index.js';
import { CENTRAL, startMastersWorld, type MastersWorld } from './masters-world.js';

const TIME_LIMIT_MS = 5_000;

let w: MastersWorld;

beforeAll(async () => {
  w = await startMastersWorld();
});

afterAll(async () => {
  await w.stop();
});

// True when a session waits for the advisory lock of the masters (7266, 1).
async function loaderWaits(): Promise<boolean> {
  return withAdmin(w.world, CENTRAL, async (admin) => {
    const result = await admin.query<{ n: number }>(
      "select count(*)::int as n from pg_locks where locktype = 'advisory' and classid = 7266 and objid = 1 and objsubid = 2 and not granted",
    );
    return (result.rows[0]?.n ?? 0) > 0;
  });
}

async function state() {
  return { rows: await w.rows(), updatedAt: await w.updatedAt(), counts: await w.counts() };
}

describe('the login check of the masters loader', () => {
  it.each(['prb_admin', 'prb_app'] as const)(
    'TC-R1-107-58 the loader is closed to %s before the lock, and open to the migration login',
    async (login) => {
      await w.seed();
      const file = w.m0();
      const td2 = file.districts.find((row) => row.code === 'TD2');
      if (td2 === undefined) throw new Error('M0 is not complete');
      td2.nameEn = 'Nadia District';
      const input = { fileText: JSON.stringify(file), reason: 'R1-107 test change' };
      const before = await state();

      await withLogin(w.world, MIGRATOR, CENTRAL, async (client) => {
        await client.query('select pg_advisory_lock(7266, 1)');
        const run: { ended: boolean; result: unknown } = {
          ended: false,
          result: 'the load did not end while the lock was held',
        };
        let waited = false;
        const load = loadMasters(login === 'prb_admin' ? w.adminDb : w.appDb, input)
          .catch((caught: unknown) => caught)
          .then((value) => {
            run.result = value;
            run.ended = true;
          });
        try {
          const end = Date.now() + TIME_LIMIT_MS;
          while (!run.ended && Date.now() < end) {
            waited ||= await loaderWaits();
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          expect(run.result).toBeInstanceOf(MasterLoadError);
          expect(run.result).toMatchObject({ code: 'master_load_failed', row: null });
          expect((run.result as Error).cause).toBeUndefined();
          expect(waited).toBe(false);
          expect(await loaderWaits()).toBe(false);
          expect(await state()).toEqual(before);
        } finally {
          await client.query('select pg_advisory_unlock(7266, 1)');
          await load;
        }
      });

      expect(await loadMasters(w.migratorDb, input)).toEqual({
        inserted: 0,
        updated: 1,
        unchanged: 20,
      });
    },
  );
});
