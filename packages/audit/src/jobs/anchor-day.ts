// R1-43: the daily summary of the anchors (decision D10 of the item plan). The anchor job calls
// writeDaySummary after each good put. A run at or after 01:00 IST of day D + 1 puts 1 summary of
// day D when day D has anchor objects and no summary yet: for each database and audit table the
// point anchor with the highest seq of day D, and the number of anchor objects of day D. At 01:00
// the run of 23:05 of day D has finished its put, so the count is complete. Only the day before
// the run is looked at: a missed summary is not written later (the windowed check then starts at
// the lowest anchor of its window). The summary writes no database row and no run row.
// Exactly 1 writer for each day (lead review of PR #108): the look for a summary, the reads and the
// put run while the run holds the claim, the advisory lock (7263, 21) of prb_central, in 1 short
// transaction. A run that cannot take the claim at once (another run writes the summary) writes
// nothing ('claimed'). Without the claim, 2 runs could both see no summary and put 2 summaries;
// with an anchor of day D put between their reads, the 2 summaries differ and each table gets an
// anchor_mismatch for that day that cannot be cleared. The run checks that its claim session is
// still alive just before the put: a session ended by the idle timeout frees the claim.
// No value of this file goes to a log line.
import { randomBytes } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import {
  MAX_ANCHOR_BYTES,
  anchorPrefixOfDay,
  anchorRetainUntil,
  isAnchorKey,
  readAnchorObject,
} from '../anchors.js';
import { summaryBytes, summaryKey, summaryPrefix, type SummaryPoint } from '../anchor-summary.js';
import { openDatabase, parseConnectionUrl } from '../connection.js';
import { addDays, istClock, istDay } from '../days.js';
import { storage, type AuditStore } from '../store.js';

export type DaySummaryResult = 'too_early' | 'claimed' | 'exists' | 'no_anchors' | 'written';

// The number of anchor objects that are read at the same time.
const READ_CONCURRENCY = 8;

// The summary of the IST day before `now`, written only under the claim of prb_central. A storage
// error and an error of the central database are thrown (a storage error marked with storage()).
export async function writeDaySummary(
  store: AuditStore,
  now: Date,
  retentionDays: number,
  centralDatabaseUrl: string,
): Promise<DaySummaryResult> {
  if (istClock(now).slice(11, 13) < '01') return 'too_early';
  let db: Kysely<unknown> | undefined;
  try {
    db = openDatabase<unknown>(parseConnectionUrl(centralDatabaseUrl), 1);
    return await db.transaction().execute(async (trx) => {
      const claim = await sql<{
        claimed: boolean;
      }>`select pg_catalog.pg_try_advisory_xact_lock(7263, 21) as claimed`.execute(trx);
      if (claim.rows[0]?.claimed !== true) return 'claimed';
      // The claim session can end while the store calls run (idle_in_transaction_session_timeout
      // of the pool, with a slow store); a query on it just before the put then throws.
      const stillClaimed = async (): Promise<void> => {
        await sql`select 1`.execute(trx);
      };
      return putDaySummary(store, now, retentionDays, stillClaimed);
    });
  } finally {
    await db?.destroy().catch(() => undefined);
  }
}

// The steps of the summary; the caller holds the claim.
async function putDaySummary(
  store: AuditStore,
  now: Date,
  retentionDays: number,
  stillClaimed: () => Promise<void>,
): Promise<DaySummaryResult> {
  const day = addDays(istDay(now), -1);
  const summaries = await storage(() => store.listOldest(summaryPrefix(day)));
  if (summaries.length > 0) return 'exists';
  const keys = await storage(() => store.listOldest(anchorPrefixOfDay(day)));
  if (keys.length === 0) return 'no_anchors';
  // Byte order of the keys (the order of the listing): the first key wins for 2 equal seqs.
  const readable = keys.flatMap(({ key, oldest }) =>
    isAnchorKey(key) && oldest !== undefined && oldest.size <= MAX_ANCHOR_BYTES
      ? [{ key, versionId: oldest.versionId }]
      : [],
  );
  const points = new Map<string, SummaryPoint>();
  for (let start = 0; start < readable.length; start += READ_CONCURRENCY) {
    const page = readable.slice(start, start + READ_CONCURRENCY);
    const objects = await Promise.all(
      page.map(({ key, versionId }) => storage(() => store.getVersion(key, versionId))),
    );
    for (const bytes of objects) {
      for (const anchor of readAnchorObject(bytes) ?? []) {
        if (anchor.kind !== 'point') continue;
        const name = `${anchor.database}/${anchor.table}`; // a database name has no '/'
        const found = points.get(name);
        if (found === undefined || anchor.seq > found.seq) {
          const { database, table, seq, hash } = anchor;
          points.set(name, { database, table, seq, hash });
        }
      }
    }
  }
  const body = summaryBytes(day, [...points.values()], keys.length);
  const key = summaryKey(day, randomBytes(16).toString('hex'));
  await stillClaimed();
  await storage(() => store.put(key, body, anchorRetainUntil(now, retentionDays)));
  return 'written';
}
