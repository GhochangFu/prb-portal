// R1-68: the store of the holds in a drive database. This is the only file with SQL for
// application_hold, and the only file outside apps/api/src/application/application.store.ts that
// changes the table application (the column state only: submitted <-> held, held -> cancelled;
// conflict C1 of the item plan). Each statement is a fixed text with parameters. Each write runs
// in an audit transaction of the caller (withAudit or withAuditContext).
import { sql, type Kysely, type Transaction } from 'kysely';
import type { HoldMember } from './plan.js';

// The advisory locks of the hold rule (planner decision D3). 1 key for each account:
// (7268, hashtext(account id)). 1 key for the rule in each drive database: (7269, 1). The order is
// always: the account keys (in ascending order of the hash), then the rule key. The keys 7262 to
// 7267 are in use.
export const HOLD_ACCOUNT_LOCK = 7268;
export const HOLD_RULE_LOCK = [7269, 1] as const;

// The objectType of the audit rows of a hold (the name of its table).
export const HOLD_OBJECT_TYPE = 'application_hold';

// What started a hold (D10). R1-18 adds its value with its own migration.
export const HOLD_TRIGGERS = ['submit', 'link'] as const;
export type HoldTrigger = (typeof HOLD_TRIGGERS)[number];
export type HoldStatus = 'open' | 'released' | 'cancelled' | 'lifted';

// 1 submitted application of the accounts, with its open hold (if any).
export interface MemberRow extends HoldMember {
  applicationNo: string;
  openHoldId: string | null;
  openHoldTrigger: HoldTrigger | null;
  // The application number of valid_application_id of the open hold (for the audit row of a
  // move: the old valid application can be outside the group).
  openHoldValidNo: string | null;
}

// A write changed no row although the locks of the rule were taken: the state of the rows is not
// the state that the rule read. The message holds no value.
function invalid(): Error {
  return new Error('hold_state_invalid');
}

export async function lockAccounts<DB>(
  trx: Transaction<DB>,
  accountIds: readonly string[],
): Promise<void> {
  await sql`select pg_catalog.pg_advisory_xact_lock(${HOLD_ACCOUNT_LOCK}::int4, k.key)
    from (select distinct pg_catalog.hashtext(x.id) as key
      from unnest(${accountIds}::text[]) as x(id) order by 1) k`.execute(trx);
}

export async function lockRule<DB>(trx: Transaction<DB>): Promise<void> {
  await sql`select pg_catalog.pg_advisory_xact_lock(${HOLD_RULE_LOCK[0]}::int4,
    ${HOLD_RULE_LOCK[1]}::int4)`.execute(trx);
}

interface MemberSqlRow {
  id: string;
  application_no: string;
  state: string | null;
  payment_state: string | null;
  submitted_at: Date;
  released: boolean;
  open_hold_id: string | null;
  open_hold_valid_id: string | null;
  open_hold_valid_no: string | null;
  open_hold_trigger: HoldTrigger | null;
}

// The submitted applications (submitted_at is not null) of the accounts, in the order of id, with
// `for update of` the application rows.
export async function readMembers<DB>(
  trx: Transaction<DB>,
  accountIds: readonly string[],
): Promise<MemberRow[]> {
  const result = await sql<MemberSqlRow>`select a.id::text as id, a.application_no, a.state,
      a.payment_state, a.submitted_at,
      exists (select 1 from public.application_hold r
        where r.application_id = a.id and r.status = 'released') as released,
      h.id::text as open_hold_id, h.valid_application_id::text as open_hold_valid_id,
      v.application_no as open_hold_valid_no, h.trigger as open_hold_trigger
    from public.application a
    left join public.application_hold h on h.application_id = a.id and h.status = 'open'
    left join public.application v on v.id = h.valid_application_id
    where a.candidate_id = any(${accountIds}::text[]) and a.submitted_at is not null
    order by a.id
    for update of a`.execute(trx);
  return result.rows.map((row) => ({
    id: row.id,
    applicationNo: row.application_no,
    state: row.state,
    paymentState: row.payment_state,
    submittedAt: row.submitted_at,
    released: row.released,
    openHoldValidId: row.open_hold_valid_id,
    openHoldId: row.open_hold_id,
    openHoldTrigger: row.open_hold_trigger,
    openHoldValidNo: row.open_hold_valid_no,
  }));
}

