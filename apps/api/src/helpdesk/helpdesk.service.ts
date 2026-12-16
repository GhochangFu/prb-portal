// The helpdesk of the admin group (R1-25, design §11.2 item 4, §10, §14): the search for a
// candidate. The read functions of @prb/accounts and @prb/summary read the tables (no SQL here).
// Each read is 1 withAudit with no data change (design §14 point 1): 1 audit event and 0 change
// rows. A refused read writes no event. A database error gives 1 log line and 500 with no detail.
// No log line has a search text or a value of a candidate.
import {
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  ACCOUNT_CONTACT_DATE_LIMIT,
  findAccountContacts,
  type AccountContact,
} from '@prb/accounts';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import { FIELD_THRESHOLD, nameLevel } from '@prb/duplicates';
import { LOGGER } from '@prb/http';
import type { StaffAccount, StaffGrant } from '@prb/staff';
import {
  findApplicationsByNo,
  readApplicationsOfCandidates,
  readDashboardDrives,
  type CandidateApplicationRow,
} from '@prb/summary';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { searchAuditValue } from './audit-value.js';
import { maskEmail, maskMobile } from './mask.js';
import { helpdeskScope, type HelpdeskScope } from './scope.js';
import { HELPDESK_MAX_RESULTS, type SearchInput, type SearchKind } from './search-input.js';

const OBJECT_TYPE = 'candidate';

// The most candidate IDs of 1 read of the applications (lead ruling: a bound on the ID list of
// readApplicationsOfCandidates). The accounts go in batches of this size, in the order of the
// registration number, until the answer has more than HELPDESK_MAX_RESULTS items.
export const HELPDESK_APPLICATION_BATCH = 100;

export interface HelpdeskCall {
  actor: StaffAccount;
  grants: readonly StaffGrant[];
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

export interface SearchItem {
  candidateId: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string;
  mobile: string; // masked
  email: string; // masked
  applications: number;
  lastActivityAt: string | null; // ISO 8601
}

export interface SearchAnswer {
  kind: SearchKind;
  items: SearchItem[];
  more: boolean;
}

// The accounts of a search, and whether a read stopped at its limit (then more accounts can
// match: the answer says more, never a silent cut).
interface Found {
  accounts: AccountContact[];
  capped: boolean;
}

type Trx = Transaction<unknown>;

// The code unit order of the registration number (no localeCompare).
function byRegistrationNo(a: AccountContact, b: AccountContact): number {
  if (a.registrationNo === b.registrationNo) return 0;
  return a.registrationNo < b.registrationNo ? -1 : 1;
}

function itemOf(account: AccountContact, visible: readonly CandidateApplicationRow[]): SearchItem {
  // The rows come newest first (the order of readCandidateApplications); the newest is the max.
  const newest = visible.reduce<Date | null>(
    (max, row) => (max === null || row.changedAt > max ? row.changedAt : max),
    null,
  );
  return {
    candidateId: account.id,
    registrationNo: account.registrationNo,
    name: account.name,
    dateOfBirth: account.dateOfBirth,
    mobile: maskMobile(account.mobile),
    email: maskEmail(account.email),
    applications: visible.length,
    lastActivityAt: newest?.toISOString() ?? null,
  };
}

@Injectable()
export class HelpdeskService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // The candidates of the input in the drive scope of the caller: at most HELPDESK_MAX_RESULTS
  // items in the order of the registration number, and more when there are more. No drive in the
  // scope: 403 and no event. 1 audit event helpdesk.search with the kind and the IDs found.
  search(call: HelpdeskCall, input: SearchInput): Promise<SearchAnswer> {
    const context = call.auditOf({ action: 'helpdesk.search', objectType: OBJECT_TYPE });
    return this.guarded(call, () =>
      withAudit(
        this.runtime.db,
        context,
        async (trx) => {
          const scope = helpdeskScope(await readDashboardDrives(trx), call.actor.role, call.grants);
          // The transaction rolls back: no audit event.
          if (scope.drives.length === 0) throw new ForbiddenException();
          const found = await this.accountsOf(trx, input, scope);
          const kept = await this.visibleItems(trx, found.accounts, scope);
          return {
            kind: input.kind,
            items: kept.slice(0, HELPDESK_MAX_RESULTS),
            more: found.capped || kept.length > HELPDESK_MAX_RESULTS,
          };
        },
        {
          newValue: (answer: SearchAnswer) =>
            searchAuditValue(
              input.kind,
              answer.items.map((item) => item.candidateId),
              answer.more,
            ),
        },
      ),
    );
  }

  // The accounts of the input, in the order of the registration number. An application number
  // counts only in a drive of the scope (planner decision P3).
  private async accountsOf(trx: Trx, input: SearchInput, scope: HelpdeskScope): Promise<Found> {
    let accounts: AccountContact[];
    let capped = false;
    switch (input.kind) {
      case 'application_no': {
        const rows = await findApplicationsByNo(trx, input.value);
        const ids = [
          ...new Set(
            rows
              .filter((row) => scope.drives.includes(row.driveCode))
              .map((row) => row.candidateId),
          ),
        ];
        accounts = await findAccountContacts(trx, { by: 'ids', ids });
        break;
      }
      case 'registration_no':
        accounts = await findAccountContacts(trx, {
          by: 'registrationNo',
          registrationNo: input.value,
        });
        break;
      case 'mobile':
        accounts = await findAccountContacts(trx, { by: 'mobile', mobile: input.value });
        break;
      case 'email':
        accounts = await findAccountContacts(trx, { by: 'email', email: input.value });
        break;
      case 'name_dob': {
        const born = await findAccountContacts(trx, {
          by: 'dateOfBirth',
          dateOfBirth: input.dateOfBirth,
        });
        capped = born.length >= ACCOUNT_CONTACT_DATE_LIMIT;
        accounts = born.filter(
          (account) => nameLevel(input.value, account.name, 'name') >= FIELD_THRESHOLD,
        );
        break;
      }
    }
    return { accounts: [...accounts].sort(byRegistrationNo), capped };
  }

  // The items of the accounts with their visible rows (deleted false, drive in the scope), until
  // there are more than HELPDESK_MAX_RESULTS. A role of GRANT_ROLES keeps only an account with a
  // visible row. Each read of the applications has at most HELPDESK_APPLICATION_BATCH IDs.
  private async visibleItems(
    trx: Trx,
    accounts: readonly AccountContact[],
    scope: HelpdeskScope,
  ): Promise<SearchItem[]> {
    const items: SearchItem[] = [];
    for (
      let at = 0;
      at < accounts.length && items.length <= HELPDESK_MAX_RESULTS;
      at += HELPDESK_APPLICATION_BATCH
    ) {
      const batch = accounts.slice(at, at + HELPDESK_APPLICATION_BATCH);
      const rows = await readApplicationsOfCandidates(
        trx,
        batch.map((account) => account.id),
      );
      for (const account of batch) {
        const visible = (rows.get(account.id) ?? []).filter((row) =>
          scope.drives.includes(row.driveCode),
        );
        if (visible.length === 0 && !scope.allCandidates) continue;
        items.push(itemOf(account, visible));
      }
    }
    return items;
  }

  // An HttpException goes to the caller. Each other error gives 1 log line (no value of a row and
  // no search text) and 500.
  private async guarded<T>(call: HelpdeskCall, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'helpdesk_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'helpdesk error',
      );
      throw new InternalServerErrorException();
    }
  }
}
