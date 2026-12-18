// The check of the hash chain of one audit table (design 14.3). It only reads. The steps, in this
// order; the first problem is the result:
// 1. audit_trigger_problems() of the database;
// 2. the linked rows in seq order: seq, hash and prev_hash of each row;
// 3. the highest last seq of audit_chain_check (central database) for this database and table;
// 4. an unlinked row that is older than the limit.
// With a store (the write-once copies of design 14.4), also these steps:
// - the manifests of the table (the oldest version of each *.manifest.json key, also of a key with
//   a delete marker; never audit_copy). A manifest key that is not the key of a day, or a manifest
//   over 4096 bytes, is a copy_mismatch without a seq.
//   They are read before step 2: each row of a manifest was linked before the manifest was put, so
//   step 2 reads it. The highest lastSeq of the manifests is also an expected last seq of step 3;
// - after step 2, for each manifest with rows: the oldest version of its data object, and each line
//   of it compared with the linked row of its seq;
// - after step 2, the coverage of the copies: a linked row with linked_at before 00:00 IST of the
//   day before the check day, and a seq above the highest lastSeq of the manifests (0 without a
//   manifest), has no copy in time. It is a copy_mismatch at the lowest such seq. The check day is
//   the IST day of `now` when it is given, else of the database time.
// With a store, also the anchors of the hourly anchor job (R1-41):
// - all anchor objects (the oldest version of each key under audit-anchor/) are read before step 2,
//   after the manifests: each anchor names a row that was linked before the anchor was put, so
//   step 2 reads it. A job gives the anchors that it read 1 time for the run;
// - after step 2, each anchored seq is compared with the linked row of that seq: a missing row,
//   another hash, or 2 anchored hashes is an anchor_mismatch at that seq. An anchor or an object
//   that cannot be read is an anchor_mismatch at its seq, or without a seq. The anchored seqs are
//   not expected last seqs of step 3;
// - after the compare, the empty anchors (seq null, hash null; item gate of the owner review, round
//   2): an empty anchor is never compared with a row. When the table has a linked row and its newest
//   empty anchor is more than EMPTY_ANCHOR_SKEW_MS after linked_at of its first linked row (lowest
//   seq), it is an anchor_mismatch at the seq of that row. The job writes an empty anchor only
//   after it waited for a link that runs (round 3), so an honest one is before that linked_at;
// - then the age of the anchors (owner answer Q-a): a table with a linked row needs an anchor that
//   is not empty at most ANCHOR_MAX_AGE_MS old. The start is the later of the newest time of such
//   an anchor of the table and linked_at of its first linked row; the time of an anchor is the
//   lower of anchoredAt and the LastModified of its object. When the time of the read of the
//   anchors (`readAt` of the AnchorSet: `now`, else the database time of prb_central, taken just
//   before the listing) is more than the limit after the start, it is an anchor_missing without a
//   seq. A table with no linked row needs no anchor. The time of the read, not the time after the
//   chain walk: a job reads the anchors 1 time, and a run can be longer than 1 hour.
// A problem of step 1 or 2 is the result. Else the problem with the lowest seq of step 3, of the
// copies and of the anchors is the result (a problem without a known seq after the others; on the
// same seq, step 3 and the copies before the anchors; anchor_missing after the other problems without
// a seq), then step 4.
// R1-43, the windowed check (decisions D9 to D15 of the item plan): with `windowDays` and a store
// (or with an AnchorSet of readWindowAnchors), the anchors are only those of the IST days of the
// window, read before the manifests. Each table starts at its start point of the set (the point of
// the summaries of the start day, else the lowest anchor of the window, else seq 1): the walk
// reads from the start row s. No row s is missing_row at s; then hash_mismatch at s when the
// stored hash is not the computed hash; then anchor_mismatch at s when the hash is not the 1 hash
// of the start point. prev_hash of row s is not compared (for s = 1 it must be 64 times 0, as in
// the full walk). Rows below s are not read by the walk. The manifests are only those of the copy
// days of the window (the start day and the anchor days), and the coverage rule only counts the
// rows linked from 00:00 IST of the start day, above the start seq. The rules of the anchors (the
// compare, the empty anchors, the 2-hour rule) use the anchors of the window. The result then has
// the field firstCheckedSeq: s, or 1 for a walk from seq 1 of a table with a linked row, or null.
// Without a window the check and its result are the check of R1-41 (no field firstCheckedSeq).
// The table name is never put into SQL text: each query has one fixed statement for each table.
import { createHash } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import { readWindowAnchors } from './anchor-window.js';
import { readAnchors, type AnchorSet, type AnchorStart, type TableAnchors } from './anchors.js';
import { JsonNumber } from './canonical-json.js';
import { openAuditDatabases } from './databases.js';
import { addDays, copyPrefix, endOfIstDay, istDay } from './days.js';
import { auditHash, parseAuditLine, type AuditRow, type AuditTable } from './hash.js';
import { SHA256_HEX, decode, jsonObject, seqOf } from './json-read.js';
import { readLinkedRows } from './rows.js';
import {
  MAX_COPY_OBJECT_BYTES,
  storage,
  type AuditStore,
  type AuditStoreKey,
  type AuditStoredVersion,
} from './store.js';

