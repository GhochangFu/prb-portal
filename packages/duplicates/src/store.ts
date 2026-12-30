// The store of the duplicate check (R1-08): the reads and the writes of duplicate_entry,
// candidate_link and duplicate_check_work. Only this module has SQL for these 3 tables. Each
// statement is a fixed text and each value is a parameter. Each write runs in the transaction of
// withAudit of the caller. An error of a constraint or of a value can hold values of the row (the
// detail of PostgreSQL), so a write gives DuplicateStoreError with no value. A link row gets the
// reason of the confirm (link_reason, R1-26) at its insert. After its insert, a link row gets only
// the 4 unlink columns (R1-50): the row stays for the history. The list and the count of the queue
// (R1-26) take a filter: the status, the latest detected_at and a condition on 1 account of the
// pair (a SQL fragment of the caller with parameters only).
import { sql, type Kysely, type RawBuilder, type Transaction } from 'kysely';
import type { MatchFields } from './match/match.js';

// The objectType of the audit rows of an entry (the name of its table).
export const DUPLICATE_ENTRY_OBJECT_TYPE = 'duplicate_entry';

// The advisory lock of an unlink: all unlinks run one after the other. The keys 7262 to 7266 are
// in use.
export const UNLINK_LOCK = [7267, 1] as const;

// The reason codes of an unlink (the values of candidate_link.unlink_reason_code).
export const UNLINK_REASON_CODES = [
  'different_person',
  'wrong_decision',
  'data_entry_error',
  'other',
] as const;
export type UnlinkReasonCode = (typeof UNLINK_REASON_CODES)[number];

export type DuplicateStatus = 'open' | 'duplicate' | 'not_duplicate';
export type DuplicateDecision = 'duplicate' | 'not_duplicate';

export interface DuplicateEntry {
  id: string;
  accountA: string;
  accountB: string;
  score: number;
  fields: MatchFields;
  status: DuplicateStatus;
  detectedAt: Date;
  detectedAtText: string; // the database text with microseconds, for the cursor
  decidedAt: Date | null;
  decidedBy: string | null;
  decisionReason: string | null;
  reopened: boolean; // the check opened the pair again after a decision (R1-152)
}

export interface UnlinkResult {
  entry: DuplicateEntry; // the entry after the change (status not_duplicate)
  stillLinked: boolean; // the 2 accounts are linked through other active links
}

export interface WorkItem {
  id: string;
  accountId: string;
}

// The database refused a value of a write (SQLSTATE class 22 or 23). The message is
// 'duplicate_write_refused'. It holds only the SQLSTATE and the constraint name, never the message
// or the detail of PostgreSQL.
export class DuplicateStoreError extends Error {
  readonly sqlState: string;
  readonly constraint: string | undefined;

  constructor(sqlState: string, constraint: string | undefined) {
    super('duplicate_write_refused');
    this.name = 'DuplicateStoreError';
    this.sqlState = sqlState;
    this.constraint = constraint;
  }
}

type Db = Kysely<unknown> | Transaction<unknown>;

