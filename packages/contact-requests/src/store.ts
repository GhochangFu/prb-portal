// The store of the contact requests (R1-105): the reads of contact_request and the calls of its 4
// state functions (0031_contact_request.sql). prb_app has no right to change the table, so each
// write is 1 function call. Each statement is a fixed text and each value is a parameter. Each
// write runs in the transaction of withAudit of the caller. A call that a function refuses gives
// ContactRequestError. Each other database error is given as it is: never log its message or its
// detail.
import { sql, type Kysely, type RawBuilder, type Transaction } from 'kysely';
import {
  CONTACT_REQUEST_ERROR_CODES,
  ContactRequestError,
  type ContactRequestErrorCode,
} from './errors.js';
import type { ContactRequest, EndReason, Lost, RequestState } from './rules.js';

type Db = Kysely<unknown> | Transaction<unknown>;

interface RequestRow {
  id: string;
  account_id: string;
  lost: Lost;
  old_mobile: string;
  old_email: string;
  new_mobile: string | null;
  new_email: string | null;
  proof_kind: string;
  proof_reference: string;
  reason: string;
  state: RequestState;
  end_reason: EndReason | null;
  requested_by: string;
  requested_at: Date;
  warned_at: Date | null;
  completable_from: Date | null;
  expires_at: Date;
  ended_at: Date | null;
  ended_by: string | null;
  end_text: string | null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REQUEST_COLUMNS = sql`id::text as id, account_id::text as account_id, lost, old_mobile,
  old_email, new_mobile, new_email, proof_kind, proof_reference, reason, state, end_reason,
  requested_by::text as requested_by, requested_at, warned_at, completable_from, expires_at,
  ended_at, ended_by::text as ended_by, end_text`;

function toRequest(row: RequestRow): ContactRequest {
  return {
    id: row.id,
    accountId: row.account_id,
    lost: row.lost,
    oldMobile: row.old_mobile,
    oldEmail: row.old_email,
    newMobile: row.new_mobile,
    newEmail: row.new_email,
    proofKind: row.proof_kind,
    proofReference: row.proof_reference,
    reason: row.reason,
    state: row.state,
    endReason: row.end_reason,
    requestedBy: row.requested_by,
    requestedAt: row.requested_at,
    warnedAt: row.warned_at,
    completableFrom: row.completable_from,
    expiresAt: row.expires_at,
    endedAt: row.ended_at,
    endedBy: row.ended_by,
    endText: row.end_text,
  };
}

// The code of an error of a state function (SQLSTATE P0001, message 'contact_request_<code>').
function refusalOf(error: unknown): ContactRequestErrorCode | undefined {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'P0001') return undefined;
  return CONTACT_REQUEST_ERROR_CODES.find((code) => error.message === `contact_request_${code}`);
}

async function write(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    const code = refusalOf(error);
    throw code === undefined ? error : new ContactRequestError(code);
  }
}

// The row after a write of the same transaction.
async function written(trx: Transaction<unknown>, id: string): Promise<ContactRequest> {
  const request = await findRequest(trx, id);
  if (request === undefined) throw new Error('contact_request_row_missing');
  return request;
}

// Call it inside withAudit. The state is waiting, and warnedAt is null: nothing completes before
// markWarned. replaces: the ID of the open request that this one ends.
export async function openRequest(
  trx: Transaction<unknown>,
  input: {
    id: string;
    accountId: string;
    lost: Lost;
    newMobile?: string;
    newEmail?: string;
    proofKind: string;
    proofReference: string;
    reason: string;
    requestedBy: string;
    replaces?: string;
    dailyLimit: number;
    now: Date;
  },
): Promise<ContactRequest> {
  await write(() =>
    sql`select public.contact_request_open(${input.id}::uuid, ${input.accountId}::uuid,
      ${input.lost}, ${input.newMobile ?? null}, ${input.newEmail ?? null}, ${input.proofKind},
      ${input.proofReference}, ${input.reason}, ${input.requestedBy}::uuid,
      ${input.replaces ?? null}::uuid, ${input.dailyLimit}::int4, ${input.now})`.execute(trx),
  );
  return written(trx, input.id);
}

