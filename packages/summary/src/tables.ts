// The fixed statements of the summary jobs. Each value goes in as a parameter: the drive code,
// the batch size, the ids and the rows (1 jsonb value). No statement is made from text at run
// time.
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

// The payloads without a candidate: the application no longer has a candidate. Updates only an
// existing summary row of the application, when its version is higher: candidate_id becomes null
// and the other values are those of the payload. It inserts no row (an application that never had
// a candidate has no summary row). The rows are locked in the order of application_id, as in the
// upsert. Returns the count of the updated rows.
export async function releaseSummaryRows(
  trx: Transaction<unknown>,
  driveCode: string,
  payloads: readonly SummaryPayload[],
): Promise<number> {
  const rows = JSON.stringify(
    payloads.map((p) => ({
      application_id: p.applicationId,
      application_no: p.applicationNo,
      application_state: p.applicationState,
      payment_state: p.paymentState,
      current_stage: p.currentStage,
      changed_at: p.changedAtText,
      version: p.version,
    })),
  );
  const result = await sql<{ application_id: string }>`update public.candidate_summary as s
    set candidate_id = null, application_no = r.application_no,
      application_state = r.application_state, payment_state = r.payment_state,
      current_stage = r.current_stage, changed_at = r.changed_at, version = r.version,
      copied_at = pg_catalog.now()
    from (select t.application_id, p.application_no, p.application_state, p.payment_state,
          p.current_stage, p.changed_at, p.version
        from public.candidate_summary t
        join pg_catalog.jsonb_to_recordset(${rows}::jsonb) as p(application_id bigint,
          application_no text, application_state text, payment_state text, current_stage text,
          changed_at timestamptz, version bigint)
          on t.application_id = p.application_id
        where t.drive_code = ${driveCode} and t.version < p.version
        order by t.application_id
        for update of t) as r
    where s.drive_code = ${driveCode} and s.application_id = r.application_id
      and s.version < r.version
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

// 1 group of the drive statistics: the 6 group columns and the count of its applications. A
// null value is a value of its own: null is 1 group.
//
// The 3 statements below compare the 6 group columns with `is not distinct from`. They also
// compare the 6 columns as 1 jsonb array: the 2 arrays are equal exactly when each column is not
// distinct (a null is the JSON null, and a text is a JSON string). PostgreSQL cannot hash
// `is not distinct from`, but it can hash the jsonb equality: the statements use a hash join, not
// a loop over each group for each row. With 20000 groups a loop took about 2 minutes.
export interface StatisticGroup {
  stage: string | null;
  state: string | null;
  category: string | null;
  gender: string | null;
  district: string | null;
  post: string | null;
  application_count: number;
}

// The statistics of 1 drive have 1 lock (key 7264 and the hash of the drive code) in the central
// transaction. 2 runs of the same drive write one after the other: no group gets 2 rows.
export async function lockDriveStatistics(
  trx: Transaction<unknown>,
  driveCode: string,
): Promise<void> {
  await sql`select pg_catalog.pg_advisory_xact_lock(7264, pg_catalog.hashtext(${driveCode}))`.execute(
    trx,
  );
}

// The groups of the applications of the drive. Run it in 1 repeatable read transaction: all
// counts come from 1 snapshot.
export async function readDriveGroups(trx: Transaction<unknown>): Promise<StatisticGroup[]> {
  const result = await sql<StatisticGroup>`select a.stage, a.state, a.caste as category, a.gender,
      a.district, a.post, count(*)::int as application_count
    from public.application a
    group by a.stage, a.state, a.caste, a.gender, a.district, a.post`.execute(trx);
  return result.rows;
}

// Deletes the rows of the drive that have no group. Returns the count of the deleted rows.
export async function deleteStatisticRows(
  trx: Transaction<unknown>,
  driveCode: string,
  groups: string,
): Promise<number> {
  const result = await sql<{ id: string }>`delete from public.drive_statistic s
    where s.drive_code = ${driveCode}
      and not exists (select 1
        from pg_catalog.jsonb_to_recordset(${groups}::jsonb) as g(stage text, state text,
          category text, gender text, district text, post text, application_count integer)
        where pg_catalog.jsonb_build_array(g.stage, g.state, g.category, g.gender, g.district, g.post)
          = pg_catalog.jsonb_build_array(s.stage, s.state, s.category, s.gender, s.district, s.post)
          and g.stage is not distinct from s.stage and g.state is not distinct from s.state
          and g.category is not distinct from s.category and g.gender is not distinct from s.gender
          and g.district is not distinct from s.district and g.post is not distinct from s.post)
    returning s.id::text as id`.execute(trx);
  return result.rows.length;
}

// Updates the rows of the drive whose count differs from the count of their group. Returns the
// count of the updated rows.
export async function updateStatisticRows(
  trx: Transaction<unknown>,
  driveCode: string,
  groups: string,
): Promise<number> {
  const result = await sql<{ id: string }>`update public.drive_statistic as s
    set application_count = g.application_count
    from pg_catalog.jsonb_to_recordset(${groups}::jsonb) as g(stage text, state text,
      category text, gender text, district text, post text, application_count integer)
    where s.drive_code = ${driveCode}
      and pg_catalog.jsonb_build_array(g.stage, g.state, g.category, g.gender, g.district, g.post)
        = pg_catalog.jsonb_build_array(s.stage, s.state, s.category, s.gender, s.district, s.post)
      and g.stage is not distinct from s.stage and g.state is not distinct from s.state
      and g.category is not distinct from s.category and g.gender is not distinct from s.gender
      and g.district is not distinct from s.district and g.post is not distinct from s.post
      and s.application_count <> g.application_count
    returning s.id::text as id`.execute(trx);
  return result.rows.length;
}

// Inserts the groups that have no row of the drive. Returns the count of the inserted rows.
export async function insertStatisticRows(
  trx: Transaction<unknown>,
  driveCode: string,
  groups: string,
): Promise<number> {
  const result = await sql<{ id: string }>`insert into public.drive_statistic
      (drive_code, stage, state, category, gender, district, post, application_count)
    select ${driveCode}, g.stage, g.state, g.category, g.gender, g.district, g.post,
        g.application_count
      from pg_catalog.jsonb_to_recordset(${groups}::jsonb) as g(stage text, state text,
        category text, gender text, district text, post text, application_count integer)
      where not exists (select 1 from public.drive_statistic s
        where s.drive_code = ${driveCode}
          and pg_catalog.jsonb_build_array(g.stage, g.state, g.category, g.gender, g.district, g.post)
            = pg_catalog.jsonb_build_array(s.stage, s.state, s.category, s.gender, s.district, s.post)
          and g.stage is not distinct from s.stage and g.state is not distinct from s.state
          and g.category is not distinct from s.category
          and g.gender is not distinct from s.gender
          and g.district is not distinct from s.district and g.post is not distinct from s.post)
    returning id::text as id`.execute(trx);
  return result.rows.length;
}

// The run row of the drive: the time of the central transaction and the 2 counts.
export async function upsertStatisticRun(
  trx: Transaction<unknown>,
  driveCode: string,
  applications: number,
  groups: number,
): Promise<void> {
  await sql`insert into public.drive_statistic_run
      (drive_code, calculated_at, application_count, group_count)
    values (${driveCode}, pg_catalog.now(), ${applications}, ${groups})
    on conflict (drive_code) do update
      set calculated_at = excluded.calculated_at, application_count = excluded.application_count,
        group_count = excluded.group_count`.execute(trx);
}
