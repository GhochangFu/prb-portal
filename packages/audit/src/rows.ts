// The linked rows of an audit table as lines: the text to_jsonb(t)::text, read in time zone UTC
// (the text of the hash). One fixed statement for each table: the table name is never put into
// SQL text.
import { sql, type Kysely } from 'kysely';
import type { AuditTable } from './hash.js';

// A linked row: its seq as text and its line.
export interface LinkedRow {
  seq: string;
  line: string;
}

async function select(
  db: Kysely<unknown>,
  table: AuditTable,
  afterSeq: string | null,
  limit: number,
): Promise<LinkedRow[]> {
  await sql`select pg_catalog.set_config('TimeZone', 'UTC', true)`.execute(db);
  const result =
    table === 'audit_event'
      ? await sql<LinkedRow>`select t.seq::text as seq, pg_catalog.to_jsonb(t)::text as line
          from public.audit_event t
          where t.seq is not null and (${afterSeq}::bigint is null or t.seq > ${afterSeq}::bigint)
          order by t.seq limit ${limit}`.execute(db)
      : await sql<LinkedRow>`select t.seq::text as seq, pg_catalog.to_jsonb(t)::text as line
          from public.audit_change t
          where t.seq is not null and (${afterSeq}::bigint is null or t.seq > ${afterSeq}::bigint)
          order by t.seq limit ${limit}`.execute(db);
  return result.rows;
}

// The linked rows with seq > afterSeq (each linked row for null, also a row with the lowest
// bigint seq), in seq order, at most `limit`. db is a Kysely or a Transaction. In a transaction
// of the caller, the time zone UTC stays set until its end. Else the read runs in a short
// transaction of its own.
export async function readLinkedRows(
  db: Kysely<unknown>,
  table: AuditTable,
  afterSeq: bigint | null,
  limit: number,
): Promise<LinkedRow[]> {
  const after = afterSeq === null ? null : afterSeq.toString();
  if (db.isTransaction) return select(db, table, after, limit);
  return db.transaction().execute((trx) => select(trx, table, after, limit));
}

// The lines of the linked rows with seq > afterSeq, in seq order, at most `limit`.
export async function readLinkedLines(
  db: Kysely<unknown>,
  table: AuditTable,
  afterSeq: number,
  limit: number,
): Promise<string[]> {
  const rows = await readLinkedRows(db, table, BigInt(afterSeq), limit);
  return rows.map((row) => row.line);
}
