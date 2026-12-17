// R1-43: the windowed chain check (decisions D9 to D16 of the item plan). With the option
// windowDays, the check reads only the anchor objects of the IST days of the window and the daily
// summaries of the day before it (the start day). Each chain starts at the point of its table in
// the summary (else at the lowest anchor of the window, else at seq 1); rows below the start seq
// are not checked, and the result says so with firstCheckedSeq. Without windowDays the check is
// the check of R1-41. The tests use the memory store M (state W of the test-case file).
import { createDriveDatabase } from '@prb/db';
import { CTX1, driveDb, startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import { sql, type Transaction } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MAX_ANCHOR_BYTES,
  anchorKey,
  checkAuditChain,
  objectKeys,
  runAuditLink,
  summaryBytes,
  summaryKey,
  withAudit,
  type AuditChainCheckEntry,
  type AuditStore,
  type AuditTable,
  type SummaryPoint,
} from '../src/index.js';
import { isStorageError } from '../src/store.js';
import { CENTRAL, DRIVE_A, DRIVE_B, hashLine } from './support/audit-reset.js';
import {
  ANCHOR_TABLES,
  linesAt,
  recalculateFrom,
  runAnchor,
  runCheck,
  seedRange,
  setDriveState,
  stateK,
  type CheckRun,
  type LogLine,
} from './support/anchor-world.js';
import { memoryStore, type MemoryStore, type StoreCall } from './support/memory-store.js';
import {
  DA,
  DATABASES,
  R,
  decAt,
  isDA,
  nonceOf,
  putAnchor,
  putSummary,
  runWindowCheck,
  stateH,
  wAnchorKey,
  wSummaryKey,
  windowBase,
  windowCheckRows,
  type WindowBase,
} from './support/window-world.js';

const DRIVE_N = driveDb('drive_n');
const DAY9 = '2026-12-09';

let world: AuditWorld;
let base: WindowBase | undefined;
let stale = false;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

// State W for the test: built 1 time, then reset. `keep` leaves keys out of the copy of M.
async function useW(keep?: (key: string) => boolean): Promise<MemoryStore> {
  if (base === undefined || stale) {
    base = await windowBase(world);
    stale = false;
  } else {
    await base.restore(world);
  }
  return base.store.copy(keep);
}

function stateOf(): WindowBase['state'] {
  if (base === undefined) throw new Error('no state W');
  return base.state;
}

// The next test builds state W again (this test changed more than the audit tables).
function changedWorld(): void {
  stale = true;
}

// --- the entries

function entry(
  database: string,
  table: AuditTable,
  fields: Partial<AuditChainCheckEntry>,
): AuditChainCheckEntry {
  return {
    database,
    table,
    status: 'ok',
    checkedRows: 0,
    lastSeq: null,
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
    ...fields,
  };
}

// An entry of a windowed check: first checked seq, checked rows, last seq, and more fields.
function win(
  database: string,
  table: AuditTable,
  first: number | null,
  rows: number,
  more: Partial<AuditChainCheckEntry> = {},
): AuditChainCheckEntry {
  return entry(database, table, {
    firstCheckedSeq: first,
    checkedRows: rows,
    lastSeq: rows === 0 ? null : (first ?? 1) + rows - 1,
    ...more,
  });
}

// The windowed entry of TC-R1-43-10 of the table (DA: 90, 81 rows; else 5, 1 row), with `more`.
function w10(
  database: string,
  table: AuditTable,
  more: Partial<AuditChainCheckEntry> = {},
): AuditChainCheckEntry {
  return isDA(database, table)
    ? win(database, table, 90, 81, more)
    : win(database, table, 5, 1, more);
}

// The 6 entries of state W, with the given entries in place of the default (TC-R1-43-10).
function expectedW(...changed: readonly AuditChainCheckEntry[]): AuditChainCheckEntry[] {
  return DATABASES.flatMap((database) =>
    ANCHOR_TABLES.map(
      (table) =>
        changed.find((found) => found.database === database && found.table === table) ??
        w10(database, table),
    ),
  );
}

// The 6 entries of state W, each with the same more fields.
function allW(more: Partial<AuditChainCheckEntry>): AuditChainCheckEntry[] {
  return DATABASES.flatMap((database) => ANCHOR_TABLES.map((table) => w10(database, table, more)));
}

// The entries of a full check (R1-41: no firstCheckedSeq): DA with 170 rows, the others with 5.
function fullW(...changed: readonly AuditChainCheckEntry[]): AuditChainCheckEntry[] {
  return DATABASES.flatMap((database) =>
    ANCHOR_TABLES.map((table) => {
      const found = changed.find((item) => item.database === database && item.table === table);
      if (found !== undefined) return found;
      const rows = isDA(database, table) ? 170 : 5;
      return entry(database, table, { checkedRows: rows, lastSeq: rows });
    }),
  );
}

