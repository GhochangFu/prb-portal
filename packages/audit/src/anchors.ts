// The anchor objects of the hourly anchor (design 14.4, R1-41). Each run of the job audit-anchor
// puts 1 object in the write-once store (decision D1 of the item plan): the last linked seq and
// its hash of each audit table that the run read. The chain check compares each chain with all
// anchors. Only this file and the put step of the job know the layout of the objects.
// The key is different for each run: audit-anchor/YYYY/MM/DD/HH/mmssSSS-<nonce>.json, with the
// IST clock of the job and 32 random hexadecimal characters. Thus nobody can put an object at the
// key of a future run, and 2 runs never put 2 versions of 1 key.
import { JsonNumber, canonicalJson } from './canonical-json.js';
import { istClock, istDay, retainUntil } from './days.js';
import { AuditJobError } from './errors.js';
import type { AuditTable } from './hash.js';
import { SHA256_HEX, decode, jsonObject, seqOf } from './json-read.js';
import type { AnchorWindow } from './anchor-window.js';
import { storage, type AuditStore, type AuditStoreKey } from './store.js';

// The prefix of the anchor keys. It is outside audit/: the chain check and the daily copy never
// read an anchor as a copy or a manifest.
export const ANCHOR_PREFIX = 'audit-anchor/';
// The largest anchor object. The writer refuses a larger body, and the check does not read one.
export const MAX_ANCHOR_BYTES = 1_048_576;

// The anchor of 1 database and 1 audit table.
export interface AuditAnchor {
  database: string;
  table: AuditTable;
  seq: bigint | null; // null: the table has no linked row
  hash: string | null;
}

// An anchor as the check reads it: a seq and its hash, a table with no linked row, or an anchor
// that cannot be read (with its seq when the seq can be read).
export type ReadAnchor =
  | { database: string; table: AuditTable; kind: 'point'; seq: bigint; hash: string }
  | { database: string; table: AuditTable; kind: 'empty' }
  | { database: string; table: AuditTable; kind: 'bad'; seq: bigint | null };

// The key after the prefix: YYYY/MM/DD/HH/mmssSSS-<nonce>.json.
const ANCHOR_NAME =
  /^[0-9]{4}\/(0[1-9]|1[0-2])\/(0[1-9]|[12][0-9]|3[01])\/([01][0-9]|2[0-3])\/[0-5][0-9][0-5][0-9][0-9]{3}-[0-9a-f]{32}\.json$/;
const NONCE = /^[0-9a-f]{32}$/;
const ANCHORED_AT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;
// The name of a database in an anchor or a summary (the reader refuses any other).
export const DATABASE_NAME = /^[a-z0-9_]{1,63}$/;
const OBJECT_FIELDS = new Set(['anchoredAt', 'anchors']);
const ANCHOR_FIELDS = new Set(['database', 'table', 'seq', 'hash']);

// The key of the anchor object of a run at the time `at`. TypeError for a nonce that is not 32
// lowercase hexadecimal characters.
export function anchorKey(at: Date, nonce: string): string {
  if (!NONCE.test(nonce)) throw new TypeError('bad anchor nonce');
  const clock = istClock(at); // 'YYYY-MM-DDTHH:mm:ss.SSS'
  const day = clock.slice(0, 10).replaceAll('-', '/');
  const time = `${clock.slice(14, 16)}${clock.slice(17, 19)}${clock.slice(20, 23)}`;
  return `${ANCHOR_PREFIX}${day}/${clock.slice(11, 13)}/${time}-${nonce}.json`;
}

// The prefix of the anchor keys of 1 IST day ('YYYY-MM-DD'): audit-anchor/YYYY/MM/DD/.
export function anchorPrefixOfDay(day: string): string {
  return `${ANCHOR_PREFIX}${day.replaceAll('-', '/')}/`;
}

// True when the key is an anchor key.
export function isAnchorKey(key: string): boolean {
  return key.startsWith(ANCHOR_PREFIX) && ANCHOR_NAME.test(key.slice(ANCHOR_PREFIX.length));
}