// Call it inside withAudit, after the 2 warnings are in the queue. The wait starts at now.
export async function markWarned(
  trx: Transaction<unknown>,
  id: string,
  now: Date,
): Promise<ContactRequest> {
  await write(() => sql`select public.contact_request_warned(${id}::uuid, ${now})`.execute(trx));
  return written(trx, id);
}

// Call it inside withAudit, before the change of the account in the same transaction. It locks the
// account row, then the request row.
export async function completeRequest(
  trx: Transaction<unknown>,
  id: string,
  now: Date,
): Promise<ContactRequest> {
  await write(() => sql`select public.contact_request_complete(${id}::uuid, ${now})`.execute(trx));
  return written(trx, id);
}

// Call it inside withAudit. endReason: only for invalid (not replaced: only openRequest gives it).
// endedBy and endText: both necessary for cancelled.
export async function endRequest(
  trx: Transaction<unknown>,
  input: {
    id: string;
    state: 'cancelled' | 'refused' | 'invalid' | 'expired';
    endReason?: EndReason;
    endedBy?: string;
    endText?: string;
    now: Date;
  },
): Promise<void> {
  await write(() =>
    sql`select public.contact_request_end(${input.id}::uuid, ${input.state},
      ${input.endReason ?? null}, ${input.endedBy ?? null}::uuid, ${input.endText ?? null},
      ${input.now})`.execute(trx),
  );
}

// Not a UUID: undefined.
export async function findRequest(db: Db, id: string): Promise<ContactRequest | undefined> {
  if (!UUID_PATTERN.test(id)) return undefined;
  const result = await sql<RequestRow>`select ${REQUEST_COLUMNS} from public.contact_request
    where id = ${id}::uuid`.execute(db);
  const row = result.rows[0];
  return row === undefined ? undefined : toRequest(row);
}

// The request of the account with the stored state waiting (at most 1), also after its expiresAt:
// use isOpen. Not a UUID: undefined.
export async function findWaitingOf(
  db: Db,
  accountId: string,
): Promise<ContactRequest | undefined> {
  if (!UUID_PATTERN.test(accountId)) return undefined;
  const result = await sql<RequestRow>`select ${REQUEST_COLUMNS} from public.contact_request
    where account_id = ${accountId}::uuid and state = 'waiting'`.execute(db);
  const row = result.rows[0];
  return row === undefined ? undefined : toRequest(row);
}

// All requests of the account, newest first. Not a UUID: [].
export async function requestsOf(db: Db, accountId: string): Promise<ContactRequest[]> {
  if (!UUID_PATTERN.test(accountId)) return [];
  const result = await sql<RequestRow>`select ${REQUEST_COLUMNS} from public.contact_request
    where account_id = ${accountId}::uuid
    order by requested_at desc, id`.execute(db);
  return result.rows.map(toRequest);
}

// The number of the requests of the staff member that are open at now (R1-115): the disable of the
// staff account ends them. Not a UUID: 0.
export async function countOpenOf(db: Db, staffId: string, now: Date): Promise<number> {
  if (!UUID_PATTERN.test(staffId)) return 0;
  const result = await sql<{ count: number }>`select count(*)::int as count
    from public.contact_request
    where requested_by = ${staffId}::uuid and state = 'waiting' and expires_at > ${now}`.execute(
    db,
  );
  return result.rows[0]?.count ?? 0;
}

// The requests of all accounts, newest first (then the ID), after the position `after`. open true:
// only the requests that are open at now. open false: only the others.
export async function listRequests(
  db: Db,
  filter: { open?: boolean; now: Date; after?: { requestedAt: Date; id: string }; limit: number },
): Promise<ContactRequest[]> {
  const open: RawBuilder<unknown> =
    filter.open === undefined
      ? sql`true`
      : sql`(state = 'waiting' and expires_at > ${filter.now}) = ${filter.open}::boolean`;
  const after: RawBuilder<unknown> =
    filter.after === undefined
      ? sql`true`
      : sql`(requested_at < ${filter.after.requestedAt}
          or (requested_at = ${filter.after.requestedAt} and id > ${filter.after.id}::uuid))`;
  const result = await sql<RequestRow>`select ${REQUEST_COLUMNS} from public.contact_request
    where ${open} and ${after}
    order by requested_at desc, id limit ${filter.limit}`.execute(db);
  return result.rows.map(toRequest);
}