export type ChainReason =
  | 'hash_mismatch'
  | 'prev_hash_mismatch'
  | 'missing_row'
  | 'copy_mismatch'
  | 'trigger_missing'
  | 'unlinked_row_too_old'
  | 'anchor_mismatch'
  | 'anchor_missing'
  | 'anchor_orphan';

export interface ChainCheckResult {
  status: 'ok' | 'broken';
  checkedRows: number; // the linked rows read before the first problem
  lastSeq: number | null; // the seq of the last of those rows
  firstBrokenSeq: number | null;
  oldestUnlinkedId: string | null; // a bigint as text
  reason: ChainReason | null;
  triggerTable: string | null; // the table of a trigger_missing result (plan change P6)
  // R1-43: only in a windowed check. The seq of the first row that the walk read (the start
  // seq), 1 for a walk from seq 1, or null when the table has no linked row. Rows below it are not
  // checked.
  firstCheckedSeq?: number | null;
}

export interface ChainCheckOptions {
  url: string; // CENTRAL_DATABASE_URL (login prb_app)
  database: string; // 'prb_central' or 'prb_drive_<code>'
  table: AuditTable;
  unlinkedMaxAgeMinutes?: number; // default 60
  store?: AuditStore; // the write-once copies and anchors to compare with; none: no compare
  anchors?: AnchorSet; // the anchors that a job read for the run; none: read with `store`
  // The check time of the coverage rule, and the read time of the anchors (when the check reads
  // them); default: the database time.
  now?: () => Date;
  // R1-43: the window days of a windowed check (with `store`, when `anchors` is not given). No
  // effect without a store.
  windowDays?: number;
}

const PAGE_ROWS = 1000;
const ZERO_HASH = '0'.repeat(64);
const DEFAULT_MAX_AGE_MINUTES = 60;
const MANIFEST_SUFFIX = '.manifest.json';
// The key of a manifest after the prefix: the day YYYY/MM/DD.
const MANIFEST_NAME = /^[0-9]{4}\/[0-9]{2}\/[0-9]{2}\.manifest\.json$/;
const MAX_MANIFEST_BYTES = 4096;
const DATA_SUFFIX = '.ndjson';
// The highest age of the newest anchor of a table with a linked row (owner answer Q-a): 2 hours.
export const ANCHOR_MAX_AGE_MS = 2 * 60 * 60 * 1000;
// The highest time of an empty anchor after linked_at of the first linked row of its table: the
// clocks of the worker (anchoredAt) and of the database (linked_at) can differ. 5 minutes is the
// limit of the link guard (a linked_at at most 5 minutes after the database clock).
export const EMPTY_ANCHOR_SKEW_MS = 5 * 60 * 1000;