// The Object Lock retain-until time of the anchor object of a run: the end of the IST day of the
// run plus the retention days (as the daily copy of the same day).
export function anchorRetainUntil(at: Date, retentionDays: number): Date {
  return retainUntil(istDay(at), retentionDays);
}

// The bytes of the anchor object of a run: canonical JSON, UTF-8. A seq is a JSON number with the
// digits of the bigint. AuditJobError('anchor_database_invalid') for a database name that the
// reader refuses (the check would not read the object), AuditJobError('anchor_too_large') for a
// body over MAX_ANCHOR_BYTES.
export function anchorBytes(anchoredAt: Date, anchors: readonly AuditAnchor[]): Buffer {
  if (anchors.some((anchor) => !DATABASE_NAME.test(anchor.database))) {
    throw new AuditJobError('anchor_database_invalid');
  }
  const body = Buffer.from(
    canonicalJson({
      anchoredAt: anchoredAt.toISOString(),
      anchors: anchors.map((anchor) => ({
        database: anchor.database,
        table: anchor.table,
        seq: anchor.seq === null ? null : new JsonNumber(anchor.seq.toString()),
        hash: anchor.hash,
      })),
    }),
    'utf8',
  );
  if (body.length > MAX_ANCHOR_BYTES) throw new AuditJobError('anchor_too_large');
  return body;
}

function isAuditTable(value: unknown): value is AuditTable {
  return value === 'audit_event' || value === 'audit_change';
}

// Reads 1 anchor of the list. Undefined when the anchor cannot say its database and table.
function readAnchor(element: unknown): ReadAnchor | undefined {
  if (typeof element !== 'object' || element === null || Array.isArray(element)) return undefined;
  if (element instanceof JsonNumber) return undefined;
  const fields = element as Record<string, unknown>;
  const { database, table } = fields;
  if (typeof database !== 'string' || !DATABASE_NAME.test(database) || !isAuditTable(table)) {
    return undefined;
  }
  const seq = seqOf(fields.seq);
  if (Object.keys(fields).some((key) => !ANCHOR_FIELDS.has(key))) {
    return { database, table, kind: 'bad', seq: seq ?? null };
  }
  if ('seq' in fields && 'hash' in fields && fields.seq === null && fields.hash === null) {
    return { database, table, kind: 'empty' };
  }
  if (seq !== undefined && typeof fields.hash === 'string' && SHA256_HEX.test(fields.hash)) {
    return { database, table, kind: 'point', seq, hash: fields.hash };
  }
  return { database, table, kind: 'bad', seq: seq ?? null };
}

// An anchor object as the check reads it: its anchoredAt text and its anchors.
interface ReadObject {
  anchoredAt: string;
  anchors: ReadAnchor[];
}

// Reads the bytes of an anchor object. Null when the object cannot be read: not UTF-8, not a JSON
// object, other fields than anchoredAt and anchors, or an anchor that cannot say its database
// and table. 2 or more anchors of 1 database and table are each 'bad'.
export function readAnchorObject(bytes: Uint8Array): ReadAnchor[] | null {
  return readObject(bytes)?.anchors ?? null;
}

function readObject(bytes: Uint8Array): ReadObject | null {
  const text = decode(bytes);
  const fields = text === undefined ? undefined : jsonObject(text);
  if (fields === undefined) return null;
  if (Object.keys(fields).some((key) => !OBJECT_FIELDS.has(key))) return null;
  const { anchoredAt, anchors } = fields;
  if (typeof anchoredAt !== 'string' || !ANCHORED_AT.test(anchoredAt)) return null;
  if (!Array.isArray(anchors)) return null;
  const read: ReadAnchor[] = [];
  for (const element of anchors) {
    const anchor = readAnchor(element);
    if (anchor === undefined) return null;
    read.push(anchor);
  }
  const count = new Map<string, number>();
  const name = (anchor: ReadAnchor): string => `${anchor.database}/${anchor.table}`;
  for (const anchor of read) count.set(name(anchor), (count.get(name(anchor)) ?? 0) + 1);
  return {
    anchoredAt,
    anchors: read.map((anchor) => {
      if ((count.get(name(anchor)) ?? 0) < 2) return anchor;
      const seq = anchor.kind === 'empty' ? null : anchor.seq;
      return { database: anchor.database, table: anchor.table, kind: 'bad', seq };
    }),
  };
}

