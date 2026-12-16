// The helpdesk of the admin group (R1-25, design §11.2 item 4, §10, §14): the search for a
// candidate and the detail of 1 candidate. The read functions of @prb/accounts and @prb/summary read the tables (no SQL here).
// Each read is 1 withAudit with no data change (design §14 point 1): 1 audit event and 0 change
// rows. A refused read writes no event. A database error gives 1 log line and 500 with no detail.
// No log line has a search text or a value of a candidate. The files of the detail come from the
// drive databases (readCheckedFiles of the file store of the API, planner decision P7).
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
import { CodedHttpException, LOGGER } from '@prb/http';
import type { ProfileView } from '@prb/profile';
import type { StaffAccount, StaffGrant } from '@prb/staff';
import {
  findApplicationsByNo,
  readApplicationsOfCandidates,
  readCandidateApplications,
  readDashboardDrives,
  type CandidateApplicationRow,
} from '@prb/summary';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import {
  DriveConnectionsHolder,
  DriveNotFoundError,
  DriveNotReadyError,
  DriveUnavailableError,
} from '../application/drive-connections.provider.js';
import { readCurrentDrive } from '../application/drive-reader.js';
import { readCheckedFiles, type FileRow } from '../application/file.store.js';
import { DRIVE_CONNECTIONS } from '../application/tokens.js';
import type { AuditAction } from '../audit/request-audit.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { searchAuditValue } from './audit-value.js';
import {
  HELPDESK_DRIVE_TIMEOUT_MS,
  fileItemsOf,
  hasDocument,
  type FileItem,
  type FileLabel,
} from './files-read.js';
import { maskEmail, maskMobile } from './mask.js';
import { HelpdeskProfileReader } from './profile-read.js';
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

export interface ApplicationItem {
  driveCode: string;
  applicationNo: string | null;
  applicationState: string | null;
  paymentState: string | null;
  changedAt: string; // ISO 8601
  files: FileItem[] | null; // null: the drive database did not answer (planner decision P7)
}

export interface CandidateDetail {
  candidateId: string;
  registrationNo: string;
  registeredAt: string; // ISO 8601
  profile: ProfileView; // the view of @prb/profile, with no change
  applications: ApplicationItem[];
}

// The time limit of a read of a drive database passed.
class DriveTimeoutError extends Error {
  override readonly name = 'DriveTimeoutError';
}

// The errors of a drive database that does not answer: the detail gives "files": null.
function driveDown(error: unknown): boolean {
  return (
    error instanceof DriveUnavailableError ||
    error instanceof DriveNotReadyError ||
    error instanceof DriveNotFoundError ||
    error instanceof DriveTimeoutError
  );
}

// The work, or DriveTimeoutError after ms. The timer stops when the work ends.
async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new DriveTimeoutError());
    }, ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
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
    @Inject(HelpdeskProfileReader) private readonly profiles: HelpdeskProfileReader,
    @Inject(DRIVE_CONNECTIONS) private readonly drives: DriveConnectionsHolder,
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

  // The detail of 1 candidate (`candidateId` in lower case): the profile view, and the visible
  // applications (deleted false, drive in the scope) in the order of readCandidateApplications,
  // each with its checked files. No drive in the scope: 403. No account, or (a role of
  // GRANT_ROLES) no visible application: 404 candidate_not_found. 1 audit event
  // helpdesk.candidate_read with the drive codes of the answer. The reads of the central database
  // are in 1 repeatable read transaction: 1 snapshot for the account, the profile and the rows.
  candidate(call: HelpdeskCall, candidateId: string): Promise<CandidateDetail> {
    const context = call.auditOf({
      action: 'helpdesk.candidate_read',
      objectType: OBJECT_TYPE,
      objectId: candidateId,
    });
    return this.guarded(call, () =>
      withAudit(
        this.runtime.db,
        context,
        async (trx) => {
          const scope = helpdeskScope(await readDashboardDrives(trx), call.actor.role, call.grants);
          if (scope.drives.length === 0) throw new ForbiddenException();
          const [account] = await findAccountContacts(trx, { by: 'id', id: candidateId });
          if (account === undefined) throw new CodedHttpException(404, 'candidate_not_found');
          const visible = (await readCandidateApplications(trx, account.id)).filter((row) =>
            scope.drives.includes(row.driveCode),
          );
          if (visible.length === 0 && !scope.allCandidates) {
            throw new CodedHttpException(404, 'candidate_not_found');
          }
          const profile = await this.profiles.read(trx, account, call.requestId);
          const applications = await this.applicationsOf(trx, account.id, visible, call.requestId);
          return {
            candidateId: account.id,
            registrationNo: account.registrationNo,
            registeredAt: account.registeredAt.toISOString(),
            profile,
            applications,
          };
        },
        {
          isolationLevel: 'repeatable read',
          newValue: (detail: CandidateDetail) => ({
            drives: detail.applications.map((application) => application.driveCode),
          }),
        },
      ),
    );
  }

  // The items of the visible rows. The drive databases are read at the same time, each with the
  // time limit HELPDESK_DRIVE_TIMEOUT_MS; then the labels of the documents (central, in trx).
  private async applicationsOf(
    trx: Trx,
    candidateId: string,
    visible: readonly CandidateApplicationRow[],
    requestId: string | null,
  ): Promise<ApplicationItem[]> {
    const files = await Promise.all(
      visible.map((row) => this.checkedFilesOf(row.driveCode, candidateId, requestId)),
    );
    const items: ApplicationItem[] = [];
    for (const [index, row] of visible.entries()) {
      const rows = files[index] ?? null;
      const labels = rows !== null && hasDocument(rows) ? await labelsOf(trx, row.driveCode) : null;
      items.push({
        driveCode: row.driveCode,
        applicationNo: row.applicationNo,
        applicationState: row.applicationState,
        paymentState: row.paymentState,
        changedAt: row.changedAt.toISOString(),
        files: rows === null ? null : fileItemsOf(rows, labels ?? new Map()),
      });
    }
    return items;
  }

  // The checked files of the candidate in 1 drive, or null when the drive database does not answer
  // (1 warn line with the drive code, the request ID and the error name).
  private async checkedFilesOf(
    driveCode: string,
    candidateId: string,
    requestId: string | null,
  ): Promise<FileRow[] | null> {
    try {
      return await withTimeout(
        this.drives.get(driveCode).then((db) => readCheckedFiles(db, candidateId)),
        HELPDESK_DRIVE_TIMEOUT_MS,
      );
    } catch (error) {
      if (!driveDown(error)) throw error;
      this.logger.warn(
        {
          event: 'helpdesk_drive_unavailable',
          driveCode,
          requestId,
          errorName: error instanceof Error ? error.name : 'Error',
        },
        'helpdesk drive unavailable',
      );
      return null;
    }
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

// The labels of the documents of the published configuration of the drive (planner decision P8).
// No published configuration: no label.
async function labelsOf(trx: Trx, driveCode: string): Promise<Map<string, FileLabel>> {
  const drive = await readCurrentDrive(trx, driveCode);
  const labels = new Map<string, FileLabel>();
  if (!drive.ok) return labels;
  for (const document of drive.rules.documents) {
    labels.set(document.id, { en: document.label.en, bn: document.label.bn });
  }
  return labels;
}
