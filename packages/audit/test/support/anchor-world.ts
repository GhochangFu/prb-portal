// A test support file (not a test): state K of the R1-41 test cases and the helpers of the tests
// of the hourly anchor. The anchor job and the chain check run at fixed times, with a log
// recorder. The objects of a bucket are read with the root keys.
import {
  GetObjectCommand,
  GetObjectRetentionCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  type ObjectVersion,
  type S3Client,
} from '@aws-sdk/client-s3';
import { CTX1, seedLinkedRows, withAdmin, type AuditWorld, type SeedRow } from '@prb/test-world';
import type pg from 'pg';
import { expect } from 'vitest';
import {
  JsonNumber,
  checkAuditChain,
  parseLossless,
  runAuditAnchor,
  runAuditChainCheck,
  type AuditAnchorEntry,
  type AuditChainCheckEntry,
  type AuditLogger,
  type AuditStore,
  type AuditTable,
  type JsonValue,
} from '../../src/index.js';
import {
  CENTRAL,
  DRIVE_A,
  DRIVE_B,
  emptyAuditTables,
  hashLine,
  seedValues,
} from './audit-reset.js';

export const T10 = '2026-12-07T10:05:00+05:30';
export const T11 = '2026-12-07T11:05:00+05:30';
export const RETAIN_UNTIL = '2036-12-04T18:30:00.000Z';
export const RETENTION_DAYS = 3650;
export const ANCHOR_TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];

const ZERO_HASH = '0'.repeat(64);
const SEED_CHUNK = 1000;

// --- runs and log lines

export interface LogLine {
  level: 'info' | 'error';
  fields: object;
  message?: string;
}

export function recorder(): { logger: AuditLogger; lines: LogLine[] } {
  const lines: LogLine[] = [];
  const push = (level: LogLine['level'], fields: object, message?: string): void => {
    lines.push({ level, fields, ...(message === undefined ? {} : { message }) });
  };
  return {
    lines,
    logger: {
      info(fields, message) {
        push('info', fields, message);
      },
      error(fields, message) {
        push('error', fields, message);
      },
    },
  };
}

export type AnchorRun =
  | { entries: AuditAnchorEntry[]; error?: undefined; lines: LogLine[] }
  | { entries?: undefined; error: unknown; lines: LogLine[] };

export type CheckRun =
  | { entries: AuditChainCheckEntry[]; error?: undefined; lines: LogLine[] }
  | { entries?: undefined; error: unknown; lines: LogLine[] };

// 1 run of the anchor job at the time `at` (with `more`: the optional deps of the job).
export async function runAnchor(
  world: AuditWorld,
  store: AuditStore,
  at: string,
  url = world.appUrl,
  more: { emptyReadLockTimeoutMs?: number } = {},
): Promise<AnchorRun> {
  const log = recorder();
  try {
    const result = await runAuditAnchor({
      centralDatabaseUrl: url,
      logger: log.logger,
      store,
      retentionDays: RETENTION_DAYS,
      now: () => new Date(at),
      ...more,
    });
    return { entries: result.entries, lines: log.lines };
  } catch (error) {
    return { error, lines: log.lines };
  }
}

// 1 run of the chain check job with the store at the time `at`.
export async function runCheck(
  world: AuditWorld,
  store: AuditStore,
  at: string,
): Promise<CheckRun> {
  const log = recorder();
  try {
    const result = await runAuditChainCheck({
      centralDatabaseUrl: world.appUrl,
      logger: log.logger,
      unlinkedMaxAgeMinutes: 60,
      store,
      now: () => new Date(at),
    });
    return { entries: result.entries, lines: log.lines };
  } catch (error) {
    return { error, lines: log.lines };
  }
}

export function linesAt(lines: readonly LogLine[], level: LogLine['level']): object[] {
  return lines.filter((line) => line.level === level).map((line) => line.fields);
}

// --- the anchor objects

export interface AnchorObject {
  key: string;
  versionId: string;
  bytes: Buffer;
  text: string;
  parsed: JsonValue | undefined; // undefined: not JSON
  mode: string | undefined;
  retainUntil: Date | undefined;
  sse: string | undefined;
}