// Sets application.state 'held' where the state is 'submitted', and inserts the hold row (status
// open). Throws Error('hold_state_invalid') when no application row changed.
export async function insertHold<DB>(
  trx: Transaction<DB>,
  input: {
    id: string;
    applicationId: string;
    validApplicationId: string;
    trigger: HoldTrigger;
    now: Date;
  },
): Promise<void> {
  const changed = await sql`update public.application set state = 'held'
    where id = ${input.applicationId}::bigint and state = 'submitted'`.execute(trx);
  if (changed.numAffectedRows !== 1n) throw invalid();
  await sql`insert into public.application_hold (id, application_id, valid_application_id,
      trigger, held_at)
    values (${input.id}::uuid, ${input.applicationId}::bigint,
      ${input.validApplicationId}::bigint, ${input.trigger}, ${input.now})`.execute(trx);
}

// Sets the hold lifted (decided_at now, where the status is open) and application.state
// 'submitted' where the state is 'held'. Throws Error('hold_state_invalid') when 1 of the 2 rows
// did not change.
export async function liftHold<DB>(
  trx: Transaction<DB>,
  input: { holdId: string; applicationId: string; now: Date },
): Promise<void> {
  const hold = await sql`update public.application_hold
    set status = 'lifted', decided_at = ${input.now}
    where id = ${input.holdId}::uuid and application_id = ${input.applicationId}::bigint
      and status = 'open'`.execute(trx);
  if (hold.numAffectedRows !== 1n) throw invalid();
  const application = await sql`update public.application set state = 'submitted'
    where id = ${input.applicationId}::bigint and state = 'held'`.execute(trx);
  if (application.numAffectedRows !== 1n) throw invalid();
}

// Sets valid_application_id where the status is open. Throws Error('hold_state_invalid') when no
// row changed.
export async function moveHold<DB>(
  trx: Transaction<DB>,
  input: { holdId: string; validApplicationId: string },
): Promise<void> {
  const result = await sql`update public.application_hold
    set valid_application_id = ${input.validApplicationId}::bigint
    where id = ${input.holdId}::uuid and status = 'open'`.execute(trx);
  if (result.numAffectedRows !== 1n) throw invalid();
}

// The decision of a PRB admin (A3): the hold gets released or cancelled with the 3 decision
// columns where the status is open. 'not_found': no hold with the ID. 'already_decided': the
// status is not open. Else the ID of the held application.
export async function decideHoldRow<DB>(
  trx: Transaction<DB>,
  input: {
    holdId: string;
    status: 'released' | 'cancelled';
    decidedBy: string;
    reason: string;
    now: Date;
  },
): Promise<{ applicationId: string } | 'not_found' | 'already_decided'> {
  const result = await sql<{ application_id: string }>`update public.application_hold
    set status = ${input.status}, decided_at = ${input.now}, decided_by = ${input.decidedBy}::uuid,
      decision_reason = ${input.reason}
    where id = ${input.holdId}::uuid and status = 'open'
    returning application_id::text as application_id`.execute(trx);
  const row = result.rows[0];
  if (row !== undefined) return { applicationId: row.application_id };
  const found = await sql<{ found: number }>`select 1 as found from public.application_hold
    where id = ${input.holdId}::uuid`.execute(trx);
  return found.rows.length === 0 ? 'not_found' : 'already_decided';
}

// Sets application.state from 'held' to the state of the decision. Throws
// Error('hold_state_invalid') when the application row did not change.
export async function setDecidedState<DB>(
  trx: Transaction<DB>,
  input: { applicationId: string; state: 'submitted' | 'cancelled' },
): Promise<void> {
  const result = await sql`update public.application set state = ${input.state}
    where id = ${input.applicationId}::bigint and state = 'held'`.execute(trx);
  if (result.numAffectedRows !== 1n) throw invalid();
}

