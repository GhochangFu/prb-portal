// The linked rows of an audit table as lines: the text to_jsonb(t)::text, read in time zone UTC
// (the text of the hash). One fixed statement for each table: the table name is never put into
// SQL text.
import { sql, type Kysely } from 'kysely';
import type { AuditTable } from './hash.js';

type Line = { line: string };

async function select(
  db: Kysely<unknown>,
  table: AuditTable,
  afterSeq: number,
  limit: number,
): Promise<string[]> {
  await sql`select pg_catalog.set_config('TimeZone', 'UTC', true)`.execute(db);
  const result =
    table === 'audit_event'
      ? await sql<Line>`select pg_catalog.to_jsonb(t)::text as line from public.audit_event t
          where t.seq > ${afterSeq} order by t.seq limit ${limit}`.execute(db)
      : await sql<Line>`select pg_catalog.to_jsonb(t)::text as line from public.audit_change t
          where t.seq > ${afterSeq} order by t.seq limit ${limit}`.execute(db);
  return result.rows.map((row) => row.line);
}

// The linked rows with seq > afterSeq, in seq order, at most `limit`. db is a Kysely or a
// Transaction. In a transaction of the caller, the time zone UTC stays set until its end. Else
// the read runs in a short transaction of its own.
export async function readLinkedLines(
  db: Kysely<unknown>,
  table: AuditTable,
  afterSeq: number,
  limit: number,
): Promise<string[]> {
  if (db.isTransaction) return select(db, table, afterSeq, limit);
  return db.transaction().execute((trx) => select(trx, table, afterSeq, limit));
}