// Each version of the bucket with the prefix (all pages), and each delete marker.
export async function listVersions(
  root: S3Client,
  bucket: string,
  prefix = '',
): Promise<{ versions: ObjectVersion[]; markers: number }> {
  const versions: ObjectVersion[] = [];
  let markers = 0;
  let keyMarker: string | undefined;
  let versionIdMarker: string | undefined;
  for (;;) {
    const page = await root.send(
      new ListObjectVersionsCommand({
        Bucket: bucket,
        Prefix: prefix,
        KeyMarker: keyMarker,
        VersionIdMarker: versionIdMarker,
      }),
    );
    versions.push(...(page.Versions ?? []));
    markers += (page.DeleteMarkers ?? []).length;
    keyMarker = page.NextKeyMarker;
    versionIdMarker = page.NextVersionIdMarker;
    if (page.IsTruncated !== true || keyMarker === undefined) break;
  }
  return { versions, markers };
}

function parsedOf(text: string): JsonValue | undefined {
  try {
    return parseLossless(text);
  } catch {
    return undefined;
  }
}

// Each version under audit-anchor/ (or the prefix), in key order (the versions of 1 key as S3
// lists them, the newest first), with its bytes, its Object Lock retention and its server-side
// encryption.
export async function anchorObjects(
  root: S3Client,
  bucket: string,
  prefix = 'audit-anchor/',
): Promise<AnchorObject[]> {
  const { versions } = await listVersions(root, bucket, prefix);
  const sorted = versions
    .map((version, i) => ({ version, i }))
    .sort((a, b) => {
      const byKey = Buffer.compare(
        Buffer.from(a.version.Key ?? ''),
        Buffer.from(b.version.Key ?? ''),
      );
      return byKey === 0 ? a.i - b.i : byKey;
    });
  const objects: AnchorObject[] = [];
  for (const { version } of sorted) {
    const key = version.Key ?? '';
    const versionId = version.VersionId ?? '';
    const got = await root.send(
      new GetObjectCommand({ Bucket: bucket, Key: key, VersionId: versionId }),
    );
    const bytes = Buffer.from((await got.Body?.transformToByteArray()) ?? []);
    const head = await root.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key, VersionId: versionId }),
    );
    let mode: string | undefined;
    let retainUntil: Date | undefined;
    try {
      const retention = await root.send(
        new GetObjectRetentionCommand({ Bucket: bucket, Key: key, VersionId: versionId }),
      );
      mode = retention.Retention?.Mode;
      retainUntil = retention.Retention?.RetainUntilDate;
    } catch {
      // A version without retention.
    }
    const text = bytes.toString('utf8');
    objects.push({
      key,
      versionId,
      bytes,
      text,
      parsed: parsedOf(text),
      mode,
      retainUntil,
      sse: head.ServerSideEncryption,
    });
  }
  return objects;
}

// R1-43: each version under audit-anchor-day/ (the daily summaries), as anchorObjects.
export async function summaryObjects(root: S3Client, bucket: string): Promise<AnchorObject[]> {
  return anchorObjects(root, bucket, 'audit-anchor-day/');
}

export interface AnchorView {
  key: string;
  database: string;
  table: string;
  seq: string | null; // the digits of the seq
  hash: string | null;
}

function fieldsOf(value: JsonValue | undefined): Record<string, JsonValue> {
  expect(typeof value === 'object' && value !== null && !Array.isArray(value)).toBe(true);
  expect(value).not.toBeInstanceOf(JsonNumber);
  return value as Record<string, JsonValue>;
}

// The anchors of all objects, in the order of the objects.
export function anchorsOf(objects: readonly AnchorObject[]): AnchorView[] {
  return objects.flatMap((object) => {
    const anchors = fieldsOf(object.parsed).anchors;
    expect(Array.isArray(anchors)).toBe(true);
    return (anchors as JsonValue[]).map((element) => {
      const anchor = fieldsOf(element);
      const { seq, hash, database, table } = anchor;
      expect(seq === null || seq instanceof JsonNumber).toBe(true);
      expect(hash === null || typeof hash === 'string').toBe(true);
      expect(typeof database === 'string' && typeof table === 'string').toBe(true);
      return {
        key: object.key,
        database: typeof database === 'string' ? database : '',
        table: typeof table === 'string' ? table : '',
        seq: seq instanceof JsonNumber ? seq.source : null,
        hash: typeof hash === 'string' ? hash : null,
      };
    });
  });
}

// --- the databases

export interface Linked {
  seq: string | null;
  hash: string | null;
}

