// A test support file (not a test): state W and state H(n) of the R1-43 test cases (the windowed
// chain check), with the memory store M. State W is built 1 time (windowBase); each later test
// resets it (restore): the audit tables of prb_central, drive_a and drive_b get back their rows
// (the same ids, hashes and times), audit_chain_check is emptied, and the test gets a new copy of
// the store. A test that changes more (a new drive, the state of a drive) marks the base as old.
import { withAdmin, type AuditWorld } from '@prb/test-world';
import {
  anchorBytes,
  anchorKey,
  runAuditChainCheck,
  runAuditDailyCopy,
  summaryBytes,
  summaryKey,
  type AuditAnchor,
  type AuditStore,
  type AuditTable,
  type SummaryPoint,
} from '../../src/index.js';
import { CENTRAL, DRIVE_A, DRIVE_B, emptyAuditTables } from './audit-reset.js';
import {
  ANCHOR_TABLES,
  RETENTION_DAYS,
  plusMinutes,
  recorder,
  seedRange,
  type CheckRun,
} from './anchor-world.js';
import { memoryStore, type MemoryStore } from './memory-store.js';

export const DATABASES = [CENTRAL, DRIVE_A, DRIVE_B];
// The read time of the tests: with W = 7, the window days are 2026-12-10 to 2026-12-17, and the
// start day is 2026-12-09.
export const R = '2026-12-17T10:30:00+05:30';
export const DA = { database: DRIVE_A, table: 'audit_change' as AuditTable };
const NOOP_LOGGER = { info: () => undefined, error: () => undefined };
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function isDA(database: string, table: AuditTable): boolean {
  return database === DA.database && table === DA.table;
}

// The IST time of the day 2026-12-<k> at hh:mm.
export function decAt(k: number, hhmm: string): string {
  return `2026-12-${String(k).padStart(2, '0')}T${hhmm}:00+05:30`;
}

// A nonce of 32 hexadecimal characters from a number.
export function nonceOf(n: number): string {
  return n.toString(16).padStart(32, '0');
}

// The hash of each linked row of the table, by seq.
export async function hashesOf(
  world: AuditWorld,
  database: string,
  table: AuditTable,
): Promise<Map<number, string>> {
  return withAdmin(world, database, async (admin) => {
    const result =
      table === 'audit_event'
        ? await admin.query<{ seq: string; hash: string }>(
            'select seq::text as seq, hash from audit_event where seq is not null',
          )
        : await admin.query<{ seq: string; hash: string }>(
            'select seq::text as seq, hash from audit_change where seq is not null',
          );
    return new Map(result.rows.map((row) => [Number(row.seq), row.hash]));
  });
}

type Hashes = Map<string, Map<number, string>>;

async function allHashes(world: AuditWorld): Promise<Hashes> {
  const hashes: Hashes = new Map();
  for (const database of DATABASES) {
    for (const table of ANCHOR_TABLES) {
      hashes.set(`${database}/${table}`, await hashesOf(world, database, table));
    }
  }
  return hashes;
}

function hashAt(hashes: Hashes, database: string, table: AuditTable, seq: number): string {
  const hash = hashes.get(`${database}/${table}`)?.get(seq);
  if (hash === undefined) throw new Error(`no row ${database}/${table}/${String(seq)}`);
  return hash;
}

// Puts an anchor object at the key of the IST time `at` (nonce n), with anchoredAt `at` and the
// LastModified `at` plus 1 s.
export function putAnchor(
  store: MemoryStore,
  at: string,
  n: number,
  anchors: readonly AuditAnchor[],
): string {
  const time = new Date(at);
  const key = anchorKey(time, nonceOf(n));
  store.putAt(key, anchorBytes(time, anchors), new Date(time.getTime() + 1000));
  return key;
}

// Puts a summary of the day (nonce n) with the points and the count, at LastModified `at`.
export function putSummary(
  store: MemoryStore,
  day: string,
  points: readonly SummaryPoint[],
  count: number,
  at: string,
  n: number,
): string {
  const key = summaryKey(day, nonceOf(n));
  store.putAt(key, summaryBytes(day, points, count), new Date(at));
  return key;
}