// The anchors of 1 database and 1 audit table, as the chain check compares them.
export interface TableAnchors {
  // The anchored hashes of each anchored seq (the seq as bigint text).
  points: ReadonlyMap<string, ReadonlySet<string>>;
  // 1 item for each anchor problem of the table: the seq of the anchor, or null.
  badSeqs: readonly (bigint | null)[];
  // The newest time of an anchor of the table that is not empty (a point or a bad anchor), or null
  // when the table has none. The time of an anchor is the lower of anchoredAt of its object and the
  // LastModified of the oldest version of the object: a person with the store keys can write any
  // anchoredAt. An empty anchor is never compared with a row, so it does not count here.
  newestAt: Date | null;
  // The newest time of an empty anchor (seq null, hash null) of the table, or null.
  newestEmptyAt: Date | null;
}

// R1-43: the start point of the walk of a table in a windowed check: the seq of the start row and
// the hashes that the start row must have (exactly 1).
export interface AnchorStart {
  seq: bigint;
  hashes: ReadonlySet<string>;
}

export interface AnchorSet {
  forTable(database: string, table: AuditTable): TableAnchors;
  // Each database name of a readable anchor (any kind), in byte order.
  databases(): string[];
  // The time when the anchors were read: the caller takes it just before the listing. The 2-hour
  // rule of anchor_missing measures against it (a later anchor is not in the set).
  readAt: Date;
  // R1-43: only in a set of readWindowAnchors (a windowed check). A set of readAnchors has
  // neither.
  window?: AnchorWindow;
  // The start point of the table (decision D11): the point of the summaries of the start day, else
  // the point anchor with the lowest seq, else null (a walk from seq 1).
  startFor?(database: string, table: AuditTable): AnchorStart | null;
}

// R1-43: what a windowed read adds to the set: the summaries of the start day.
export interface WindowAdditions {
  window: AnchorWindow;
  unreadable: number; // the summaries that cannot be read
  bad: ReadonlyMap<string, readonly bigint[]>; // anchor_mismatch seqs of the summaries, by table
  starts: ReadonlyMap<string, AnchorStart>; // the start points of the summaries, by table
}

// The number of anchor objects that readAnchors reads at the same time.
const READ_CONCURRENCY = 8;

interface MutableAnchors {
  points: Map<string, Set<string>>;
  badSeqs: (bigint | null)[];
  newestMs: number | null;
  newestEmptyMs: number | null;
}

// The later of 2 times in ms (null: none).
function later(ms: number | null, time: number | null): number | null {
  if (time === null) return ms;
  return ms === null || time > ms ? time : ms;
}

// The time of the anchors of an object in ms: the lower of anchoredAt and LastModified, or null
// when neither is a time.
function objectTime(anchoredAt: string, lastModified: Date | undefined): number | null {
  const times = [Date.parse(anchoredAt), lastModified?.getTime() ?? Number.NaN].filter((ms) =>
    Number.isFinite(ms),
  );
  return times.length === 0 ? null : Math.min(...times);
}

// All anchor objects of the store, each in its oldest version, from 1 listing of the versions: a
// delete marker does not hide a key, and a newer version does not replace the oldest. `readAt` is
// the time just before the listing (kept in the set). See buildAnchorSet. A storage error is
// thrown.
export async function readAnchors(store: AuditStore, readAt: Date): Promise<AnchorSet> {
  const keys = await storage(() => store.listOldest(ANCHOR_PREFIX));
  return buildAnchorSet(store, keys, readAt);
}