interface Walk {
  checkedRows: number;
  lastSeq: bigint | null;
  firstCheckedSeq: bigint | null; // R1-43
  windowed: boolean; // R1-43: the result has firstCheckedSeq
}

function result(walk: Walk, fields: Partial<ChainCheckResult>): ChainCheckResult {
  const first = walk.firstCheckedSeq === null ? null : Number(walk.firstCheckedSeq);
  return {
    status: 'broken',
    checkedRows: walk.checkedRows,
    lastSeq: walk.lastSeq === null ? null : Number(walk.lastSeq),
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
    ...(walk.windowed ? { firstCheckedSeq: first } : {}),
    ...fields,
  };
}

// Step 1. A problem of a data table is a problem of audit_change (its rows go there).
async function triggerProblem(db: Kysely<unknown>, table: AuditTable): Promise<string | undefined> {
  const problems = await sql<{
    table_name: string;
  }>`select table_name from public.audit_trigger_problems()`.execute(db);
  const forTable = (name: string): boolean =>
    table === 'audit_event' ? name === 'audit_event' : name !== 'audit_event';
  return problems.rows.find((row) => forTable(row.table_name))?.table_name;
}

// The row of the line and its hash, or null when the line cannot be read or hashed. Only a changed
// row gives null (for example a recorded_at of infinity gives a TypeError of auditHash). This is
// code without the database: no error of the connection comes from here.
function readRow(line: string, table: AuditTable): { row: AuditRow; hash: string } | null {
  try {
    const row = parseAuditLine(line);
    return { row, hash: auditHash(row, table) };
  } catch {
    return null;
  }
}

// Step 2. Reads pages of PAGE_ROWS rows, each in its own short transaction. R1-43: with a start
// point, the walk starts at the start row (see the header).
async function walkChain(
  db: Kysely<unknown>,
  table: AuditTable,
  walk: Walk,
  start?: AnchorStart,
): Promise<Partial<ChainCheckResult> | undefined> {
  let prevHash = ZERO_HASH;
  const firstSeq = start?.seq ?? 1n;
  // Without a start row above 1, the first page has no lower bound: a row with seq 0 or less (down
  // to the lowest bigint) is not in the chain, and is a problem of the first row.
  let afterSeq: bigint | null = firstSeq > 1n ? firstSeq - 1n : null;
  if (start !== undefined) walk.firstCheckedSeq = start.seq;
  for (;;) {
    const rows = await readLinkedRows(db, table, afterSeq, PAGE_ROWS);
    if (start !== undefined && walk.lastSeq === null && rows.length === 0) {
      return { reason: 'missing_row', firstBrokenSeq: Number(firstSeq) };
    }
    if (rows.length > 0 && walk.firstCheckedSeq === null) walk.firstCheckedSeq = 1n;
    for (const linked of rows) {
      const seq = BigInt(linked.seq);
      const isStart = walk.lastSeq === null;
      const expected = isStart ? firstSeq : (walk.lastSeq ?? 0n) + 1n;
      if (seq !== expected) return { reason: 'missing_row', firstBrokenSeq: Number(expected) };
      const read = readRow(linked.line, table);
      if (read === null || read.row.hash !== read.hash) {
        return { reason: 'hash_mismatch', firstBrokenSeq: Number(seq) };
      }
      // prev_hash of a start row above 1 is not compared: no row below it is read.
      if (!(isStart && seq > 1n) && read.row.prev_hash !== prevHash) {
        return { reason: 'prev_hash_mismatch', firstBrokenSeq: Number(seq) };
      }
      if (isStart && start !== undefined) {
        if (start.hashes.size !== 1 || !start.hashes.has(read.hash)) {
          return { reason: 'anchor_mismatch', firstBrokenSeq: Number(seq) };
        }
      }
      prevHash = read.hash;
      walk.lastSeq = seq;
      walk.checkedRows += 1;
    }
    if (rows.length < PAGE_ROWS) return undefined;
    afterSeq = walk.lastSeq;
  }
}

