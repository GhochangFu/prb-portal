// The fixed statements of the summary jobs. Each value goes in as a parameter: the drive code,
// the batch size, the ids and the rows (1 jsonb value). No statement is made from text at run
// time.
import { sql, type Kysely, type Transaction } from 'kysely';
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

// The values of 1 summary row, as the fixed statements read them from 1 jsonb value. The copy
// gives the id and the version as numbers (from the payload). The rebuild gives them as the text
// of the bigint: a JavaScript number keeps only 53 bits. changed_at is text: a Date keeps only
// milliseconds, and the summary row must equal the drive row.
export interface SummaryValues {
  application_id: number | string;
  candidate_id: string | null;
  application_no: string;
  application_state: string | null;
  payment_state: string | null;
  current_stage: string | null;
  changed_at: string;
  version: number | string;
}

function valuesOf(payload: SummaryPayload): SummaryValues {
  return {
    application_id: payload.applicationId,
    candidate_id: payload.candidateId,
    application_no: payload.applicationNo,
    application_state: payload.applicationState,
    payment_state: payload.paymentState,
    current_stage: payload.currentStage,
    changed_at: payload.changedAtText,
    version: payload.version,
  };
}

// When a summary row changes (the copy and the rebuild): when the version is higher, or when the
// version is equal and 1 or more values differ. The drive trigger gives a new version for each
// change of the summary values, so 1 version has 1 set of values: an equal version with other
// values is a false summary row (changed by an admin, or a candidate cleared by
// clearMovedCandidates), and the write repairs it. An equal row is not written. A lower version
// never writes.
//
// Inserts or updates the summary rows of the drive. The rows go in the order of application_id, so
// 2 transactions lock them in the same order. Returns the count of the rows that the statement
// inserted or updated.
export async function upsertSummaryValues(
  trx: Transaction<unknown>,
  driveCode: string,
  values: readonly SummaryValues[],
): Promise<number> {
  const rows = JSON.stringify(values);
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
        or (s.version = excluded.version and (s.candidate_id, s.application_no,
          s.application_state, s.payment_state, s.current_stage, s.changed_at)
          is distinct from (excluded.candidate_id, excluded.application_no,
          excluded.application_state, excluded.payment_state, excluded.current_stage,
          excluded.changed_at))
    returning s.application_id`.execute(trx);
  return result.rows.length;
}

// The upsert of the copy.
export function upsertSummaryRows(
  trx: Transaction<unknown>,
  driveCode: string,
  payloads: readonly SummaryPayload[],
): Promise<number> {
  return upsertSummaryValues(trx, driveCode, payloads.map(valuesOf));
}

// The rows without a candidate: the application no longer has a candidate. Updates only an
// existing summary row of the application, by the rule of the upsert: candidate_id becomes null
// and the other values are those of the row. It inserts no row (an application that never had a
// candidate has no summary row). The rows are locked in the order of application_id, as in the
// upsert. Returns the count of the updated rows.
export async function releaseSummaryValues(
  trx: Transaction<unknown>,
  driveCode: string,
  values: readonly SummaryValues[],
): Promise<number> {
  const rows = JSON.stringify(values);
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
        where t.drive_code = ${driveCode}
          and (t.version < p.version
            or (t.version = p.version and (t.candidate_id, t.application_no, t.application_state,
              t.payment_state, t.current_stage, t.changed_at) is distinct from (null::text,
              p.application_no, p.application_state, p.payment_state, p.current_stage,
              p.changed_at)))
        order by t.application_id
        for update of t) as r
    where s.drive_code = ${driveCode} and s.application_id = r.application_id
      and (s.version < r.version
        or (s.version = r.version and (s.candidate_id, s.application_no, s.application_state,
          s.payment_state, s.current_stage, s.changed_at) is distinct from (null::text,
          r.application_no, r.application_state, r.payment_state, r.current_stage,
          r.changed_at)))
    returning s.application_id`.execute(trx);
  return result.rows.length;
}

// The release of the copy.
export function releaseSummaryRows(
  trx: Transaction<unknown>,
  driveCode: string,
  payloads: readonly SummaryPayload[],
): Promise<number> {
  return releaseSummaryValues(trx, driveCode, payloads.map(valuesOf));
}