function expectEntries(run: CheckRun, entries: readonly AuditChainCheckEntry[]): void {
  expect(run.error).toBeUndefined();
  expect(run.entries).toEqual(entries);
}

function entryOf(run: CheckRun, database: string, table: AuditTable): AuditChainCheckEntry {
  const found = run.entries?.find((item) => item.database === database && item.table === table);
  expect(found).toBeDefined();
  return found as AuditChainCheckEntry;
}

// --- the rows

async function checkChanges(): Promise<{ actor_id: string; actor_role: string }[]> {
  return withAdmin(world, CENTRAL, async (admin) => {
    const result = await admin.query<{ actor_id: string; actor_role: string }>(
      "select actor_id, actor_role from audit_change where table_name = 'audit_chain_check' and operation = 'INSERT' order by id",
    );
    return result.rows;
  });
}

// As admin with the guard off, in DA: change new_row of the row (no hash written again).
async function changeRow(seq: number): Promise<void> {
  await world.guardOff(DRIVE_A, async (admin) => {
    const result = await admin.query(
      'update audit_change set new_row = \'{"payment_state":"failed"}\'::jsonb where seq = $1::bigint',
      [seq],
    );
    expect(result.rowCount).toBe(1);
  });
}

// --- the store

// A store that wraps M: the given calls replace the calls of M.
function wrap(store: AuditStore, over: Partial<AuditStore>): AuditStore {
  return {
    assertWriteOnce: () => store.assertWriteOnce(),
    put: (key, body, until) => store.put(key, body, until),
    getOldest: (key) => store.getOldest(key),
    getVersion: (key, versionId) => store.getVersion(key, versionId),
    list: (prefix) => store.list(prefix),
    listOldest: (prefix) => store.listOldest(prefix),
    ...over,
  };
}

function connectionReset(): Error {
  return Object.assign(new Error('connection reset'), { code: 'ECONNRESET' });
}

// A store that wraps M and fails 1 time: (list) the first listOldest under audit-anchor-day/,
// (read) the first getVersion of a key under audit-anchor-day/.
function failingSummary(store: AuditStore, part: 'list' | 'read'): AuditStore {
  let failed = false;
  const failOnce = (name: string): boolean => {
    if (failed || !name.startsWith('audit-anchor-day/')) return false;
    failed = true;
    return true;
  };
  return wrap(store, {
    listOldest: (prefix) =>
      part === 'list' && failOnce(prefix)
        ? Promise.reject(connectionReset())
        : store.listOldest(prefix),
    getVersion: (key, versionId) =>
      part === 'read' && failOnce(key)
        ? Promise.reject(connectionReset())
        : store.getVersion(key, versionId),
  });
}

function under(calls: readonly StoreCall[], op: StoreCall['op'], prefix: string): StoreCall[] {
  return calls.filter((call) => call.op === op && call.name.startsWith(prefix));
}

// The points of the day k of state W with the given points in place of the default.
function pointsWith(k: number, ...changed: readonly SummaryPoint[]): SummaryPoint[] {
  return stateOf()
    .pointsOf(k)
    .map(
      (point) =>
        changed.find((item) => item.database === point.database && item.table === point.table) ??
        point,
    );
}

function daPoint(seq: number, hash = stateOf().hash(DA.database, DA.table, seq)): SummaryPoint {
  return { database: DA.database, table: DA.table, seq: BigInt(seq), hash };
}

// A summary of 2026-12-09 with the points of state W, padded with spaces to `size` bytes.
function padded(size: number): Buffer {
  const body = summaryBytes(DAY9, stateOf().pointsOf(9), 1);
  return Buffer.concat([body, Buffer.alloc(size - body.length, ' ')]);
}

const BROKEN_KEYS = ['event', 'database', 'table', 'seq', 'reason'];