// 1 side of a hold in the queue: the held application or the valid application.
export interface HoldSide {
  applicationId: string;
  applicationNo: string;
  submittedAt: Date;
  candidateId: string;
  name: string; // application.name: the name at the submit
}

// 1 hold row with its 2 applications (the queue of the PRB admin).
export interface HoldRow {
  id: string;
  heldAt: Date;
  heldAtText: string; // the database text with microseconds, for the cursor
  trigger: HoldTrigger;
  status: HoldStatus;
  decidedAt: Date | null;
  decidedBy: string | null;
  decisionReason: string | null;
  held: HoldSide;
  valid: HoldSide;
}

interface HoldSqlRow {
  id: string;
  held_at: Date;
  held_at_text: string;
  trigger: HoldTrigger;
  status: HoldStatus;
  decided_at: Date | null;
  decided_by: string | null;
  decision_reason: string | null;
  held_id: string;
  held_no: string;
  held_submitted_at: Date;
  held_candidate_id: string;
  held_name: string;
  valid_id: string;
  valid_no: string;
  valid_submitted_at: Date;
  valid_candidate_id: string;
  valid_name: string;
}

const HOLD_COLUMNS = sql`h.id::text as id, h.held_at,
  pg_catalog.to_char(h.held_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    as held_at_text,
  h.trigger, h.status, h.decided_at, h.decided_by::text as decided_by, h.decision_reason,
  a.id::text as held_id, a.application_no as held_no, a.submitted_at as held_submitted_at,
  a.candidate_id as held_candidate_id, a.name as held_name,
  v.id::text as valid_id, v.application_no as valid_no, v.submitted_at as valid_submitted_at,
  v.candidate_id as valid_candidate_id, v.name as valid_name`;

const HOLD_FROM = sql`public.application_hold h
  join public.application a on a.id = h.application_id
  join public.application v on v.id = h.valid_application_id`;

function toHold(row: HoldSqlRow): HoldRow {
  return {
    id: row.id,
    heldAt: row.held_at,
    heldAtText: row.held_at_text,
    trigger: row.trigger,
    status: row.status,
    decidedAt: row.decided_at,
    decidedBy: row.decided_by,
    decisionReason: row.decision_reason,
    held: {
      applicationId: row.held_id,
      applicationNo: row.held_no,
      submittedAt: row.held_submitted_at,
      candidateId: row.held_candidate_id,
      name: row.held_name,
    },
    valid: {
      applicationId: row.valid_id,
      applicationNo: row.valid_no,
      submittedAt: row.valid_submitted_at,
      candidateId: row.valid_candidate_id,
      name: row.valid_name,
    },
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The open holds in the order held_at, id, after the position (the cursor of the queue).
export async function listOpenHolds<DB>(
  db: Kysely<DB> | Transaction<DB>,
  input: { limit: number; after?: { heldAtText: string; id: string } },
): Promise<HoldRow[]> {
  const after =
    input.after === undefined
      ? sql`true`
      : sql`(h.held_at, h.id) > (${input.after.heldAtText}::timestamptz, ${input.after.id}::uuid)`;
  const result = await sql<HoldSqlRow>`select ${HOLD_COLUMNS} from ${HOLD_FROM}
    where h.status = 'open' and ${after}
    order by h.held_at, h.id limit ${input.limit}`.execute(db);
  return result.rows.map(toHold);
}

// The number of the open holds.
export async function countOpenHolds<DB>(db: Kysely<DB> | Transaction<DB>): Promise<number> {
  const result = await sql<{ total: number }>`select count(*)::int as total
    from public.application_hold where status = 'open'`.execute(db);
  return result.rows[0]?.total ?? 0;
}

// The hold with the ID (any status), or undefined. Not a UUID: undefined.
export async function findHold<DB>(
  db: Kysely<DB> | Transaction<DB>,
  id: string,
): Promise<HoldRow | undefined> {
  if (!UUID_PATTERN.test(id)) return undefined;
  const result = await sql<HoldSqlRow>`select ${HOLD_COLUMNS} from ${HOLD_FROM}
    where h.id = ${id}::uuid`.execute(db);
  const row = result.rows[0];
  return row === undefined ? undefined : toHold(row);
}