// The daily copies of each table of each closed day before the IST day of `at`, with the store
// (as the job audit-daily-copy at 01:00 IST of each next day).
async function dailyCopy(world: AuditWorld, store: AuditStore, at: string): Promise<void> {
  await runAuditDailyCopy({
    centralDatabaseUrl: world.appUrl,
    logger: NOOP_LOGGER,
    now: () => new Date(at),
    store,
    retentionDays: RETENTION_DAYS,
  });
}

export interface WState {
  // The points of the anchor object of the day k (2026-12-<k>, 10:05 IST): DA seq 10k, the other
  // 5 tables seq 5. `without` leaves out the tables of the database.
  pointsOf(k: number, without?: string): SummaryPoint[];
  // The true hash of a row.
  hash(database: string, table: AuditTable, seq: number): string;
}

function wState(hashes: Hashes): WState {
  return {
    pointsOf(k, without) {
      return DATABASES.filter((database) => database !== without).flatMap((database) =>
        ANCHOR_TABLES.map((table) => {
          const seq = isDA(database, table) ? 10 * k : 5;
          return { database, table, seq: BigInt(seq), hash: hashAt(hashes, database, table, seq) };
        }),
      );
    },
    hash: (database, table, seq) => hashAt(hashes, database, table, seq),
  };
}

// The anchor key of the day k (10:05 IST, nonce k).
export function wAnchorKey(k: number): string {
  return anchorKey(new Date(decAt(k, '10:05')), nonceOf(k));
}

// The summary key of the day k (nonce 1000 + k).
export function wSummaryKey(k: number): string {
  return summaryKey(`2026-12-${String(k).padStart(2, '0')}`, nonceOf(1000 + k));
}

// State W, steps 1 to 5 of the test-case file, in the store M.
export async function stateW(
  world: AuditWorld,
  store: MemoryStore,
  ...moreDrives: string[]
): Promise<WState> {
  await world.stateA(...moreDrives);
  await emptyAuditTables(world);
  for (const database of DATABASES) {
    for (const table of ANCHOR_TABLES) {
      if (isDA(database, table)) {
        // The day k has seq 10k - 9 to 10k, linked at 09:01 to 09:10 IST.
        await seedRange(world, database, table, 1, 170, (seq) => {
          const k = Math.ceil(seq / 10);
          return plusMinutes(decAt(k, '09:00'), seq - 10 * k + 10);
        });
      } else {
        await seedRange(world, database, table, 1, 5, () => decAt(1, '09:00'));
      }
    }
  }
  await dailyCopy(world, store, decAt(17, '01:00'));
  const state = wState(await allHashes(world));
  for (let k = 1; k <= 17; k += 1) {
    putAnchor(store, decAt(k, '10:05'), k, state.pointsOf(k));
  }
  for (let k = 1; k <= 16; k += 1) {
    const day = `2026-12-${String(k).padStart(2, '0')}`;
    putSummary(store, day, state.pointsOf(k), 1, decAt(k + 1, '00:10'), 1000 + k);
  }
  store.resetCalls();
  return state;
}

// The rows of an audit table as JSON text (to_jsonb of each row), to put back later.
async function saveTable(world: AuditWorld, database: string, table: AuditTable): Promise<string> {
  return withAdmin(world, database, async (admin) => {
    const result =
      table === 'audit_event'
        ? await admin.query<{ rows: string }>(
            "select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb)::text as rows from audit_event t",
          )
        : await admin.query<{ rows: string }>(
            "select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb)::text as rows from audit_change t",
          );
    return result.rows[0]?.rows ?? '[]';
  });
}

export interface WindowBase {
  store: MemoryStore; // state W; never changed: each test takes a copy
  state: WState;
  // Puts back the rows of state W and empties audit_chain_check.
  restore(world: AuditWorld): Promise<void>;
}