// The seq and the hash of the last linked row of the table, as admin. The order is by the column
// t.seq (a bigint), not by the output name seq (a text).
export async function lastLinked(
  world: AuditWorld,
  database: string,
  table: AuditTable,
): Promise<Linked> {
  return withAdmin(world, database, async (admin) => {
    const result =
      table === 'audit_event'
        ? await admin.query<{ seq: string; hash: string }>(
            'select t.seq::text as seq, t.hash from audit_event t where t.seq is not null order by t.seq desc limit 1',
          )
        : await admin.query<{ seq: string; hash: string }>(
            'select t.seq::text as seq, t.hash from audit_change t where t.seq is not null order by t.seq desc limit 1',
          );
    const row = result.rows[0];
    return row === undefined ? { seq: null, hash: null } : { seq: row.seq, hash: row.hash };
  });
}

// The hash column of the row of the seq, or undefined.
async function hashAt(
  world: AuditWorld,
  database: string,
  table: string,
  seq: string,
): Promise<string | undefined> {
  return withAdmin(world, database, async (admin) => {
    const result =
      table === 'audit_event'
        ? await admin.query<{ hash: string }>(
            'select hash from audit_event where seq = $1::bigint',
            [seq],
          )
        : await admin.query<{ hash: string }>(
            'select hash from audit_change where seq = $1::bigint',
            [seq],
          );
    return result.rows[0]?.hash;
  });
}

// Each anchor with a seq names a row of its database and table with the same hash.
export async function expectTrueAnchors(
  world: AuditWorld,
  anchors: readonly AnchorView[],
): Promise<void> {
  for (const anchor of anchors) {
    if (anchor.seq === null) continue;
    expect(ANCHOR_TABLES).toContain(anchor.table);
    expect(await hashAt(world, anchor.database, anchor.table, anchor.seq), anchor.key).toBe(
      anchor.hash,
    );
  }
}

// Linked rows of the test setup from seq `from` to seq `to`, in parts of SEED_CHUNK rows.
export async function seedRange(
  world: AuditWorld,
  database: string,
  table: AuditTable,
  from: number,
  to: number,
  linkedAt: (seq: number) => string,
  reason = 'seed',
): Promise<void> {
  for (let start = from; start <= to; start += SEED_CHUNK) {
    const rows: SeedRow[] = [];
    for (let seq = start; seq <= Math.min(start + SEED_CHUNK - 1, to); seq += 1) {
      rows.push({ seq, linkedAt: linkedAt(seq), values: { ...seedValues(table, seq), reason } });
    }
    await seedLinkedRows(world, database, table, rows, hashLine);
  }
}

// The IST time `base` plus n minutes, as an ISO text.
export function plusMinutes(base: string, n: number): string {
  return new Date(Date.parse(base) + n * 60_000).toISOString();
}

const NINE = '2026-12-07T09:00:00+05:30';
const NINE_FIFTY = '2026-12-07T09:50:00+05:30';

// Step 1 of state K: state A (with the more drives), the audit tables empty, then seq 1 to 5 in
// each of the 6 audit tables (seq 1 to 20 in audit_change of drive_a).
export async function stateK1(world: AuditWorld, ...moreDrives: string[]): Promise<void> {
  await world.stateA(...moreDrives);
  await emptyAuditTables(world);
  for (const database of [CENTRAL, DRIVE_A, DRIVE_B]) {
    for (const table of ANCHOR_TABLES) {
      if (database === DRIVE_A && table === 'audit_change') {
        await seedRange(world, database, table, 1, 20, (seq) => plusMinutes(NINE, seq));
      } else {
        const reason = database === DRIVE_B ? 'seed-b' : 'seed';
        await seedRange(world, database, table, 1, 5, () => NINE, reason);
      }
    }
  }
}

// State K: step 1, the run R10, seq 21 to 40 in audit_change of drive_a, the run R11.
export async function stateK(
  world: AuditWorld,
  store: AuditStore,
): Promise<{ r10: AnchorRun; r11: AnchorRun }> {
  await stateK1(world);
  const r10 = await runAnchor(world, store, T10);
  await seedRange(world, DRIVE_A, 'audit_change', 21, 40, (seq) => plusMinutes(NINE_FIFTY, seq));
  const r11 = await runAnchor(world, store, T11);
  return { r10, r11 };
}