// Step 3. The highest last seq of the earlier checks of this database and table, or null.
async function expectedLastSeq(
  central: Kysely<unknown>,
  database: string,
  table: AuditTable,
): Promise<bigint | null> {
  const found = await sql<{ last: string | null }>`select max(last_seq)::text as last
    from public.audit_chain_check
    where database_name = ${database} and table_name = ${table}`.execute(central);
  const last = found.rows[0]?.last ?? null;
  return last === null ? null : BigInt(last);
}

// A problem of step 3 or of the copies. seq null: the seq is not known.
interface Problem {
  reason: ChainReason;
  seq: bigint | null;
}

// The problem with the lowest seq; on the same seq, the first. A problem with seq null comes after
// the others.
function lowest(problems: readonly Problem[]): Problem | undefined {
  let found: Problem | undefined;
  for (const problem of problems) {
    const lower =
      found === undefined ||
      (problem.seq !== null && (found.seq === null || problem.seq < found.seq));
    if (lower) found = problem;
  }
  return found;
}

// A manifest with rows: its data object holds rowCount lines, of seq firstSeq to lastSeq.
interface Manifest {
  key: string;
  firstSeq: bigint;
  lastSeq: bigint;
  rowCount: bigint;
  sha256: string;
  data: AuditStoredVersion | undefined; // the oldest version of the data object
}

interface Manifests {
  withRows: Manifest[];
  lastSeq: bigint | null; // the highest lastSeq
  problems: Problem[]; // the manifests that cannot be read
}

// Reads one manifest: the manifest written by the daily copy ({ firstSeq, lastSeq, rowCount,
// lastHash, sha256 }), with rows or without. Else a problem at its firstSeq, if that is known.
function readManifest(
  key: string,
  bytes: Uint8Array,
  data: AuditStoredVersion | undefined,
): Manifest | 'empty' | Problem {
  const text = decode(bytes);
  const fields = text === undefined ? undefined : jsonObject(text);
  const firstSeq = seqOf(fields?.firstSeq);
  const lastSeq = seqOf(fields?.lastSeq);
  const rowCount = fields?.rowCount;
  const sha256 = fields?.sha256;
  if (typeof sha256 === 'string' && SHA256_HEX.test(sha256)) {
    const isZero = rowCount instanceof JsonNumber && rowCount.source === '0';
    if (isZero && fields?.firstSeq === null && fields.lastSeq === null) return 'empty';
    const count = seqOf(rowCount);
    if (firstSeq !== undefined && lastSeq !== undefined && count !== undefined) {
      if (count === lastSeq - firstSeq + 1n) {
        return { key, firstSeq, lastSeq, rowCount: count, sha256, data };
      }
    }
  }
  return { reason: 'copy_mismatch', seq: firstSeq ?? null };
}

// The manifests of the copies of the table, each read in its oldest version, from 1 listing of
// the versions: a delete marker does not hide a key. A data object without a manifest is not read:
// the next daily copy puts its manifest. A manifest at a key that is not the key of a day, with no
// version, or over MAX_MANIFEST_BYTES is not read: it is a problem without a seq.
// R1-43: with `copyDays`, 1 listing for each day with the prefix of that day (its manifest and its
// data object); no other day is listed.
async function readManifests(
  store: AuditStore,
  database: string,
  table: AuditTable,
  copyDays?: readonly string[],
): Promise<Manifests> {
  const manifests: Manifests = { withRows: [], lastSeq: null, problems: [] };
  const prefix = copyPrefix(database, table);
  const keys: AuditStoreKey[] = [];
  if (copyDays === undefined) {
    keys.push(...(await storage(() => store.listOldest(prefix))));
  } else {
    for (const day of copyDays) {
      const dayPrefix = `${prefix}${day.replaceAll('-', '/')}.`;
      keys.push(...(await storage(() => store.listOldest(dayPrefix))));
    }
  }
  const versions = new Map(keys.map((entry) => [entry.key, entry.oldest]));
  for (const { key, oldest } of keys) {
    if (!key.endsWith(MANIFEST_SUFFIX)) continue;
    const named = key.startsWith(prefix) && MANIFEST_NAME.test(key.slice(prefix.length));
    if (!named || oldest === undefined || oldest.size > MAX_MANIFEST_BYTES) {
      manifests.problems.push({ reason: 'copy_mismatch', seq: null });
      continue;
    }
    const bytes = await storage(() => store.getVersion(key, oldest.versionId));
    const dataKey = `${key.slice(0, -MANIFEST_SUFFIX.length)}${DATA_SUFFIX}`;
    const read = readManifest(key, bytes, versions.get(dataKey));
    if (read === 'empty') continue;
    if ('reason' in read) {
      manifests.problems.push(read);
      continue;
    }
    manifests.withRows.push(read);
    if (manifests.lastSeq === null || read.lastSeq > manifests.lastSeq) {
      manifests.lastSeq = read.lastSeq;
    }
  }
  return manifests;
}