interface EntryRow {
  id: string;
  account_a: string;
  account_b: string;
  score: number;
  match_fields: MatchFields;
  status: DuplicateStatus;
  detected_at: Date;
  detected_at_text: string;
  decided_at: Date | null;
  decided_by: string | null;
  decision_reason: string | null;
  reopened: boolean;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ENTRY_COLUMNS = sql`id::text as id, account_a::text as account_a,
  account_b::text as account_b, score, match_fields, status, detected_at,
  pg_catalog.to_char(detected_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    as detected_at_text,
  decided_at, decided_by::text as decided_by, decision_reason, reopened`;

function toEntry(row: EntryRow): DuplicateEntry {
  return {
    id: row.id,
    accountA: row.account_a,
    accountB: row.account_b,
    score: row.score,
    fields: {
      name: row.match_fields.name,
      dateOfBirth: row.match_fields.dateOfBirth,
      fatherName: row.match_fields.fatherName,
      motherName: row.match_fields.motherName,
    },
    status: row.status,
    detectedAt: row.detected_at,
    detectedAtText: row.detected_at_text,
    decidedAt: row.decided_at,
    decidedBy: row.decided_by,
    decisionReason: row.decision_reason,
    reopened: row.reopened,
  };
}

function textField(error: object, key: string): string | undefined {
  const value: unknown = (error as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

// An error of class 22 (a bad value) or 23 (a constraint) gives DuplicateStoreError. Each other
// error (for example no connection or no right) is given as it is: it holds no value of the row.
function writeError(error: unknown): unknown {
  if (typeof error !== 'object' || error === null) return error;
  const code = textField(error, 'code');
  if (code === undefined || !/^2[23][0-9A-Z]{3}$/.test(code)) return error;
  return new DuplicateStoreError(code, textField(error, 'constraint'));
}

async function write<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw writeError(error);
  }
}

// The canonical order of a pair (the order of the lower-case UUID texts, the same order as the
// PostgreSQL type uuid). Throws Error('duplicate_pair_invalid') when the 2 IDs are equal or one is
// not a UUID.
export interface EntryFilter {
  status: DuplicateStatus;
  detectedUntil?: Date; // only the entries with detected_at <= this time
  // A condition on 1 account of the pair (a SQL fragment with parameters only). An entry matches
  // when the condition is true for account_a or for account_b.
  accountMatch?: (account: RawBuilder<unknown>) => RawBuilder<unknown>;
}

export interface EntryLink {
  linkedAt: Date;
  linkedBy: string;
  linkReason: string | null; // null: a link made before 0019
  unlinkedAt: Date | null;
  unlinkedBy: string | null;
  unlinkReasonCode: UnlinkReasonCode | null;
  unlinkReason: string | null;
}

// The condition of the filter (1 fixed statement part; each value is a parameter).
function filterOf(filter: EntryFilter): RawBuilder<unknown> {
  const until =
    filter.detectedUntil === undefined ? sql`true` : sql`detected_at <= ${filter.detectedUntil}`;
  const match =
    filter.accountMatch === undefined
      ? sql`true`
      : sql`(${filter.accountMatch(sql`duplicate_entry.account_a`)}
          or ${filter.accountMatch(sql`duplicate_entry.account_b`)})`;
  return sql`status = ${filter.status} and ${until} and ${match}`;
}

export function pairOf(x: string, y: string): { accountA: string; accountB: string } {
  if (!UUID_PATTERN.test(x) || !UUID_PATTERN.test(y)) throw new Error('duplicate_pair_invalid');
  const a = x.toLowerCase();
  const b = y.toLowerCase();
  if (a === b) throw new Error('duplicate_pair_invalid');
  return a < b ? { accountA: a, accountB: b } : { accountA: b, accountB: a };
}

// The result of the check for 1 pair.
export interface NewEntry {
  id: string;
  accountA: string;
  accountB: string;
  score: number;
  fields: MatchFields;
}

function fieldsText(fields: MatchFields): string {
  return JSON.stringify({
    name: fields.name,
    dateOfBirth: fields.dateOfBirth,
    fatherName: fields.fatherName,
    motherName: fields.motherName,
  });
}

// Call it inside withAudit. status open, detected_at now. A pair that has a row is not written
// again. Returns the number of new rows.
export async function insertEntries(
  trx: Transaction<unknown>,
  input: {
    rows: readonly NewEntry[];
    now: Date;
  },
): Promise<number> {
  let count = 0;
  for (const row of input.rows) {
    const fields = fieldsText(row.fields);
    const result = await write(() =>
      sql<{ id: string }>`insert into public.duplicate_entry (id, account_a, account_b, score,
        match_fields, status, detected_at)
      values (${row.id}::uuid, ${row.accountA}::uuid, ${row.accountB}::uuid, ${row.score},
        ${fields}::jsonb, 'open', ${input.now})
      on conflict (account_a, account_b) do nothing
      returning id::text as id`.execute(trx),
    );
    count += result.rows.length;
  }
  return count;
}

// Call it inside withAudit. A pair with the decision not_duplicate opens again when the name or the
// date of birth of 1 of the 2 accounts changed after the decision (R1-152, owner answer Q4): the
// work item of that change is not processed yet, or it was processed later than the decision. So a
// change of the names of the parents alone does not open it (R1-08 Q5). The old decision stays in
// the audit log. Each other pair stays as it is. Returns the IDs of the entries that are open again.
export async function reopenEntries(
  trx: Transaction<unknown>,
  input: { rows: readonly NewEntry[]; now: Date },
): Promise<string[]> {
  const ids: string[] = [];
  for (const row of input.rows) {
    const result = await write(() =>
      sql<{ id: string }>`update public.duplicate_entry e
        set status = 'open', score = ${row.score}, match_fields = ${fieldsText(row.fields)}::jsonb,
          detected_at = ${input.now}, reopened = true, decided_at = null, decided_by = null,
          decision_reason = null
      where e.account_a = ${row.accountA}::uuid and e.account_b = ${row.accountB}::uuid
        and e.status = 'not_duplicate'
        and exists (select 1 from public.duplicate_check_work w
          where w.account_id in (e.account_a, e.account_b) and w.identity_changed
            and (w.processed_at is null or w.processed_at > e.decided_at))
      returning e.id::text as id`.execute(trx),
    );
    ids.push(...result.rows.map((found) => found.id));
  }
  return ids;
}

export async function findEntry(db: Db, id: string): Promise<DuplicateEntry | undefined> {
  if (!UUID_PATTERN.test(id)) return undefined;
  const result = await sql<EntryRow>`select ${ENTRY_COLUMNS} from public.duplicate_entry
    where id = ${id}::uuid`.execute(db);
  const row = result.rows[0];
  return row === undefined ? undefined : toEntry(row);
}

// The entries of the filter, in the order of detected_at, then id, after the position `after`.
export async function listEntries(
  db: Db,
  input: EntryFilter & { limit: number; after?: { detectedAtText: string; id: string } },
): Promise<DuplicateEntry[]> {
  const after: RawBuilder<unknown> =
    input.after === undefined
      ? sql`true`
      : sql`(detected_at, id) > (${input.after.detectedAtText}::timestamptz,
          ${input.after.id}::uuid)`;
  const result = await sql<EntryRow>`select ${ENTRY_COLUMNS} from public.duplicate_entry
    where ${filterOf(input)} and ${after}
    order by detected_at, id limit ${input.limit}`.execute(db);
  return result.rows.map(toEntry);
}

// The number of the entries of the filter.
export async function countEntries(db: Db, filter: EntryFilter): Promise<number> {
  const result = await sql<{ total: number }>`select count(*)::int as total
    from public.duplicate_entry where ${filterOf(filter)}`.execute(db);
  return result.rows[0]?.total ?? 0;
}

// The active link of the entry, else its last link (a pair that opened again after an unlink can
// have more than 1 link row, R1-152), or undefined. Not a UUID: undefined.
export async function findLinkOfEntry(db: Db, entryId: string): Promise<EntryLink | undefined> {
  if (!UUID_PATTERN.test(entryId)) return undefined;
  const result = await sql<{
    linked_at: Date;
    linked_by: string;
    link_reason: string | null;
    unlinked_at: Date | null;
    unlinked_by: string | null;
    unlink_reason_code: UnlinkReasonCode | null;
    unlink_reason: string | null;
  }>`select linked_at, linked_by::text as linked_by, link_reason, unlinked_at,
      unlinked_by::text as unlinked_by, unlink_reason_code, unlink_reason
    from public.candidate_link where entry_id = ${entryId}::uuid
    order by unlinked_at desc nulls first limit 1`.execute(db);
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return {
    linkedAt: row.linked_at,
    linkedBy: row.linked_by,
    linkReason: row.link_reason,
    unlinkedAt: row.unlinked_at,
    unlinkedBy: row.unlinked_by,
    unlinkReasonCode: row.unlink_reason_code,
    unlinkReason: row.unlink_reason,
  };
}

// Call it inside withAudit. Changes the row only when its status is open. 'not_found': no row
// with the ID. 'already_decided': the status is not open. A second transaction waits for the row
// lock of the first and then sees the new status (read committed).
export async function decideEntry(
  trx: Transaction<unknown>,
  input: { id: string; decision: DuplicateDecision; decidedBy: string; reason: string; now: Date },
): Promise<DuplicateEntry | 'not_found' | 'already_decided'> {
  if (!UUID_PATTERN.test(input.id)) return 'not_found';
  const result = await write(() =>
    sql<EntryRow>`update public.duplicate_entry
      set status = ${input.decision}, decided_at = ${input.now},
        decided_by = ${input.decidedBy}::uuid, decision_reason = ${input.reason}
      where id = ${input.id}::uuid and status = 'open'
      returning ${ENTRY_COLUMNS}`.execute(trx),
  );
  const row = result.rows[0];
  if (row !== undefined) return toEntry(row);
  const found = await sql<{ found: number }>`select 1 as found from public.duplicate_entry
    where id = ${input.id}::uuid`.execute(trx);
  return found.rows.length === 0 ? 'not_found' : 'already_decided';
}

// Call it inside withAudit. reason: the reason of the confirm (link_reason, R1-26).
export async function insertLink(
  trx: Transaction<unknown>,
  input: {
    id: string;
    accountA: string;
    accountB: string;
    entryId: string;
    linkedBy: string;
    reason: string;
    now: Date;
  },
): Promise<void> {
  await write(() =>
    sql`insert into public.candidate_link (id, account_a, account_b, entry_id, linked_at,
      linked_by, link_reason)
    values (${input.id}::uuid, ${input.accountA}::uuid, ${input.accountB}::uuid,
      ${input.entryId}::uuid, ${input.now}, ${input.linkedBy}::uuid, ${input.reason})`.execute(trx),
  );
}

// Call it inside withAudit (read committed). Sets the 4 unlink columns of the active link of the
// entry and the decision not_duplicate of the entry. 'not_found': no entry with the ID.
// 'not_linked': the entry has no active link (status open or not_duplicate, or its link is
// unlinked already). The advisory lock is first, so a second unlink waits for the commit of the
// first and then sees its changes. The link is changed before the entry, so a refused link write
// changes no entry row. Throws Error('duplicate_link_state_invalid') when the entry of an active
// link does not have the status duplicate.
export async function unlinkEntry(
  trx: Transaction<unknown>,
  input: {
    id: string;
    unlinkedBy: string;
    reasonCode: UnlinkReasonCode;
    reason: string;
    now: Date;
  },
): Promise<UnlinkResult | 'not_found' | 'not_linked'> {
  if (!UUID_PATTERN.test(input.id)) return 'not_found';
  await sql`select pg_catalog.pg_advisory_xact_lock(${UNLINK_LOCK[0]}::int4,
    ${UNLINK_LOCK[1]}::int4)`.execute(trx);
  const link = await write(() =>
    sql<{ account_a: string; account_b: string }>`update public.candidate_link
      set unlinked_at = ${input.now}, unlinked_by = ${input.unlinkedBy}::uuid,
        unlink_reason_code = ${input.reasonCode}, unlink_reason = ${input.reason}
      where entry_id = ${input.id}::uuid and unlinked_at is null
      returning account_a::text as account_a, account_b::text as account_b`.execute(trx),
  );
  const pair = link.rows[0];
  if (pair === undefined) {
    const found = await sql<{ found: number }>`select 1 as found from public.duplicate_entry
      where id = ${input.id}::uuid`.execute(trx);
    return found.rows.length === 0 ? 'not_found' : 'not_linked';
  }
  const result = await write(() =>
    sql<EntryRow>`update public.duplicate_entry
      set status = 'not_duplicate', decided_at = ${input.now},
        decided_by = ${input.unlinkedBy}::uuid, decision_reason = ${input.reason}
      where id = ${input.id}::uuid and status = 'duplicate'
      returning ${ENTRY_COLUMNS}`.execute(trx),
  );
  const row = result.rows[0];
  if (row === undefined) throw new Error('duplicate_link_state_invalid');
  const linked = await linkedAccountsOf(trx, pair.account_a);
  return { entry: toEntry(row), stillLinked: linked.includes(pair.account_b) };
}

// The accounts that are linked to the account, directly or through other active links
// (unlinked_at is null), without the account, in the order of id. Not a UUID: []. R1-16 calls
// this function.
export async function linkedAccountsOf(db: Db, accountId: string): Promise<string[]> {
  if (!UUID_PATTERN.test(accountId)) return [];
  const result = await sql<{ id: string }>`with recursive linked (id) as (
      select ${accountId}::uuid
      union
      select case when l.account_a = k.id then l.account_b else l.account_a end
        from linked k
        join public.candidate_link l
          on (l.account_a = k.id or l.account_b = k.id) and l.unlinked_at is null
    )
    select id::text as id from linked where id <> ${accountId}::uuid order by id`.execute(db);
  return result.rows.map((row) => row.id);
}

// The work items that are not processed, in the order of the number id, without the items of
// `skip` (the items that failed or that another run had in this job run).
export async function pendingWork(
  db: Db,
  limit: number,
  skip: readonly string[] = [],
): Promise<WorkItem[]> {
  const result = await sql<{ id: string; account_id: string }>`select w.id::text as id,
      w.account_id::text as account_id
    from public.duplicate_check_work w
    where w.processed_at is null and w.id <> all(${skip}::bigint[])
    order by w.id
    limit ${limit}`.execute(db);
  return result.rows.map((row) => ({ id: row.id, accountId: row.account_id }));
}

// true when this transaction locked the unprocessed row (for update skip locked).
export async function claimWork(trx: Transaction<unknown>, id: string): Promise<boolean> {
  const result = await sql<{ id: string }>`select id::text as id
    from public.duplicate_check_work
    where id = ${id}::bigint and processed_at is null
    for update skip locked`.execute(trx);
  return result.rows.length === 1;
}

export async function markWorkProcessed(
  trx: Transaction<unknown>,
  id: string,
  now: Date,
): Promise<void> {
  await write(() =>
    sql`update public.duplicate_check_work set processed_at = ${now}
      where id = ${id}::bigint`.execute(trx),
  );
}
