// The fixed statements of the copy job. Each value goes in as a parameter: the drive code, the
// batch size, the ids and the rows (1 jsonb value). No statement is made from text at run time.
import { sql, type Transaction } from 'kysely';
import type { SummaryPayload } from './payload.js';

export interface OutboxBatchRow {
  id: string; // a bigint as text
  payload: unknown;
}

// The unprocessed outbox rows of the drive, oldest first. A row that an other run has locked is
// not read: 2 runs at the same time never read the same row.
export async function readOutboxBatch(
  trx: Transaction<unknown>,
  batchSize: number,
): Promise<OutboxBatchRow[]> {
  const result = await sql<OutboxBatchRow>`select o.id::text as id, o.payload
    from public.summary_outbox o
    where o.processed_at is null
    order by o.id
    limit ${batchSize}
    for update skip locked`.execute(trx);
  return result.rows;
}

// Inserts or updates the summary rows of the drive. A row changes only when its version is
// higher. The rows go in the order of application_id, so 2 transactions lock them in the same
// order. changed_at is the text of the payload: a Date keeps only milliseconds. Returns the count
// of the rows that the statement inserted or updated.
export async function upsertSummaryRows(
  trx: Transaction<unknown>,
  driveCode: string,
  payloads: readonly SummaryPayload[],
): Promise<number> {
  const rows = JSON.stringify(
    payloads.map((p) => ({
      application_id: p.applicationId,
      candidate_id: p.candidateId,
      application_no: p.applicationNo,
      application_state: p.applicationState,
      payment_state: p.paymentState,
      current_stage: p.currentStage,
      changed_at: p.changedAtText,
      version: p.version,
    })),
  );
  const result = await sql<{ application_id: string }>`insert into public.candidate_summary as s
      (drive_code, application_id, candidate_id, application_no, application_state, payment_state,
       current_stage, changed_at, version)
    select ${driveCode}, r.application_id, r.candidate_id, r.application_no, r.application_state,
        r.payment_state, r.current_stage, r.changed_at, r.version
      from pg_catalog.jsonb_to_recordset(${rows}::jsonb) as r(application_id bigint,
        candidate_id text, application_no text, application_state text, payment_state text,
        current_stage text, changed_at timestamptz, version bigint)
     order by r.application_id
    on conflict (drive_code, application_id) do update
      set candidate_id = excluded.candidate_id, application_no = excluded.application_no,
        application_state = excluded.application_state, payment_state = excluded.payment_state,
        current_stage = excluded.current_stage, changed_at = excluded.changed_at,
        version = excluded.version, copied_at = pg_catalog.now()
      where s.version < excluded.version
    returning s.application_id`.execute(trx);
  return result.rows.length;
}

// Marks the outbox rows of the batch as processed.
export async function markOutboxRows(
  trx: Transaction<unknown>,
  ids: readonly string[],
): Promise<void> {
  await sql`update public.summary_outbox set processed_at = pg_catalog.clock_timestamp()
    where id = any(${ids}::bigint[])`.execute(trx);
}