// The set of the anchor objects at the keys (each read in its oldest version). Each anchor gives
// its table the time of its object (newestEmptyAt for an empty anchor, else newestAt) and names
// its database. An object at a key that is not an anchor key, with only delete markers, over
// MAX_ANCHOR_BYTES (not read) or that readAnchorObject cannot read cannot say its tables: each
// table then gets 1 problem without a seq. R1-43: `more` adds the window, the problems of the
// summaries (1 problem without a seq for each table when a summary cannot be read) and the start
// points. A storage error is thrown.
export async function buildAnchorSet(
  store: AuditStore,
  keys: readonly AuditStoreKey[],
  readAt: Date,
  more?: WindowAdditions,
): Promise<AnchorSet> {
  const tables = new Map<string, MutableAnchors>();
  let unreadable = 0;
  const readable: { key: string; versionId: string; lastModified: Date | undefined }[] = [];
  for (const { key, oldest } of keys) {
    if (!isAnchorKey(key) || oldest === undefined || oldest.size > MAX_ANCHOR_BYTES) {
      unreadable += 1;
    } else {
      readable.push({ key, versionId: oldest.versionId, lastModified: oldest.lastModified });
    }
  }
  const databases = new Set<string>();
  const tableOf = (database: string, table: AuditTable): MutableAnchors => {
    const name = `${database}/${table}`; // a database name has no '/'
    let found = tables.get(name);
    if (found === undefined) {
      found = { points: new Map(), badSeqs: [], newestMs: null, newestEmptyMs: null };
      tables.set(name, found);
    }
    return found;
  };
  for (let start = 0; start < readable.length; start += READ_CONCURRENCY) {
    const page = readable.slice(start, start + READ_CONCURRENCY);
    const objects = await Promise.all(
      page.map(({ key, versionId }) => storage(() => store.getVersion(key, versionId))),
    );
    for (const [i, bytes] of objects.entries()) {
      const object = readObject(bytes);
      if (object === null) {
        unreadable += 1;
        continue;
      }
      const time = objectTime(object.anchoredAt, page[i]?.lastModified);
      for (const anchor of object.anchors) {
        databases.add(anchor.database);
        const found = tableOf(anchor.database, anchor.table);
        if (anchor.kind === 'empty') {
          found.newestEmptyMs = later(found.newestEmptyMs, time);
          continue;
        }
        found.newestMs = later(found.newestMs, time);
        if (anchor.kind === 'bad') {
          found.badSeqs.push(anchor.seq);
          continue;
        }
        const seq = anchor.seq.toString();
        const hashes = found.points.get(seq) ?? new Set<string>();
        hashes.add(anchor.hash);
        found.points.set(seq, hashes);
      }
    }
  }
  const set: AnchorSet = {
    forTable(database, table) {
      const name = `${database}/${table}`;
      const found = tables.get(name);
      const date = (ms: number | null | undefined): Date | null =>
        ms === null || ms === undefined ? null : new Date(ms);
      const unread = unreadable + (more?.unreadable ?? 0);
      return {
        points: found?.points ?? new Map(),
        badSeqs: [
          ...(found?.badSeqs ?? []),
          ...(more?.bad.get(name) ?? []),
          ...(unread > 0 ? [null] : []),
        ],
        newestAt: date(found?.newestMs),
        newestEmptyAt: date(found?.newestEmptyMs),
      };
    },
    databases() {
      return [...databases].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    },
    readAt,
  };
  if (more === undefined) return set;
  return {
    ...set,
    window: more.window,
    startFor(database, table) {
      const name = `${database}/${table}`;
      const start = more.starts.get(name);
      if (start !== undefined) return start;
      // Rule (b): the point anchor with the lowest seq of the window.
      let lowest: bigint | undefined;
      for (const seq of tables.get(name)?.points.keys() ?? []) {
        const value = BigInt(seq);
        if (lowest === undefined || value < lowest) lowest = value;
      }
      if (lowest === undefined) return null;
      return { seq: lowest, hashes: tables.get(name)?.points.get(lowest.toString()) ?? new Set() };
    },
  };
}
