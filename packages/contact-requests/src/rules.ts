// The types and the time rules of a contact request (R1-105). All times come from the service
// clock of the caller. The functions of 0031_contact_request.sql set the times of a row (the wait of
// 24 hours, the life of 72 hours) and are the last guard: these functions only read a row.

export type Lost = 'mobile' | 'email' | 'both';
export type RequestState =
  'waiting' | 'completed' | 'cancelled' | 'refused' | 'expired' | 'invalid';
export type EndReason =
  'replaced' | 'value_changed' | 'value_taken' | 'on_hold' | 'linked' | 'notice_failed';

// The kinds of proof that a staff member can select: a placeholder list (owner Q1).
export const PROOF_KINDS = ['madhyamik_admit'] as const;
// The objectType of the audit rows of a request (the name of its table).
export const CONTACT_REQUEST_OBJECT_TYPE = 'contact_request';

export interface ContactRequest {
  id: string;
  accountId: string;
  lost: Lost;
  oldMobile: string;
  oldEmail: string;
  newMobile: string | null; // null: lost is email
  newEmail: string | null; // null: lost is mobile
  proofKind: string;
  proofReference: string;
  reason: string;
  state: RequestState; // the stored state: use stateAt for the state at a time
  endReason: EndReason | null; // only for invalid
  requestedBy: string;
  requestedAt: Date;
  warnedAt: Date | null; // null: the warnings are not in the queue
  completableFrom: Date | null;
  expiresAt: Date;
  endedAt: Date | null;
  endedBy: string | null;
  endText: string | null;
}

// The state at the time now. No job ends a request by time: a waiting row at or after expiresAt is
// expired.
export function stateAt(
  request: Pick<ContactRequest, 'state' | 'expiresAt'>,
  now: Date,
): RequestState {
  if (request.state !== 'waiting') return request.state;
  return now.getTime() < request.expiresAt.getTime() ? 'waiting' : 'expired';
}

export function isOpen(request: Pick<ContactRequest, 'state' | 'expiresAt'>, now: Date): boolean {
  return stateAt(request, now) === 'waiting';
}

// true when the request is open, the warnings went out and the wait is over.
export function canComplete(
  request: Pick<ContactRequest, 'state' | 'expiresAt' | 'warnedAt' | 'completableFrom'>,
  now: Date,
): boolean {
  return (
    isOpen(request, now) &&
    request.warnedAt !== null &&
    request.completableFrom !== null &&
    now.getTime() >= request.completableFrom.getTime()
  );
}