// The state of the drive in drive_database, as admin with the audit context of the test actor.
export async function setDriveState(world: AuditWorld, code: string, state: string): Promise<void> {
  await withAdmin(world, CENTRAL, async (admin) => {
    await admin.query('begin');
    try {
      await admin.query(
        "select pg_catalog.set_config('prb.actor_id', $1, true), pg_catalog.set_config('prb.actor_role', $2, true), pg_catalog.set_config('prb.ip', $3, true)",
        [CTX1.actorId, CTX1.actorRole, CTX1.ip],
      );
      const result = await admin.query(
        'update drive_database set state = $1 where drive_code = $2',
        [state, code],
      );
      expect(result.rowCount).toBe(1);
      await admin.query('commit');
    } catch (error) {
      await admin.query('rollback');
      throw error;
    }
  });
}

// --- a recalculation by a superuser

async function changeRow(admin: pg.Client, table: AuditTable, seq: number): Promise<void> {
  const result =
    table === 'audit_event'
      ? await admin.query(
          'update audit_event set new_value = \'{"payment_state":"failed"}\'::jsonb where seq = $1::bigint',
          [seq],
        )
      : await admin.query(
          'update audit_change set new_row = \'{"payment_state":"failed"}\'::jsonb where seq = $1::bigint',
          [seq],
        );
  expect(result.rowCount).toBe(1);
}

async function maxSeq(admin: pg.Client, table: AuditTable): Promise<number> {
  const result =
    table === 'audit_event'
      ? await admin.query<{ n: number }>('select coalesce(max(seq), 0)::int as n from audit_event')
      : await admin.query<{ n: number }>(
          'select coalesce(max(seq), 0)::int as n from audit_change',
        );
  return result.rows[0]?.n ?? 0;
}

// prev_hash of the row: the hash of the row before, or 64 times 0 for seq 1.
async function setPrevHash(admin: pg.Client, table: AuditTable, seq: number): Promise<void> {
  if (table === 'audit_event') {
    await admin.query(
      'update audit_event set prev_hash = coalesce((select p.hash from audit_event p where p.seq = $1::bigint - 1), $2) where seq = $1::bigint',
      [seq, ZERO_HASH],
    );
  } else {
    await admin.query(
      'update audit_change set prev_hash = coalesce((select p.hash from audit_change p where p.seq = $1::bigint - 1), $2) where seq = $1::bigint',
      [seq, ZERO_HASH],
    );
  }
}

async function lineAt(admin: pg.Client, table: AuditTable, seq: number): Promise<string> {
  const result =
    table === 'audit_event'
      ? await admin.query<{ line: string }>(
          'select pg_catalog.to_jsonb(t)::text as line from audit_event t where t.seq = $1::bigint',
          [seq],
        )
      : await admin.query<{ line: string }>(
          'select pg_catalog.to_jsonb(t)::text as line from audit_change t where t.seq = $1::bigint',
          [seq],
        );
  return result.rows[0]?.line ?? '';
}

async function setHash(
  admin: pg.Client,
  table: AuditTable,
  seq: number,
  hash: string,
): Promise<void> {
  if (table === 'audit_event') {
    await admin.query('update audit_event set hash = $1 where seq = $2::bigint', [hash, seq]);
  } else {
    await admin.query('update audit_change set hash = $1 where seq = $2::bigint', [hash, seq]);
  }
}

// In the session of the client (a session that can change the audit table): the row s gets
// another new row (new value), then the row s and each later row get a prev_hash and a hash of
// the changed chain.
export async function recalculate(client: pg.Client, table: AuditTable, s: number): Promise<void> {
  await client.query("set timezone = 'UTC'");
  await changeRow(client, table, s);
  const last = await maxSeq(client, table);
  for (let seq = s; seq <= last; seq += 1) {
    await setPrevHash(client, table, seq);
    await setHash(client, table, seq, hashLine(await lineAt(client, table, seq)));
  }
}

// "Recalculate from s": as admin with the guard off, recalculate. The chain walk then does not
// see the change.
export async function recalculateFrom(
  world: AuditWorld,
  database: string,
  table: AuditTable,
  s: number,
): Promise<void> {
  await world.guardOff(database, (admin) => recalculate(admin, table, s));
  const result = await checkAuditChain({ url: world.appUrl, database, table });
  expect(result.status).toBe('ok');
}