// Before the upsert of the rows with a candidate (the copy and the rebuild), in the same
// transaction. A candidate can move to an other application of the drive, and the release of the
// old application can be lost (its outbox row is marked, or the rebuild has not read it yet).
// Then the summary row of the old application still holds the candidate, and the upsert would
// break the unique key (candidate_id, drive_code) at the commit, on each run. This statement
// clears the candidate of the OTHER summary rows of the drive that hold a candidate of the rows:
// candidate_id becomes null, the version and the other values stay. A later copy or rebuild of
// that application repairs its values (the equal version with other values is written).
//
// A row clears only if the upsert can write it: no summary row of its own application has a
// higher version. An old row (an old payload, or a drive row read before a newer copy) does not
// take the candidate from the application that holds it now. The rows are locked in the order of
// application_id. Returns the count of the cleared rows.
export async function clearMovedCandidates(
  trx: Transaction<unknown>,
  driveCode: string,
  values: readonly SummaryValues[],
): Promise<number> {
  const rows = JSON.stringify(values);
  const result = await sql<{ application_id: string }>`update public.candidate_summary as s
    set candidate_id = null, copied_at = pg_catalog.now()
    from (select t.application_id
        from public.candidate_summary t
        join pg_catalog.jsonb_to_recordset(${rows}::jsonb) as p(application_id bigint,
          candidate_id text, version bigint)
          on t.candidate_id = p.candidate_id
        where t.drive_code = ${driveCode}
          and t.application_id <> all (select q.application_id
            from pg_catalog.jsonb_to_recordset(${rows}::jsonb) as q(application_id bigint))
          and not exists (select 1 from public.candidate_summary o
            where o.drive_code = ${driveCode} and o.application_id = p.application_id
              and o.version > p.version)
        order by t.application_id
        for update of t) as r
    where s.drive_code = ${driveCode} and s.application_id = r.application_id
      and s.candidate_id = any (select q.candidate_id
        from pg_catalog.jsonb_to_recordset(${rows}::jsonb) as q(candidate_id text))
    returning s.application_id`.execute(trx);
  return result.rows.length;
}

// The clear of the copy.
export function clearMovedPayloads(
  trx: Transaction<unknown>,
  driveCode: string,
  payloads: readonly SummaryPayload[],
): Promise<number> {
  return clearMovedCandidates(trx, driveCode, payloads.map(valuesOf));
}

// A row of the rebuild, read from the drive database.
export interface ApplicationSummaryRow extends SummaryValues {
  application_id: string; // a bigint as text
  version: string; // a bigint as text; 0: the row was not changed after the migration 0003
}

// The rows of 1 batch of the rebuild, in the order of id: the applications with an id higher
// than lastId (the text of a bigint). The values are those of a summary row. No transaction and
// no lock: the rebuild does not write to the drive database.
export async function readApplicationBatch(
  db: Kysely<unknown>,
  lastId: string,
  batchSize: number,
): Promise<ApplicationSummaryRow[]> {
  const result = await sql<ApplicationSummaryRow>`select
      a.id::text as application_id, a.candidate_id, a.application_no,
      a.state as application_state, a.payment_state, a.stage as current_stage,
      pg_catalog.to_jsonb(a.changed_at) #>> '{}' as changed_at,
      a.summary_version::text as version
    from public.application a
    where a.id > ${lastId}::bigint
    order by a.id
    limit ${batchSize}`.execute(db);
  return result.rows;
}

// For the sent rows of a rebuild batch, after the writes: the count of the rows whose summary row
// has a higher version (newer), and the count of the rows without a candidate that have no
// summary row (missing). 1 statement: both counts come from 1 snapshot.
export async function compareSummaryValues(
  trx: Transaction<unknown>,
  driveCode: string,
  values: readonly SummaryValues[],
): Promise<{ newer: number; missing: number }> {
  const rows = JSON.stringify(values);
  const result = await sql<{ newer: number; missing: number }>`select
      count(*) filter (where s.version > r.version)::int as newer,
      count(*) filter (where s.application_id is null and r.candidate_id is null)::int as missing
    from pg_catalog.jsonb_to_recordset(${rows}::jsonb) as r(application_id bigint,
      candidate_id text, version bigint)
    left join public.candidate_summary s
      on s.drive_code = ${driveCode} and s.application_id = r.application_id`.execute(trx);
  return result.rows[0] ?? { newer: 0, missing: 0 };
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
