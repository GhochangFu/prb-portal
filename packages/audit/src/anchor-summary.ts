// R1-43: the daily summary object of the anchors (decision D10 of the item plan). The anchor job
// puts 1 summary of the IST day D in a run at or after 01:00 IST of day D + 1: for each database
// and audit table the point anchor with the highest seq of day D, and the number of anchor objects
// of day D. The windowed chain check starts each chain at the point of the summary of the day
// before its window. The summary is write-once (Object Lock COMPLIANCE), as an anchor object.
// The key is audit-anchor-day/YYYY/MM/DD/<nonce>.json: 32 random hexadecimal characters, so 2
// runs never put 2 versions of 1 key. The prefix is outside audit-anchor/ and audit/: no listing
// of the anchors or of the copies sees a summary.
import { JsonNumber, canonicalJson } from './canonical-json.js';
import { DATABASE_NAME, MAX_ANCHOR_BYTES } from './anchors.js';
import { AuditJobError } from './errors.js';
import type { AuditTable } from './hash.js';
import { SHA256_HEX, decode, jsonObject, seqOf } from './json-read.js';

export const SUMMARY_PREFIX = 'audit-anchor-day/';

// The point of 1 database and 1 audit table: the highest anchored seq of the day and its hash.
export interface SummaryPoint {
  database: string;
  table: AuditTable;
  seq: bigint;
  hash: string;
}

export interface AnchorSummary {
  day: string; // 'YYYY-MM-DD'
  anchors: SummaryPoint[];
  objectCount: number; // the anchor objects of the day, also those that cannot be read
}

const DAY = /^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const NONCE = /^[0-9a-f]{32}$/;
// The key after the prefix: YYYY/MM/DD/<nonce>.json.
const SUMMARY_NAME = /^[0-9]{4}\/(0[1-9]|1[0-2])\/(0[1-9]|[12][0-9]|3[01])\/[0-9a-f]{32}\.json$/;
const COUNT = /^[1-9][0-9]{0,6}$/; // 1 to 9999999
const OBJECT_FIELDS = new Set(['anchors', 'day', 'objectCount']);
const POINT_FIELDS = new Set(['database', 'table', 'seq', 'hash']);

// The prefix of the summary keys of the day: audit-anchor-day/YYYY/MM/DD/.
export function summaryPrefix(day: string): string {
  return `${SUMMARY_PREFIX}${day.replaceAll('-', '/')}/`;
}

// The key of a summary of the day. TypeError for a day that is not 'YYYY-MM-DD' or a nonce that
// is not 32 lowercase hexadecimal characters.
export function summaryKey(day: string, nonce: string): string {
  if (!DAY.test(day)) throw new TypeError('bad summary day');
  if (!NONCE.test(nonce)) throw new TypeError('bad summary nonce');
  return `${summaryPrefix(day)}${nonce}.json`;
}

export function isSummaryKey(key: string): boolean {
  return key.startsWith(SUMMARY_PREFIX) && SUMMARY_NAME.test(key.slice(SUMMARY_PREFIX.length));
}

// The day of a summary key: 'YYYY-MM-DD'.
function dayOfKey(key: string): string {
  return key.slice(SUMMARY_PREFIX.length, SUMMARY_PREFIX.length + 10).replaceAll('/', '-');
}

function byteOrder(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

// The bytes of a summary: canonical JSON, UTF-8, with the fields anchors, day and objectCount.
// The anchors are sorted by database, then table (byte order). A seq is a JSON number with the
// digits of the bigint. AuditJobError('anchor_database_invalid') for a database name that the
// reader refuses, AuditJobError('anchor_too_large') for a body over MAX_ANCHOR_BYTES.
export function summaryBytes(
  day: string,
  points: readonly SummaryPoint[],
  objectCount: number,
): Buffer {
  if (points.some((point) => !DATABASE_NAME.test(point.database))) {
    throw new AuditJobError('anchor_database_invalid');
  }
  const sorted = [...points].sort(
    (a, b) => byteOrder(a.database, b.database) || byteOrder(a.table, b.table),
  );
  const body = Buffer.from(
    canonicalJson({
      anchors: sorted.map((point) => ({
        database: point.database,
        table: point.table,
        seq: new JsonNumber(point.seq.toString()),
        hash: point.hash,
      })),
      day,
      objectCount,
    }),
    'utf8',
  );
  if (body.length > MAX_ANCHOR_BYTES) throw new AuditJobError('anchor_too_large');
  return body;
}

function isAuditTable(value: unknown): value is AuditTable {
  return value === 'audit_event' || value === 'audit_change';
}

// Reads 1 point of the list. Undefined when it is not a full point.
function readPoint(element: unknown): SummaryPoint | undefined {
  if (typeof element !== 'object' || element === null || Array.isArray(element)) return undefined;
  if (element instanceof JsonNumber) return undefined;
  const fields = element as Record<string, unknown>;
  if (Object.keys(fields).some((key) => !POINT_FIELDS.has(key))) return undefined;
  const { database, table, hash } = fields;
  const seq = seqOf(fields.seq);
  if (typeof database !== 'string' || !DATABASE_NAME.test(database)) return undefined;
  if (!isAuditTable(table) || seq === undefined) return undefined;
  if (typeof hash !== 'string' || !SHA256_HEX.test(hash)) return undefined;
  return { database, table, seq, hash };
}

// Reads a summary object at its key. Null when the object cannot be read: the key is not a summary
// key, the bytes are not UTF-8 or not a JSON object, other fields, the day is not the day of the
// key, objectCount is not an integer JSON number from 1 to 9999999, a point that is not full, or 2
// points of 1 database and table. It never throws.
export function readSummaryObject(key: string, bytes: Uint8Array): AnchorSummary | null {
  if (!isSummaryKey(key)) return null;
  const text = decode(bytes);
  const fields = text === undefined ? undefined : jsonObject(text);
  if (fields === undefined) return null;
  if (Object.keys(fields).some((name) => !OBJECT_FIELDS.has(name))) return null;
  const { anchors, day, objectCount } = fields;
  if (typeof day !== 'string' || day !== dayOfKey(key)) return null;
  if (!(objectCount instanceof JsonNumber) || !COUNT.test(objectCount.source)) return null;
  if (!Array.isArray(anchors)) return null;
  const points: SummaryPoint[] = [];
  const names = new Set<string>();
  for (const element of anchors) {
    const point = readPoint(element);
    if (point === undefined) return null;
    const name = `${point.database}/${point.table}`; // a database name has no '/'
    if (names.has(name)) return null;
    names.add(name);
    points.push(point);
  }
  return { day, anchors: points, objectCount: Number(objectCount.source) };
}
