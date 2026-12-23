// The finder of the contact change (R1-105, ruling R1): the search for a candidate and the page of
// 1 candidate. An answer has only the data of the task: the identity, the masked contact values,
// the requests, and the drives of the candidate that close in the next 24 hours. No profile, no
// application and no file. Each read is 1 withAudit with no data change (design §14 point 1): 1
// audit event with the candidate IDs and no search text. A refused read writes no event. A
// database error gives 1 log line and 500 with no detail.
import { HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import {
  ACCOUNT_CONTACT_DATE_LIMIT,
  findAccountContacts,
  type AccountContact,
} from '@prb/accounts';
import { errorFields, withAudit } from '@prb/audit';
import {
  maskEmail,
  maskMobile,
  requestsOf,
  stateAt,
  type ContactRequest,
  type EndReason,
  type Lost,
  type RequestState,
} from '@prb/contact-requests';
import { listReadyDrives, readConfigVersion } from '@prb/drive-config/read';
import { FIELD_THRESHOLD, nameLevel } from '@prb/duplicates';
import { CodedHttpException, LOGGER } from '@prb/http';
import { findStaffNames } from '@prb/staff';
import { readCandidateApplications } from '@prb/summary';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import {
  HELPDESK_MAX_RESULTS,
  checkNameDob,
  normalizeEmail,
  normalizeMobile,
  normalizeRegistrationNo,
} from '../../helpdesk/search-input.js';
import type { StaffRuntime } from '../../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../../staff/tokens.js';
import type { ContactCall } from './contact-call.js';

const OBJECT_TYPE = 'candidate';
// A drive that closes before now plus this time is a closing drive.
const CLOSING_MS = 86_400_000;
const FIND_KEYS: ReadonlySet<string> = new Set(['kind', 'value', 'dateOfBirth']);

export type FindInput =
  | { kind: 'registration_no' | 'mobile' | 'email'; value: string }
  | { kind: 'name_dob'; value: string; dateOfBirth: string };

export interface FindItem {
  candidateId: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string;
  mobile: string; // masked
  email: string; // masked; '' when the account has no e-mail address
}

export interface FindAnswer {
  items: FindItem[];
  more: boolean;
}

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

export interface ClosingDrive {
  driveCode: string;
  name: string;
  closesAt: string; // ISO 8601
}

export interface ContactCandidate extends FindItem {
  hasEmail: boolean;
  requests: CandidateRequest[]; // newest first
  closingDrives: ClosingDrive[]; // the first end first
}

// null: the body gives 400. Only the keys kind, value and dateOfBirth, each a string; dateOfBirth
// only with name_dob. The input has the normal form of its value.
export function parseFindBody(body: unknown): FindInput | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const fields = new Map<string, unknown>(Object.entries(body));
  if ([...fields.keys()].some((key) => !FIND_KEYS.has(key))) return null;
  const kind = fields.get('kind');
  const value = fields.get('value');
  const dateOfBirth = fields.get('dateOfBirth');
  if (typeof value !== 'string') return null;
  if (kind === 'name_dob') {
    if (typeof dateOfBirth !== 'string') return null;
    const checked = checkNameDob(value, dateOfBirth);
    return checked.ok ? { kind, value: checked.value, dateOfBirth: checked.dateOfBirth } : null;
  }
  if (fields.has('dateOfBirth')) return null;
  const normal = (key: 'registration_no' | 'mobile' | 'email', text: string | null) =>
    text === null ? null : { kind: key, value: text };
  switch (kind) {
    case 'registration_no':
      return normal(kind, normalizeRegistrationNo(value));
    case 'mobile':
      return normal(kind, normalizeMobile(value));
    case 'email':
      return normal(kind, normalizeEmail(value));
    default:
      return null;
  }
}

function itemOf(account: AccountContact): FindItem {
  return {
    candidateId: account.id,
    registrationNo: account.registrationNo,
    name: account.name,
    dateOfBirth: account.dateOfBirth,
    mobile: maskMobile(account.mobile),
    email: account.email === '' ? '' : maskEmail(account.email),
  };
}

function requestOf(
  request: ContactRequest,
  names: ReadonlyMap<string, string>,
  now: Date,
): CandidateRequest {
  const requestedByName = names.get(request.requestedBy);
  if (requestedByName === undefined) throw new Error('contact_request_staff_missing');
  return {
    id: request.id,
    lost: request.lost,
    state: stateAt(request, now),
    endReason: request.endReason,
    requestedAt: request.requestedAt.toISOString(),
    completableFrom: request.completableFrom?.toISOString() ?? null,
    expiresAt: request.expiresAt.toISOString(),
    endedAt: request.endedAt?.toISOString() ?? null,
    requestedByName,
  };
}

