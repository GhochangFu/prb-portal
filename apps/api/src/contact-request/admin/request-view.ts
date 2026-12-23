// 1 contact change request in the history of a candidate (R1-105): the item of the finder page and of
// the helpdesk detail. It has no contact value, no proof reference and no reason.
import {
  stateAt,
  type ContactRequest,
  type EndReason,
  type Lost,
  type RequestState,
} from '@prb/contact-requests';

export interface CandidateRequest {
  id: string;
  lost: Lost;
  state: RequestState; // the state at the time of the read
  endReason: EndReason | null;
  requestedAt: string; // ISO 8601, as each time of the answer
  completableFrom: string | null;
  expiresAt: string;
  endedAt: string | null;
  requestedByName: string;
}

// The name of a staff member of a request. Each ID of a request row has a staff row.
export function staffNameOf(names: ReadonlyMap<string, string>, id: string): string {
  const name = names.get(id);
  if (name === undefined) throw new Error('contact_request_staff_missing');
  return name;
}

// names: findStaffNames of the staff members of the requests.
export function candidateRequestOf(
  request: ContactRequest,
  names: ReadonlyMap<string, string>,
  now: Date,
): CandidateRequest {
  return {
    id: request.id,
    lost: request.lost,
    state: stateAt(request, now),
    endReason: request.endReason,
    requestedAt: request.requestedAt.toISOString(),
    completableFrom: request.completableFrom?.toISOString() ?? null,
    expiresAt: request.expiresAt.toISOString(),
    endedAt: request.endedAt?.toISOString() ?? null,
    requestedByName: staffNameOf(names, request.requestedBy),
  };
}