describe('the windowed chain check', () => {
  it('TC-R1-43-10 a windowed check of true chains is ok and starts at the summary point', async () => {
    const store = await useW();

    const run = await runWindowCheck(world, store, R);

    expectEntries(run, expectedW());
    const rows = await windowCheckRows(world);
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      const da = row.database_name === DA.database && row.table_name === DA.table;
      expect(row).toMatchObject({
        status: 'ok',
        first_checked_seq: da ? '90' : '5',
        checked_rows: da ? '81' : '1',
      });
    }
    const changes = await checkChanges();
    expect(changes).toHaveLength(6);
    for (const change of changes) {
      expect(change).toEqual({ actor_id: 'audit-chain-check', actor_role: 'system' });
    }
    expect(linesAt(run.lines, 'info')).toContainEqual(
      expect.objectContaining({ event: 'audit_chain_check_run', ok: 6 }),
    );
  });

  it.each([
    [
      '(a) a changed new_row of 125',
      () => changeRow(125),
      win(DA.database, DA.table, 90, 35, {
        status: 'broken',
        reason: 'hash_mismatch',
        firstBrokenSeq: 125,
      }),
    ],
    [
      '(b) recalculated from 125',
      () => recalculateFrom(world, DA.database, DA.table, 125),
      win(DA.database, DA.table, 90, 81, {
        status: 'broken',
        reason: 'copy_mismatch',
        firstBrokenSeq: 125,
      }),
    ],
    [
      '(c) recalculated from 50',
      () => recalculateFrom(world, DA.database, DA.table, 50),
      win(DA.database, DA.table, 90, 0, {
        status: 'broken',
        reason: 'anchor_mismatch',
        firstBrokenSeq: 90,
      }),
    ],
    [
      '(d) recalculated from 165',
      () => recalculateFrom(world, DA.database, DA.table, 165),
      win(DA.database, DA.table, 90, 81, {
        status: 'broken',
        reason: 'anchor_mismatch',
        firstBrokenSeq: 170,
      }),
    ],
  ] as const)('TC-R1-43-11 %s: a changed row inside the window is found', async (_, change, da) => {
    const store = await useW();
    await change();

    const run = await runWindowCheck(world, store, R);

    expectEntries(run, expectedW(da));
    const errors = linesAt(run.lines, 'error');
    expect(errors).toEqual([
      {
        event: 'audit_chain_broken',
        database: DA.database,
        table: DA.table,
        seq: da.firstBrokenSeq,
        reason: da.reason,
      },
    ]);
    expect(Object.keys(errors[0] ?? {})).toEqual(BROKEN_KEYS);
    const rows = (await windowCheckRows(world)).filter(
      (row) => row.database_name === DA.database && row.table_name === DA.table,
    );
    expect(rows.map((row) => row.first_checked_seq)).toEqual(['90']);
  });

  it.each([
    ['(a) seq 50', 50, null],
    ['(b) seq 89', 89, null],
    ['(c) seq 90', 90, 90],
  ] as const)(
    'TC-R1-43-12 %s: rows below the start seq are not checked',
    async (_, seq, windowBroken) => {
      const store = await useW();
      await changeRow(seq);

      const windowed = await runWindowCheck(world, store, R);

      const da =
        windowBroken === null
          ? win(DA.database, DA.table, 90, 81)
          : win(DA.database, DA.table, 90, 0, {
              status: 'broken',
              reason: 'hash_mismatch',
              firstBrokenSeq: windowBroken,
            });
      expectEntries(windowed, expectedW(da));

      const full = await runCheck(world, store, R);

      expectEntries(
        full,
        fullW(
          entry(DA.database, DA.table, {
            status: 'broken',
            reason: 'hash_mismatch',
            firstBrokenSeq: seq,
            checkedRows: seq - 1,
            lastSeq: seq - 1,
          }),
        ),
      );
      expect(entryOf(full, DA.database, DA.table)).not.toHaveProperty('firstCheckedSeq');
    },
  );

  it('TC-R1-43-13 without a start summary the walk starts at the lowest anchor of the window', async () => {
    const store = await useW((key) => key !== wSummaryKey(9));

    const run = await runWindowCheck(world, store, R);

    expectEntries(run, expectedW(win(DA.database, DA.table, 100, 71)));
    expect(under(store.calls, 'listOldest', 'audit-anchor-day/').map((call) => call.name)).toEqual([
      'audit-anchor-day/2026/12/09/',
    ]);
    expect(under(store.calls, 'getVersion', 'audit-anchor-day/')).toEqual([]);
  });

  it('TC-R1-43-14 a new chain is walked from seq 1, and an empty table has no first seq', async () => {
    const store = await useW();
    changedWorld();
    await createDriveDatabase({ code: 'drive_n' }, { url: world.migratorUrl });
    await world.guardOff(DRIVE_N, (admin) =>
      admin.query('truncate audit_event, audit_change, audit_copy'),
    );
    await seedRange(world, DRIVE_N, 'audit_event', 1, 3, () => '2026-12-17T09:30:00+05:30');

    const run = await runWindowCheck(world, store, R);

    expectEntries(run, [
      ...expectedW(),
      win(DRIVE_N, 'audit_event', 1, 3),
      win(DRIVE_N, 'audit_change', null, 0),
    ]);
    const rows = (await windowCheckRows(world)).filter((row) => row.database_name === DRIVE_N);
    expect(rows.map((row) => [row.table_name, row.first_checked_seq])).toEqual([
      ['audit_event', '1'],
      ['audit_change', null],
    ]);
  });

  it.each([
    [
      '(a) a summary point with another hash',
      async () => {
        const store = await useW((key) => key !== wSummaryKey(9));
        putSummary(
          store,
          DAY9,
          pointsWith(9, daPoint(90, 'a'.repeat(64))),
          1,
          decAt(10, '00:10'),
          2009,
        );
        return store;
      },
      win(DA.database, DA.table, 90, 0, {
        status: 'broken',
        reason: 'anchor_mismatch',
        firstBrokenSeq: 90,
      }),
    ],
    [
      '(b) the row 90 deleted',
      async () => {
        const store = await useW();
        await world.guardOff(DRIVE_A, (admin) =>
          admin.query('delete from audit_change where seq = 90'),
        );
        return store;
      },
      win(DA.database, DA.table, 90, 0, {
        status: 'broken',
        reason: 'missing_row',
        firstBrokenSeq: 90,
      }),
    ],
    [
      '(c) another hash of row 90',
      async () => {
        const store = await useW();
        await world.guardOff(DRIVE_A, (admin) =>
          admin.query('update audit_change set hash = $1 where seq = 90', ['b'.repeat(64)]),
        );
        return store;
      },
      win(DA.database, DA.table, 90, 0, {
        status: 'broken',
        reason: 'hash_mismatch',
        firstBrokenSeq: 90,
      }),
    ],
    [
      '(d) prev_hash of row 91 is 64 times 0, and row 91 is true in itself',
      async () => {
        const store = await useW();
        await world.guardOff(DRIVE_A, async (admin) => {
          await admin.query("set timezone = 'UTC'");
          await admin.query('update audit_change set prev_hash = $1 where seq = 91', [
            '0'.repeat(64),
          ]);
          const line = await admin.query<{ line: string }>(
            'select pg_catalog.to_jsonb(t)::text as line from audit_change t where t.seq = 91',
          );
          await admin.query('update audit_change set hash = $1 where seq = 91', [
            hashLine(line.rows[0]?.line ?? ''),
          ]);
        });
        return store;
      },
      win(DA.database, DA.table, 90, 1, {
        status: 'broken',
        reason: 'prev_hash_mismatch',
        firstBrokenSeq: 91,
      }),
    ],
  ] as const)(
    'TC-R1-43-15 %s: the start row is compared with the start point',
    async (_, given, da) => {
      const store = await given();

      const run = await runWindowCheck(world, store, R);

      expectEntries(run, expectedW(da));
    },
  );

  it('TC-R1-43-16 (a) a summary that was put before the end of its day is anchor_mismatch', async () => {
    const store = await useW((key) => key !== wSummaryKey(9));
    putSummary(store, DAY9, stateOf().pointsOf(9), 1, '2026-12-09T23:59:59.999+05:30', 3009);

    const run = await runWindowCheck(world, store, R);

    // The summary is not a start point: DA starts at the lowest anchor of the window (100).
    expectEntries(
      run,
      DATABASES.flatMap((database) =>
        ANCHOR_TABLES.map((table) =>
          isDA(database, table)
            ? win(database, table, 100, 71, {
                status: 'broken',
                reason: 'anchor_mismatch',
                firstBrokenSeq: 90,
              })
            : win(database, table, 5, 1, {
                status: 'broken',
                reason: 'anchor_mismatch',
                firstBrokenSeq: 5,
              }),
        ),
      ),
    );
  });

  it('TC-R1-43-16 (b) a summary put at 00:00 IST of the next day is a start point', async () => {
    const store = await useW((key) => key !== wSummaryKey(9));
    putSummary(store, DAY9, stateOf().pointsOf(9), 1, '2026-12-10T00:00:00.000+05:30', 3009);

    const run = await runWindowCheck(world, store, R);

    expectEntries(run, expectedW());
  });

  it('TC-R1-43-17 (a) 2 summaries of 1 day with different points: anchor_mismatch at the lower seq', async () => {
    const store = await useW();
    putSummary(store, DAY9, pointsWith(9, daPoint(88)), 1, decAt(10, '00:20'), 4009);

    const run = await runWindowCheck(world, store, R);

    expectEntries(
      run,
      expectedW(
        win(DA.database, DA.table, 88, 83, {
          status: 'broken',
          reason: 'anchor_mismatch',
          firstBrokenSeq: 88,
        }),
      ),
    );
  });

  it('TC-R1-43-17 (b) 2 summaries of 1 day with the same points are ok', async () => {
    const store = await useW();
    putSummary(store, DAY9, stateOf().pointsOf(9), 1, decAt(10, '00:20'), 4009);

    const run = await runWindowCheck(world, store, R);

    expectEntries(run, expectedW());
  });

  it.each([
    ['(a) the bytes {', () => ({ key: summaryKey(DAY9, nonceOf(5009)), bytes: Buffer.from('{') })],
    [
      '(b) a true summary at a key that is not a summary key',
      () => ({
        key: 'audit-anchor-day/2026/12/09/x.json',
        bytes: summaryBytes(DAY9, stateOf().pointsOf(9), 1),
      }),
    ],
    [
      '(c) a summary with the day 2026-12-08',
      () => ({
        key: summaryKey(DAY9, nonceOf(5009)),
        bytes: summaryBytes('2026-12-08', stateOf().pointsOf(9), 1),
      }),
    ],
    [
      '(d) MAX_ANCHOR_BYTES + 1 bytes',
      () => ({ key: summaryKey(DAY9, nonceOf(5009)), bytes: padded(MAX_ANCHOR_BYTES + 1) }),
    ],
  ] as const)(
    'TC-R1-43-18 %s: a summary that cannot be read is anchor_mismatch without a seq',
    async (_, object) => {
      const store = await useW();
      const { key, bytes } = object();
      store.putAt(key, bytes, new Date(decAt(10, '00:20')));

      const run = await runWindowCheck(world, store, R);

      expectEntries(
        run,
        allW({ status: 'broken', reason: 'anchor_mismatch', firstBrokenSeq: null }),
      );
    },
  );

  it('TC-R1-43-18 (e) a summary of exactly MAX_ANCHOR_BYTES is read', async () => {
    const store = await useW();
    store.putAt(
      summaryKey(DAY9, nonceOf(5009)),
      padded(MAX_ANCHOR_BYTES),
      new Date(decAt(10, '00:20')),
    );

    const run = await runWindowCheck(world, store, R);

    expectEntries(run, expectedW());
  });

  it('TC-R1-43-19 (a) an anchor key of a day before the window is not read', async () => {
    const store = await useW();
    const at = new Date('2026-12-09T23:59:59.999+05:30');
    store.putAt(anchorKey(at, nonceOf(6001)), Buffer.from('{'), at);

    const run = await runWindowCheck(world, store, R);

    expectEntries(run, expectedW());
    const anchorCalls = store.calls.filter((call) => call.name.startsWith('audit-anchor/'));
    expect(anchorCalls.length).toBeGreaterThan(0);
    for (const call of anchorCalls) {
      expect(call.name, call.op).not.toBe('audit-anchor/');
      expect(
        call.name.slice('audit-anchor/'.length, 'audit-anchor/'.length + 10) >= '2026/12/10',
      ).toBe(true);
    }
  });

  it('TC-R1-43-19 (b) an anchor key of the first day of the window is read', async () => {
    const store = await useW();
    const at = new Date('2026-12-10T00:00:00.000+05:30');
    store.putAt(anchorKey(at, nonceOf(6001)), Buffer.from('{'), at);

    const run = await runWindowCheck(world, store, R);

    expectEntries(run, allW({ status: 'broken', reason: 'anchor_mismatch', firstBrokenSeq: null }));
  });

  it('TC-R1-43-20 the number of store calls does not grow with the history', async () => {
    changedWorld();
    const counts: Map<string, number>[] = [];
    for (const [n, first, last] of [
      [10, 48, 227],
      [60, 1248, 1427],
    ] as const) {
      const store = memoryStore();
      await stateH(world, store, n);
      store.resetCalls();

      const run = await runWindowCheck(world, store, R);

      expectEntries(
        run,
        DATABASES.flatMap((database) =>
          ANCHOR_TABLES.map((table) =>
            entry(database, table, {
              firstCheckedSeq: first,
              checkedRows: 180,
              lastSeq: last,
            }),
          ),
        ),
      );
      expect(under(store.calls, 'listOldest', 'audit-anchor/')).toHaveLength(8);
      expect(
        under(store.calls, 'listOldest', 'audit-anchor-day/').map((call) => call.name),
      ).toEqual(['audit-anchor-day/2026/12/09/']);
      expect(under(store.calls, 'getVersion', 'audit-anchor/')).toHaveLength(179);
      expect(under(store.calls, 'getVersion', 'audit-anchor-day/')).toHaveLength(1);
      const count = new Map<string, number>();
      for (const call of store.calls) {
        const name = `${call.op} ${call.name.split('/')[0] ?? ''}`;
        count.set(name, (count.get(name) ?? 0) + 1);
        const day = /([0-9]{4})\/([0-9]{2})\/([0-9]{2})/.exec(call.name);
        expect(day, call.name).not.toBeNull();
        expect(
          `${day?.[1] ?? ''}/${day?.[2] ?? ''}/${day?.[3] ?? ''}` >= '2026/12/09',
          call.name,
        ).toBe(true);
      }
      counts.push(count);
    }
    expect(counts[1]).toEqual(counts[0]);
  }, 300_000);

  it.each([
    ['(a) 00:30, 1 h 25 min after the newest anchor', '2026-12-17T00:30:00+05:30', 'ok'],
    ['(b) 01:06, 2 h 1 min after the newest anchor', '2026-12-17T01:06:00+05:30', 'missing'],
  ] as const)(
    'TC-R1-43-21 %s: the 2-hour rule uses the anchors of the window days',
    async (_, at, result) => {
      const store = await useW((key) => key !== wAnchorKey(17));
      putAnchor(store, '2026-12-16T23:05:00+05:30', 7001, stateOf().pointsOf(16));

      const run = await runWindowCheck(world, store, at, 1);

      const more: Partial<AuditChainCheckEntry> =
        result === 'ok' ? {} : { status: 'broken', reason: 'anchor_missing', firstBrokenSeq: null };
      expectEntries(
        run,
        DATABASES.flatMap((database) =>
          ANCHOR_TABLES.map((table) =>
            isDA(database, table)
              ? win(database, table, 150, 21, more)
              : win(database, table, 5, 1, more),
          ),
        ),
      );
    },
  );

  it.each([
    ['(b) a ghost anchor of 2026-12-05', 5, false],
    ['(b) a ghost anchor of 2026-12-12', 12, true],
  ] as const)(
    'TC-R1-43-22 %s: the orphan rule uses the anchors of the window',
    async (_, k, orphan) => {
      const store = await useW();
      putAnchor(store, decAt(k, '11:05'), 8001, [
        ...stateOf().pointsOf(k),
        { database: 'prb_drive_drive_ghost', table: 'audit_change', seq: 1n, hash: 'c'.repeat(64) },
      ]);

      const run = await runWindowCheck(world, store, R);

      expect(run.error).toBeUndefined();
      expect(run.entries?.slice(0, 6)).toEqual(expectedW());
      if (!orphan) {
        expect(run.entries).toHaveLength(6);
        return;
      }
      expect(run.entries).toHaveLength(7);
      expect(run.entries?.[6]).toMatchObject({
        database: 'prb_drive_drive_ghost',
        table: 'audit_change',
        status: 'broken',
        reason: 'anchor_orphan',
        firstBrokenSeq: null,
      });
    },
  );

  it.each([
    ['(c) an empty anchor of DA of 2026-12-05', 5, null],
    ['(c) an empty anchor of DA of 2026-12-12', 12, 1],
  ] as const)(
    'TC-R1-43-22 %s: the empty-anchor rule uses the anchors of the window',
    async (_, k, seq) => {
      const store = await useW();
      putAnchor(store, decAt(k, '11:05'), 9001, [
        ...stateOf()
          .pointsOf(k)
          .filter((point) => !isDA(point.database, point.table)),
        { database: DA.database, table: DA.table, seq: null, hash: null },
      ]);

      const run = await runWindowCheck(world, store, R);

      expectEntries(
        run,
        seq === null
          ? expectedW()
          : expectedW(
              win(DA.database, DA.table, 90, 81, {
                status: 'broken',
                reason: 'anchor_mismatch',
                firstBrokenSeq: seq,
              }),
            ),
      );
    },
  );

  it('TC-R1-43-22 (a) a database that is not ready with no anchor in the window is not an orphan', async () => {
    const store = await useW((key) => !key.startsWith('audit-anchor/') || key < wAnchorKey(10));
    changedWorld();
    for (let k = 10; k <= 17; k += 1) {
      putAnchor(store, decAt(k, '10:05'), k, stateOf().pointsOf(k, DRIVE_B));
    }
    await setDriveState(world, 'drive_b', 'failed');

    const windowed = await runWindowCheck(world, store, R);

    expectEntries(
      windowed,
      expectedW().filter((item) => item.database !== DRIVE_B),
    );

    const full = await runCheck(world, store, R);

    expectEntries(full, [
      ...fullW().filter((item) => item.database !== DRIVE_B),
      entry(DRIVE_B, 'audit_event', { status: 'broken', reason: 'anchor_orphan' }),
    ]);
  });

  it('TC-R1-43-23 (a) the manifest of a day before the copy days is not read', async () => {
    const manifest = objectKeys(DA.database, DA.table, '2026-12-05').manifest;
    const store = await useW((key) => key !== manifest);
    store.putAt(manifest, Buffer.from('{'), new Date(decAt(6, '01:00')));

    const windowed = await runWindowCheck(world, store, R);

    expectEntries(windowed, expectedW());

    const full = await runCheck(world, store, R);

    expectEntries(
      full,
      fullW(
        entry(DA.database, DA.table, {
          status: 'broken',
          reason: 'copy_mismatch',
          checkedRows: 170,
          lastSeq: 170,
        }),
      ),
    );
  });

  it('TC-R1-43-23 (b) the manifest of a copy day that cannot be read is copy_mismatch', async () => {
    const manifest = objectKeys(DA.database, DA.table, '2026-12-12').manifest;
    const store = await useW((key) => key !== manifest);
    store.putAt(manifest, Buffer.from('{'), new Date(decAt(13, '01:00')));

    const run = await runWindowCheck(world, store, R);

    expectEntries(
      run,
      expectedW(
        win(DA.database, DA.table, 90, 81, {
          status: 'broken',
          reason: 'copy_mismatch',
          firstBrokenSeq: null,
        }),
      ),
    );
  });

  it('TC-R1-43-23 (c) rows of the copy days with no copy are copy_mismatch', async () => {
    const missing = [13, 14, 15, 16].flatMap((k) => {
      const keys = objectKeys(DA.database, DA.table, `2026-12-${String(k)}`);
      return [keys.data, keys.manifest];
    });
    const store = await useW((key) => !missing.includes(key));

    const run = await runWindowCheck(world, store, R);

    expectEntries(
      run,
      expectedW(
        win(DA.database, DA.table, 90, 81, {
          status: 'broken',
          reason: 'copy_mismatch',
          firstBrokenSeq: 121,
        }),
      ),
    );
  });

  it('TC-R1-43-24 a check without the window is the R1-41 check', async () => {
    const store = await useW();

    const run = await runCheck(world, store, R);

    expectEntries(run, fullW());
    for (const item of run.entries ?? []) expect(item).not.toHaveProperty('firstCheckedSeq');
    expect(
      store.calls.filter((call) => call.op === 'listOldest' && call.name === 'audit-anchor/'),
    ).toHaveLength(1);
    expect(store.calls.filter((call) => call.name.startsWith('audit-anchor-day/'))).toEqual([]);
    expect((await windowCheckRows(world)).map((row) => row.first_checked_seq)).toEqual(
      Array(6).fill(null),
    );

    const result = await checkAuditChain({
      url: world.appUrl,
      database: DA.database,
      table: DA.table,
      store,
      now: () => new Date(R),
    });

    expect(result).toEqual({
      status: 'ok',
      checkedRows: 170,
      lastSeq: 170,
      firstBrokenSeq: null,
      oldestUnlinkedId: null,
      reason: null,
      triggerTable: null,
    });
  });

  it('TC-R1-43-10 (checkAuditChain) the check of 1 table with windowDays gives the values of the job', async () => {
    const store = await useW();

    const result = await checkAuditChain({
      url: world.appUrl,
      database: DA.database,
      table: DA.table,
      store,
      now: () => new Date(R),
      windowDays: 7,
    });

    expect(result).toEqual({
      status: 'ok',
      checkedRows: 81,
      lastSeq: 170,
      firstBrokenSeq: null,
      oldestUnlinkedId: null,
      reason: null,
      triggerTable: null,
      firstCheckedSeq: 90,
    });
  });

  it.each(['list', 'read'] as const)(
    'TC-R1-43-27 (%s) a storage error of the summary read fails the run',
    async (part) => {
      const store = await useW();

      const first = await runWindowCheck(world, failingSummary(store, part), R);

      expect(first.error).toBeDefined();
      expect(isStorageError(first.error)).toBe(true);
      expect(await windowCheckRows(world)).toEqual([]);

      const second = await runWindowCheck(world, store, R);

      expectEntries(second, expectedW());
    },
  );

  it('TC-R1-43-28 2 windowed checks at the same time', async () => {
    const real = await useW();
    let put = false;
    const store = wrap(real, {
      listOldest: (prefix) => {
        if (!put && prefix === 'audit-anchor/2026/12/17/') {
          put = true;
          putAnchor(real, decAt(17, '11:05'), 9901, stateOf().pointsOf(17));
        }
        return real.listOldest(prefix);
      },
    });

    const runs = await Promise.all([
      runWindowCheck(world, store, R),
      runWindowCheck(world, store, R),
    ]);

    expect(put).toBe(true);
    for (const run of runs) {
      expectEntries(run, expectedW());
      expect(linesAt(run.lines, 'error')).toEqual([]);
    }
    expect(await windowCheckRows(world)).toHaveLength(12);
    expect(await checkChanges()).toHaveLength(12);
  });

  it('TC-R1-43-29 no log line and no summary has a hash, a key or a row value', async () => {
    const lines: LogLine[] = [];
    const store = await useW();
    changedWorld();
    // 1 insert with the name রহিম শেখ in drive_a, then the link job.
    const db = world.appDb(DRIVE_A);
    await withAudit(db, CTX1, async (trx: Transaction<unknown>) => {
      await sql`insert into application (application_no, name) values (${'R43-0029'}, ${'রহিম শেখ'})`.execute(
        trx,
      );
    });
    const link = await (async () => {
      const recorded: LogLine[] = [];
      await runAuditLink({
        centralDatabaseUrl: world.appUrl,
        logger: {
          info: (fields, message) => recorded.push({ level: 'info', fields, message }),
          error: (fields, message) => recorded.push({ level: 'error', fields, message }),
        },
      });
      return recorded;
    })();
    lines.push(...link);
    const state = stateOf();

    // (1) the check of TC-R1-43-10, (2) of TC-R1-43-11 (b).
    lines.push(...(await runWindowCheck(world, store.copy(), R)).lines);
    await recalculateFrom(world, DA.database, DA.table, 125);
    lines.push(...(await runWindowCheck(world, store.copy(), R)).lines);
    // (3) of TC-R1-43-15 (a).
    const false9 = store.copy((key) => key !== wSummaryKey(9));
    putSummary(
      false9,
      DAY9,
      state
        .pointsOf(9)
        .map((point) =>
          isDA(point.database, point.table) ? { ...point, hash: 'a'.repeat(64) } : point,
        ),
      1,
      decAt(10, '00:10'),
      2009,
    );
    lines.push(...(await runWindowCheck(world, false9, R)).lines);
    // (4) of TC-R1-43-18 (a).
    const bad = store.copy();
    bad.putAt(summaryKey(DAY9, nonceOf(5009)), Buffer.from('{'), new Date(decAt(10, '00:20')));
    lines.push(...(await runWindowCheck(world, bad, R)).lines);
    // (5) of TC-R1-43-27 (list).
    const failed = await runWindowCheck(world, failingSummary(store.copy(), 'list'), R);
    expect(failed.error).toBeDefined();
    lines.push(...failed.lines);
    // (6) the anchor job of TC-R1-43-04 and of TC-R1-43-08 (first run).
    const day = memoryStore();
    expect((await stateK(world, day)).r11.error).toBeUndefined();
    const run04 = await runAnchor(world, day, '2026-12-08T01:05:00+05:30');
    expect(run04.error).toBeUndefined();
    lines.push(...run04.lines);
    const slow = memoryStore();
    expect((await stateK(world, slow)).r11.error).toBeUndefined();
    let slowed = false;
    const slowStore = wrap(slow, {
      put: (key, body, until) => {
        if (!slowed && key.startsWith('audit-anchor-day/')) {
          slowed = true;
          return Promise.reject(
            Object.assign(new Error('slow down'), { name: 'SlowDown', code: 'SlowDown' }),
          );
        }
        return slow.put(key, body, until);
      },
    });
    const run08 = await runAnchor(world, slowStore, '2026-12-08T01:05:00+05:30');
    expect(run08.error).toBeUndefined();
    expect(slowed).toBe(true);
    lines.push(...run08.lines);

    const text = JSON.stringify(lines);
    expect(text).not.toMatch(/[0-9a-f]{64}/);
    for (const word of ['audit-anchor/', 'audit-anchor-day/', 'audit/', 'postgres://', 'রহিম']) {
      expect(text).not.toContain(word);
    }
    const broken = lines.filter(
      (line) => (line.fields as { event?: string }).event === 'audit_chain_broken',
    );
    expect(broken.length).toBeGreaterThanOrEqual(3);
    for (const line of broken) expect(Object.keys(line.fields)).toEqual(BROKEN_KEYS);
    const summaries = day.keys().filter((key) => key.startsWith('audit-anchor-day/'));
    expect(summaries).toHaveLength(1);
    for (const key of summaries) {
      const bytes = await day.getOldest(key);
      const textOf = Buffer.from(bytes ?? []).toString('utf8');
      expect(textOf).not.toContain('রহিম');
      const parsed = JSON.parse(textOf) as { anchors: Record<string, unknown>[] };
      expect(Object.keys(parsed).sort()).toEqual(['anchors', 'day', 'objectCount']);
      for (const anchor of parsed.anchors) {
        expect(Object.keys(anchor).sort()).toEqual(['database', 'hash', 'seq', 'table']);
      }
    }
  }, 300_000);
});
