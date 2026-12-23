// The lock helpers of the profile tests (R1-12): a second connection as prb_migrator that holds a
// lock in an open transaction, waits until a session waits for a lock, and the default isolation
// level of the login prb_app. The tests use them to put 2 transactions in a fixed order, with no
// timing.
import { MIGRATOR, withAdmin, withLogin } from '@prb/test-world';
import type pg from 'pg';
import type { ProfileWorld } from './profile-world.js';

const CENTRAL = 'prb_central';
const WAIT_STEP_MS = 20;
const WAIT_LIMIT_MS = 10_000;

// Runs fn with a new connection of prb_migrator on prb_central (in its own transaction when fn
// sends begin). The connection closes after fn.
export function withMigrator<T>(
  w: ProfileWorld,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  return withLogin(w.pg, MIGRATOR, CENTRAL, fn);
}

// The number of sessions that wait for the advisory lock of the masters (7266, 1) in the mode:
// ShareLock (an address save) or ExclusiveLock (a master load).
export async function advisoryWaiters(
  w: ProfileWorld,
  mode: 'ShareLock' | 'ExclusiveLock',
): Promise<number> {
  return withAdmin(w.pg, CENTRAL, async (admin) => {
    const result = await admin.query<{ n: number }>(
      "select count(*)::int as n from pg_locks where locktype = 'advisory' and classid = 7266 and objid = 1 and objsubid = 2 and mode = $1 and not granted",
      [mode],
    );
    return result.rows[0]?.n ?? 0;
  });
}

// The number of sessions of prb_app that wait for a row (a transaction ID or a tuple lock).
async function rowWaiters(w: ProfileWorld): Promise<number> {
  return withAdmin(w.pg, CENTRAL, async (admin) => {
    const result = await admin.query<{ n: number }>(
      "select count(*)::int as n from pg_stat_activity where usename = 'prb_app' and wait_event_type = 'Lock' and wait_event in ('transactionid', 'tuple')",
    );
    return result.rows[0]?.n ?? 0;
  });
}

async function until(check: () => Promise<boolean>, what: string): Promise<void> {
  const end = Date.now() + WAIT_LIMIT_MS;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`no wait after 10 s: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
  }
}

// Waits until `count` sessions wait for the advisory lock of the masters in the mode.
export function untilAdvisoryWait(
  w: ProfileWorld,
  mode: 'ShareLock' | 'ExclusiveLock',
  count = 1,
): Promise<void> {
  return until(async () => (await advisoryWaiters(w, mode)) >= count, `advisory ${mode}`);
}

// Waits until `count` sessions of prb_app wait for a row lock.
export function untilRowWait(w: ProfileWorld, count = 1): Promise<void> {
  return until(async () => (await rowWaiters(w)) >= count, 'row lock');
}

// Runs fn while the login prb_app starts each new transaction in repeatable read (the setting
// default_transaction_isolation of the role; only new connections read it). The setting is reset
// after fn. Make the app after the change: its pool then opens new connections.
export async function withRepeatableRead<T>(w: ProfileWorld, fn: () => Promise<T>): Promise<T> {
  await withAdmin(w.pg, 'postgres', (admin) =>
    admin.query("alter role prb_app set default_transaction_isolation = 'repeatable read'"),
  );
  try {
    return await fn();
  } finally {
    await withAdmin(w.pg, 'postgres', (admin) =>
      admin.query('alter role prb_app reset default_transaction_isolation'),
    );
  }
}