// The accounts of the search in the order of the registration number: at most 1 more than
// HELPDESK_MAX_RESULTS. The search by name reads the accounts of the date of birth in pages, with
// the name level of the duplicate check (as the helpdesk).
async function accountsOf(trx: Transaction<unknown>, input: FindInput): Promise<AccountContact[]> {
  switch (input.kind) {
    case 'registration_no':
      return findAccountContacts(trx, { by: 'registrationNo', registrationNo: input.value });
    case 'mobile':
      return findAccountContacts(trx, { by: 'mobile', mobile: input.value });
    case 'email':
      return findAccountContacts(trx, { by: 'email', email: input.value });
    case 'name_dob':
      break;
  }
  const found: AccountContact[] = [];
  let after: string | undefined;
  for (;;) {
    const page = await findAccountContacts(trx, {
      by: 'dateOfBirth',
      dateOfBirth: input.dateOfBirth,
      ...(after === undefined ? {} : { after }),
    });
    found.push(
      ...page.filter((account) => nameLevel(input.value, account.name, 'name') >= FIELD_THRESHOLD),
    );
    const last = page.at(-1);
    if (found.length > HELPDESK_MAX_RESULTS) break;
    if (page.length < ACCOUNT_CONTACT_DATE_LIMIT || last === undefined) break;
    after = last.registrationNo;
  }
  return found;
}

@Injectable()
export class ContactFinderService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // At most HELPDESK_MAX_RESULTS items. 1 audit event contact_request.find with the kind and the
  // IDs of the answer.
  find(call: ContactCall, input: FindInput): Promise<FindAnswer> {
    return this.guarded(call, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({ action: 'contact_request.find', objectType: OBJECT_TYPE }),
        async (trx): Promise<FindAnswer> => {
          const accounts = await accountsOf(trx, input);
          return {
            items: accounts.slice(0, HELPDESK_MAX_RESULTS).map(itemOf),
            more: accounts.length > HELPDESK_MAX_RESULTS,
          };
        },
        {
          newValue: (answer) => ({
            kind: input.kind,
            candidateIds: answer.items.map((item) => item.candidateId),
            more: answer.more,
          }),
        },
      ),
    );
  }

  // `candidateId` in lower case. No account: 404 candidate_not_found, no event. 1 audit event
  // contact_request.candidate_read. All reads are in 1 snapshot.
  candidate(call: ContactCall, candidateId: string): Promise<ContactCandidate> {
    return this.guarded(call, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'contact_request.candidate_read',
          objectType: OBJECT_TYPE,
          objectId: candidateId,
        }),
        async (trx): Promise<ContactCandidate> => {
          const [account] = await findAccountContacts(trx, { by: 'id', id: candidateId });
          if (account === undefined) throw new CodedHttpException(404, 'candidate_not_found');
          const now = this.runtime.now();
          const requests = await requestsOf(trx, account.id);
          const names = await findStaffNames(
            trx,
            requests.map((request) => request.requestedBy),
          );
          return {
            ...itemOf(account),
            hasEmail: account.email !== '',
            requests: requests.map((request) => requestOf(request, names, now)),
            closingDrives: await this.closingDrives(trx, account.id, now, call.requestId),
          };
        },
        { isolationLevel: 'repeatable read' },
      ),
    );
  }

  // The drives with an application row of the candidate and an application end after now and
  // before now plus 24 hours. A version that is not readable is left out, with 1 warning line.
  private async closingDrives(
    trx: Transaction<unknown>,
    candidateId: string,
    now: Date,
    requestId: string | null,
  ): Promise<ClosingDrive[]> {
    const applied = new Set(
      (await readCandidateApplications(trx, candidateId)).map((row) => row.driveCode),
    );
    if (applied.size === 0) return [];
    const closing: ClosingDrive[] = [];
    for (const { driveCode, version } of await listReadyDrives(trx)) {
      if (!applied.has(driveCode)) continue;
      const read = await readConfigVersion(trx, driveCode, version);
      if (!read.ok) {
        this.logger.warn(
          { event: 'drive_config_unreadable', driveCode, version, code: read.code, requestId },
          'drive config unreadable',
        );
        continue;
      }
      const end = Date.parse(read.facts.closesAtInstant);
      if (end <= now.getTime() || end >= now.getTime() + CLOSING_MS) continue;
      closing.push({
        driveCode,
        name: read.facts.names.en,
        closesAt: new Date(end).toISOString(),
      });
    }
    return closing.sort((a, b) => Date.parse(a.closesAt) - Date.parse(b.closesAt));
  }

  // An HttpException goes to the caller. Each other error gives 1 log line (no value of a row and
  // no search text) and 500.
  private async guarded<T>(call: ContactCall, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'contact_finder_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'contact finder error',
      );
      throw new InternalServerErrorException();
    }
  }
}