// State W, built 1 time, and the means to reset it.
export async function windowBase(world: AuditWorld): Promise<WindowBase> {
  const store = memoryStore();
  const state = await stateW(world, store);
  const saved = new Map<string, string>();
  for (const database of DATABASES) {
    for (const table of ANCHOR_TABLES) {
      saved.set(`${database}/${table}`, await saveTable(world, database, table));
    }
  }
  return {
    store,
    state,
    async restore(target) {
      for (const database of DATABASES) {
        await target.guardOff(database, async (admin) => {
          await admin.query('truncate audit_event, audit_change');
          await admin.query(
            'insert into audit_event select * from jsonb_populate_recordset(null::audit_event, $1::jsonb)',
            [saved.get(`${database}/audit_event`) ?? '[]'],
          );
          await admin.query(
            'insert into audit_change select * from jsonb_populate_recordset(null::audit_change, $1::jsonb)',
            [saved.get(`${database}/audit_change`) ?? '[]'],
          );
        });
      }
      await target.guardOff(CENTRAL, (admin) => admin.query('truncate audit_chain_check'));
    },
  };
}

// State H(n) (TC-R1-43-20): each of the 6 audit tables has 1 linked row at HH:00 IST of each hour
// of the n days up to 2026-12-17 (on 2026-12-17 only the hours 00 to 10). M has 1 anchor object
// at HH:05 of each hour with the rows of that hour, the daily copies of each full day, and 1
// summary of each full day with the points of its 23:05 anchor and count 24.
export async function stateH(world: AuditWorld, store: MemoryStore, n: number): Promise<void> {
  await world.stateA();
  await emptyAuditTables(world);
  const first = Date.parse('2026-12-17T00:00:00+05:30') - (n - 1) * DAY_MS;
  const rows = 24 * (n - 1) + 11;
  const timeOf = (seq: number): number => first + (seq - 1) * HOUR_MS;
  for (const database of DATABASES) {
    for (const table of ANCHOR_TABLES) {
      await seedRange(world, database, table, 1, rows, (seq) =>
        new Date(timeOf(seq)).toISOString(),
      );
    }
  }
  await dailyCopy(world, store, decAt(17, '01:00'));
  const hashes = await allHashes(world);
  const pointsAt = (seq: number): SummaryPoint[] =>
    DATABASES.flatMap((database) =>
      ANCHOR_TABLES.map((table) => ({
        database,
        table,
        seq: BigInt(seq),
        hash: hashAt(hashes, database, table, seq),
      })),
    );
  for (let seq = 1; seq <= rows; seq += 1) {
    putAnchor(store, new Date(timeOf(seq) + 5 * 60_000).toISOString(), seq, pointsAt(seq));
  }
  for (let d = 0; d < n - 1; d += 1) {
    const last = 24 * (d + 1); // the row of 23:00 of the day d
    const day = new Date(first + d * DAY_MS + 5.5 * HOUR_MS).toISOString().slice(0, 10);
    const at = new Date(first + (d + 1) * DAY_MS + 10 * 60_000).toISOString();
    putSummary(store, day, pointsAt(last), 24, at, 100_000 + d);
  }
  store.resetCalls();
}

// 1 run of the chain check job with the store at the time `at`, with the window (W days).
export async function runWindowCheck(
  world: AuditWorld,
  store: AuditStore,
  at: string,
  windowDays = 7,
): Promise<CheckRun> {
  const log = recorder();
  try {
    const result = await runAuditChainCheck({
      centralDatabaseUrl: world.appUrl,
      logger: log.logger,
      unlinkedMaxAgeMinutes: 60,
      store,
      now: () => new Date(at),
      windowDays,
    });
    return { entries: result.entries, lines: log.lines };
  } catch (error) {
    return { error, lines: log.lines };
  }
}

export interface WCheckRow {
  database_name: string;
  table_name: string;
  status: string;
  reason: string | null;
  first_broken_seq: string | null;
  first_checked_seq: string | null;
  checked_rows: string;
  last_seq: string | null;
}

export async function windowCheckRows(world: AuditWorld): Promise<WCheckRow[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<WCheckRow>(
      'select database_name, table_name, status, reason, first_broken_seq::text as first_broken_seq, first_checked_seq::text as first_checked_seq, checked_rows::text as checked_rows, last_seq::text as last_seq from audit_chain_check order by id',
    );
    return result.rows;
  });
}