// The seq and the hash of each line of a data object, or null when the number of lines is not
// rowCount, or a line cannot be read or has a seq outside the manifest.
function readLines(bytes: Uint8Array, manifest: Manifest): { seq: bigint; hash: unknown }[] | null {
  const text = decode(bytes);
  if (text === undefined) return null;
  const lines = (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n');
  if (BigInt(lines.length) !== manifest.rowCount) return null;
  const read: { seq: bigint; hash: unknown }[] = [];
  for (const line of lines) {
    const fields = jsonObject(line);
    const seq = seqOf(fields?.seq);
    if (seq === undefined || seq < manifest.firstSeq || seq > manifest.lastSeq) return null;
    read.push({ seq, hash: fields?.hash });
  }
  return read;
}

// The hash of each linked row with one of the seqs (bigint texts), by seq text.
async function rowHashes(
  db: Kysely<unknown>,
  table: AuditTable,
  seqs: readonly string[],
): Promise<Map<string, string>> {
  const found =
    table === 'audit_event'
      ? await sql<{ seq: string; hash: string }>`select t.seq::text as seq, t.hash
          from public.audit_event t where t.seq = any(${seqs}::bigint[])`.execute(db)
      : await sql<{ seq: string; hash: string }>`select t.seq::text as seq, t.hash
          from public.audit_change t where t.seq = any(${seqs}::bigint[])`.execute(db);
  return new Map(found.rows.map((row) => [row.seq, row.hash]));
}

// Compares the data object of one manifest with the linked rows. The problem with the lowest seq,
// or undefined. A data object that is missing, over MAX_COPY_OBJECT_BYTES (not read), with other
// bytes than the manifest, with another number of lines than rowCount, or with a line that cannot
// be read is a copy_mismatch at the firstSeq of the manifest.
async function compareCopy(
  db: Kysely<unknown>,
  store: AuditStore,
  table: AuditTable,
  manifest: Manifest,
): Promise<Problem | undefined> {
  const atFirst: Problem = { reason: 'copy_mismatch', seq: manifest.firstSeq };
  const { data } = manifest;
  if (data === undefined || data.size > MAX_COPY_OBJECT_BYTES) return atFirst;
  const dataKey = `${manifest.key.slice(0, -MANIFEST_SUFFIX.length)}${DATA_SUFFIX}`;
  const bytes = await storage(() => store.getVersion(dataKey, data.versionId));
  if (createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) return atFirst;
  const lines = readLines(bytes, manifest);
  if (lines === null) return atFirst;
  const problems: Problem[] = [];
  for (let start = 0; start < lines.length; start += PAGE_ROWS) {
    const page = lines.slice(start, start + PAGE_ROWS);
    const hashes = await rowHashes(
      db,
      table,
      page.map((line) => line.seq.toString()),
    );
    for (const line of page) {
      const hash = hashes.get(line.seq.toString());
      if (hash === undefined) problems.push({ reason: 'missing_row', seq: line.seq });
      else if (hash !== line.hash) problems.push({ reason: 'copy_mismatch', seq: line.seq });
    }
  }
  return lowest(problems);
}

// Compares the linked rows with the anchors of the table. Each anchor that cannot be read is a
// problem at its seq (null: not known). Then the anchored seqs in seq order, 1 query for each
// page: a seq with no row, with another hash than the row, or with 2 anchored hashes is a
// problem. The seqs are in order, so the first problem is the lowest: the compare stops there.
async function compareAnchors(
  db: Kysely<unknown>,
  table: AuditTable,
  anchors: TableAnchors,
): Promise<Problem[]> {
  const problems: Problem[] = anchors.badSeqs.map((seq) => ({ reason: 'anchor_mismatch', seq }));
  const seqs = [...anchors.points.keys()]
    .map((seq) => BigInt(seq))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((seq) => seq.toString());
  for (let start = 0; start < seqs.length; start += PAGE_ROWS) {
    const page = seqs.slice(start, start + PAGE_ROWS);
    const hashes = await rowHashes(db, table, page);
    for (const seq of page) {
      const hash = hashes.get(seq);
      const anchored = anchors.points.get(seq);
      if (hash === undefined || anchored?.size !== 1 || !anchored.has(hash)) {
        problems.push({ reason: 'anchor_mismatch', seq: BigInt(seq) });
        return problems;
      }
    }
  }
  return problems;
}

// The check time: `now` when it is given, else the database time. Also the read time of the
// anchors (with the central database).
export async function checkTime(db: Kysely<unknown>, now: (() => Date) | undefined): Promise<Date> {
  if (now !== undefined) return now();
  const found = await sql<{
    ms: number;
  }>`select extract(epoch from pg_catalog.now())::float8 * 1000 as ms`.execute(db);
  return new Date(found.rows[0]?.ms ?? Number.NaN);
}

// The start of the coverage: 00:00 IST of the day before the check day. A row linked before it
// must have a copy.
function coverageStart(at: Date): Date {
  return endOfIstDay(addDays(istDay(at), -2));
}

// The seq of the linked row with the lowest seq and its linked_at in ms, or undefined when no row
// is linked.
async function firstLinked(
  db: Kysely<unknown>,
  table: AuditTable,
): Promise<{ seq: bigint; ms: number } | undefined> {
  const found =
    table === 'audit_event'
      ? await sql<{ seq: string; ms: number }>`select t.seq::text as seq,
          extract(epoch from t.linked_at)::float8 * 1000 as ms
          from public.audit_event t where t.seq is not null order by t.seq limit 1`.execute(db)
      : await sql<{ seq: string; ms: number }>`select t.seq::text as seq,
          extract(epoch from t.linked_at)::float8 * 1000 as ms
          from public.audit_change t where t.seq is not null order by t.seq limit 1`.execute(db);
  const row = found.rows[0];
  return row === undefined ? undefined : { seq: BigInt(row.seq), ms: row.ms };
}

// The problems of the times of the anchors of a table with a linked row:
// - an empty anchor more than EMPTY_ANCHOR_SKEW_MS after linked_at of the first linked row is an
//   anchor_mismatch at the seq of that row. An honest empty anchor is always before that linked_at:
//   the job takes anchoredAt before its reads, and it writes an empty anchor only when a read after
//   the advisory lock of the link of the table (item gate of the owner review, round 3) saw no
//   linked row. A link that ran at that time was waited for, and its rows were seen (a point
//   anchor), also when it started more than 5 minutes before. audit_link sets linked_at after it
//   takes the same lock, so each later link has a linked_at after the read (the skew allows for
//   the clocks of the worker and the database). A later empty anchor means that the read did not
//   see rows that were linked: for example a superuser who hid the rows at the time of the read;
// - anchor_missing when the newest anchor that is not empty (or the first linked row, when that is
//   later) is more than ANCHOR_MAX_AGE_MS before `readAt`, the time of the read of the anchors.
async function anchorTimes(
  db: Kysely<unknown>,
  table: AuditTable,
  anchors: TableAnchors,
  readAt: Date,
): Promise<Problem[]> {
  const first = await firstLinked(db, table);
  if (first === undefined) return [];
  const problems: Problem[] = [];
  const emptyAt = anchors.newestEmptyAt?.getTime();
  if (emptyAt !== undefined && emptyAt > first.ms + EMPTY_ANCHOR_SKEW_MS) {
    problems.push({ reason: 'anchor_mismatch', seq: first.seq });
  }
  const start = Math.max(anchors.newestAt?.getTime() ?? Number.NEGATIVE_INFINITY, first.ms);
  if (readAt.getTime() - start > ANCHOR_MAX_AGE_MS) {
    problems.push({ reason: 'anchor_missing', seq: null });
  }
  return problems;
}

// The lowest seq of the linked rows with a seq above `after` and linked_at before `before`.
async function uncopiedSeq(
  db: Kysely<unknown>,
  table: AuditTable,
  after: bigint,
  before: Date,
): Promise<bigint | undefined> {
  const found =
    table === 'audit_event'
      ? await sql<{ seq: string | null }>`select min(t.seq)::text as seq from public.audit_event t
          where t.seq > ${after.toString()}::bigint
            and t.linked_at < ${before.toISOString()}::timestamptz`.execute(db)
      : await sql<{ seq: string | null }>`select min(t.seq)::text as seq from public.audit_change t
          where t.seq > ${after.toString()}::bigint
            and t.linked_at < ${before.toISOString()}::timestamptz`.execute(db);
  const seq = found.rows[0]?.seq ?? null;
  return seq === null ? undefined : BigInt(seq);
}

// R1-43: the coverage rule of a windowed check. The lowest seq of the linked rows with a seq above
// `after`, and linked_at from `from` and before `before`.
async function uncopiedSeqSince(
  db: Kysely<unknown>,
  table: AuditTable,
  after: bigint,
  from: Date,
  before: Date,
): Promise<bigint | undefined> {
  const found =
    table === 'audit_event'
      ? await sql<{ seq: string | null }>`select min(t.seq)::text as seq from public.audit_event t
          where t.seq > ${after.toString()}::bigint
            and t.linked_at >= ${from.toISOString()}::timestamptz
            and t.linked_at < ${before.toISOString()}::timestamptz`.execute(db)
      : await sql<{ seq: string | null }>`select min(t.seq)::text as seq from public.audit_change t
          where t.seq > ${after.toString()}::bigint
            and t.linked_at >= ${from.toISOString()}::timestamptz
            and t.linked_at < ${before.toISOString()}::timestamptz`.execute(db);
  const seq = found.rows[0]?.seq ?? null;
  return seq === null ? undefined : BigInt(seq);
}

// The anchors of the check: those of the job, else read with the store (windowed with
// windowDays), else none. The time of the read of the anchors is taken just before the listing.
async function anchorsOf(
  central: Kysely<unknown>,
  options: ChainCheckOptions,
): Promise<AnchorSet | undefined> {
  if (options.anchors !== undefined) return options.anchors;
  const { store, windowDays } = options;
  if (store === undefined) return undefined;
  const readAt = await checkTime(central, options.now);
  return windowDays === undefined
    ? readAnchors(store, readAt)
    : readWindowAnchors(store, readAt, windowDays);
}

// Step 4. The lowest id of the unlinked rows whose recorded_at is older than the database time
// minus the limit. The order is by the bigint column t.id: `order by id` would take the output
// column (text), and '10' comes before '9'.
async function oldUnlinkedId(
  db: Kysely<unknown>,
  table: AuditTable,
  minutes: number,
): Promise<string | undefined> {
  const found =
    table === 'audit_event'
      ? await sql<{ id: string }>`select t.id::text as id from public.audit_event t
          where t.seq is null
            and t.recorded_at < pg_catalog.now() - ${minutes}::float8 * interval '1 minute'
          order by t.id limit 1`.execute(db)
      : await sql<{ id: string }>`select t.id::text as id from public.audit_change t
          where t.seq is null
            and t.recorded_at < pg_catalog.now() - ${minutes}::float8 * interval '1 minute'
          order by t.id limit 1`.execute(db);
  return found.rows[0]?.id;
}

async function runSteps(
  central: Kysely<unknown>,
  db: Kysely<unknown>,
  options: ChainCheckOptions,
): Promise<ChainCheckResult> {
  const { database, table, store } = options;
  // A windowed check reads its anchors first: the window gives the copy days.
  const windowed =
    store !== undefined &&
    (options.anchors?.window !== undefined ||
      (options.anchors === undefined && options.windowDays !== undefined));
  const walk: Walk = { checkedRows: 0, lastSeq: null, firstCheckedSeq: null, windowed };

  const triggerTable = await triggerProblem(db, table);
  if (triggerTable !== undefined) {
    return result(walk, { reason: 'trigger_missing', triggerTable });
  }

  let anchorSet = windowed ? await anchorsOf(central, options) : undefined;
  const window = anchorSet?.window;
  const manifests =
    store === undefined ? undefined : await readManifests(store, database, table, window?.copyDays);
  if (!windowed) anchorSet = await anchorsOf(central, options);
  const anchors = anchorSet?.forTable(database, table);
  const start = anchorSet?.startFor?.(database, table) ?? undefined;

  const chainProblem = await walkChain(db, table, walk, start);
  if (chainProblem !== undefined) return result(walk, chainProblem);

  const problems: Problem[] = [];
  const checked = await expectedLastSeq(central, database, table);
  const copied = manifests?.lastSeq ?? null;
  const expected = checked === null || (copied !== null && copied > checked) ? copied : checked;
  const read = walk.lastSeq ?? 0n;
  if (expected !== null && expected > read)
    problems.push({ reason: 'missing_row', seq: read + 1n });
  if (store !== undefined && manifests !== undefined) {
    problems.push(...manifests.problems);
    for (const manifest of manifests.withRows) {
      const problem = await compareCopy(db, store, table, manifest);
      if (problem !== undefined) problems.push(problem);
    }
    // The coverage rule has its own check time; the anchor rules use the read time of the anchors.
    const before = coverageStart(await checkTime(db, options.now));
    let uncopied: bigint | undefined;
    if (window === undefined) {
      uncopied = await uncopiedSeq(db, table, copied ?? 0n, before);
    } else {
      // A row linked before the copy days is outside the window: an older copy holds it.
      const from = endOfIstDay(addDays(window.startDay, -1));
      const startSeq = start?.seq ?? 0n;
      const after = copied !== null && copied > startSeq ? copied : startSeq;
      uncopied = await uncopiedSeqSince(db, table, after, from, before);
    }
    if (uncopied !== undefined) problems.push({ reason: 'copy_mismatch', seq: uncopied });
  }
  if (anchorSet !== undefined && anchors !== undefined) {
    problems.push(...(await compareAnchors(db, table, anchors)));
    problems.push(...(await anchorTimes(db, table, anchors, anchorSet.readAt)));
  }
  const first = lowest(problems);
  if (first !== undefined) {
    const firstBrokenSeq = first.seq === null ? null : Number(first.seq);
    return result(walk, { reason: first.reason, firstBrokenSeq });
  }

  const minutes = options.unlinkedMaxAgeMinutes ?? DEFAULT_MAX_AGE_MINUTES;
  const oldestUnlinkedId = await oldUnlinkedId(db, table, minutes);
  if (oldestUnlinkedId !== undefined) {
    return result(walk, { reason: 'unlinked_row_too_old', oldestUnlinkedId });
  }
  return result(walk, { status: 'ok' });
}

// Each pool of the check is closed, also on an error. An error of the close does not hide the
// error of the check.
export async function checkAuditChain(options: ChainCheckOptions): Promise<ChainCheckResult> {
  const databases = openAuditDatabases(options.url);
  let checked: ChainCheckResult;
  try {
    const ref = await databases.find(options.database);
    if (ref === undefined) throw new Error('unknown_audit_database');
    checked = await runSteps(databases.central, databases.open(ref), options);
  } catch (error) {
    await databases.close().catch(() => undefined);
    throw error;
  }
  await databases.close();
  return checked;
}
