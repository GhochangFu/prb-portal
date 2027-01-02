// The helpdesk of the admin group (R1-25, design §11.2 item 4, §10, §14, §12.1): the search for a
// candidate, the detail of 1 candidate and the staff read link of 1 file. The read functions of
// @prb/accounts and @prb/summary read the tables (no SQL here).
// Each read is 1 withAudit with no data change (design §14 point 1): 1 audit event and 0 change
// rows. A refused read writes no event; only the refusal of a file with no clean virus scan does
// (R1-173). A database error gives 1 log line and 500 with no detail.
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
import { ConfigError } from '@prb/config';
import { requestsOf } from '@prb/contact-requests';
import { FIELD_THRESHOLD, nameLevel } from '@prb/duplicates';
import { FileStorageError, type FilesScan, type FileStore, type ScanResult } from '@prb/files';
import { CodedHttpException, LOGGER, type HttpErrorCode } from '@prb/http';
import type { ProfileView } from '@prb/profile';
import { findStaffNames, type StaffAccount, type StaffGrant } from '@prb/staff';
import {
  FIND_BY_NO_LIMIT,
  findApplicationsByNo,
  readApplicationsOfCandidates,
  readCandidateApplications,
  readDashboardDrives,
  type CandidateApplicationRow,
} from '@prb/summary';
import type { Kysely, Transaction } from 'kysely';
import type { Logger } from 'pino';
import {
  DriveConnectionsHolder,
  DriveNotFoundError,
  DriveNotReadyError,
  DriveUnavailableError,
} from '../application/drive-connections.provider.js';
import { readCurrentDrive } from '../application/drive-reader.js';
import { FileStoreHolder } from '../application/file-store.provider.js';
import { readCheckedFiles, type FileRow } from '../application/file.store.js';
import { DRIVE_CONNECTIONS, FILE_STORE } from '../application/tokens.js';
import type { AuditAction } from '../audit/request-audit.js';
import {
  candidateRequestOf,
  type CandidateRequest,
} from '../contact-request/admin/request-view.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { searchAuditValue } from './audit-value.js';
import {
  HELPDESK_DRIVE_TIMEOUT_MS,
  fileItemsOf,
  isDocument,
  type FileItem,
  type FileLabel,
} from './files-read.js';
import { maskEmail, maskMobile } from './mask.js';
import { HelpdeskProfileReader } from './profile-read.js';
import { helpdeskScope, type HelpdeskScope } from './scope.js';
import { HELPDESK_MAX_RESULTS, type SearchInput, type SearchKind } from './search-input.js';
import { HELPDESK_SCAN } from './tokens.js';

const OBJECT_TYPE = 'candidate';

// The most candidate IDs of 1 read of the applications (lead ruling: a bound on the ID list of
// readApplicationsOfCandidates). The accounts go in batches of this size, in the order of the
// registration number, until the answer has more than HELPDESK_MAX_RESULTS items.
export const HELPDESK_APPLICATION_BATCH = 100;

// The time limit of the read of the scan result (R1-173). The console waits 10 s for a link: 5 s are
// for the drive database (HELPDESK_DRIVE_TIMEOUT_MS).
export const HELPDESK_SCAN_TIMEOUT_MS = 3000;

// The code of the 409 for each scan result that gives no link (R1-173).
const SCAN_CODES: Record<Exclude<ScanResult, 'clean'>, HttpErrorCode> = {
  pending: 'file_scan_pending',
  threat: 'file_scan_threat',
  unsupported: 'file_not_scanned',
  access_denied: 'file_not_scanned',
  failed: 'file_not_scanned',
  unknown: 'file_not_scanned',
};

// The Retry-After of a 503 of the link (a drive or the store does not answer).
const RETRY_SECONDS = 30;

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
  // The staff changes of a lost contact value (R1-105), newest first: no contact value, no proof
  // reference and no reason.
  contactRequests: CandidateRequest[];
}

// The staff read link of 1 file (planner decision P9): the url is signed for the GET of the object
// and expires after READ_LINK_TTL_SECONDS (60).
export interface FileLink {
  slot: string;
  url: string;
  expiresAt: string; // ISO 8601
}

// The file of a link request (the path parameters, checked by the controller; candidateId in lower
// case).
export interface FileTarget {
  candidateId: string;
  driveCode: string;
  slot: string;
}

// The central part of a detail: what the audited transaction read.
interface CentralDetail {
  account: AccountContact;
  profile: ProfileView;
  visible: CandidateApplicationRow[];
  labels: Map<string, Map<string, FileLabel>>; // the document labels of each visible drive
  contactRequests: CandidateRequest[];
}

// The time limit of a read of a drive database passed.
class DriveTimeoutError extends Error {
  override readonly name = 'DriveTimeoutError';
}

// The time limit of the read of the scan result passed (R1-173).
class ScanTimeoutError extends Error {
  override readonly name = 'ScanTimeoutError';
}

// The work, or the error of onTimeout after ms. The timer stops when the work ends.
async function withTimeout<T>(
  work: Promise<T>,
  ms: number,
  onTimeout: () => Error = () => new DriveTimeoutError(),
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(onTimeout());
    }, ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// The items of a search (more than HELPDESK_MAX_RESULTS when there are more), and whether a read
// stopped at its limit (then more accounts can match: the answer says more, never a silent cut).
interface Found {
  items: SearchItem[];
  cut: boolean;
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
    @Inject(FILE_STORE) private readonly files: FileStoreHolder,
    @Inject(HELPDESK_SCAN) private readonly scan: FilesScan,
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
          const found =
            input.kind === 'name_dob'
              ? await this.nameItems(trx, input, scope)
              : await this.keyItems(trx, input, scope);
          return {
            kind: input.kind,
            items: found.items.slice(0, HELPDESK_MAX_RESULTS),
            more: found.cut || found.items.length > HELPDESK_MAX_RESULTS,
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
  // (scope, account, rows, profile, document labels, contact change requests) are in 1 repeatable read transaction with the
  // event: 1 snapshot. The drive databases are read after the commit (no central connection is
  // held while a drive answers late), and no error of a drive fails the request after its event.
  async candidate(call: HelpdeskCall, candidateId: string): Promise<CandidateDetail> {
    const context = call.auditOf({
      action: 'helpdesk.candidate_read',
      objectType: OBJECT_TYPE,
      objectId: candidateId,
    });
    const central = await this.guarded(call, () =>
      withAudit(
        this.runtime.db,
        context,
        async (trx): Promise<CentralDetail> => {
          const scope = helpdeskScope(await readDashboardDrives(trx), call.actor.role, call.grants);
          if (scope.drives.length === 0) throw new ForbiddenException();
          const [account] = await findAccountContacts(trx, { by: 'id', id: candidateId });
          if (account === undefined) throw new CodedHttpException(404, 'candidate_not_found');
          const visible = await visibleApplications(trx, account.id, scope.drives);
          if (visible.length === 0 && !scope.allCandidates) {
            throw new CodedHttpException(404, 'candidate_not_found');
          }
          const profile = await this.profiles.read(trx, account, call.requestId);
          const labels = new Map<string, Map<string, FileLabel>>();
          for (const row of visible) {
            if (!labels.has(row.driveCode))
              labels.set(row.driveCode, await labelsOf(trx, row.driveCode));
          }
          const requests = await requestsOf(trx, account.id);
          const names = await findStaffNames(
            trx,
            requests.map((request) => request.requestedBy),
          );
          const now = this.runtime.now();
          const contactRequests = requests.map((request) =>
            candidateRequestOf(request, names, now),
          );
          return { account, profile, visible, labels, contactRequests };
        },
        {
          isolationLevel: 'repeatable read',
          newValue: (detail: CentralDetail) => ({
            drives: detail.visible.map((row) => row.driveCode),
          }),
        },
      ),
    );
    const { account, profile, visible, labels, contactRequests } = central;
    const files = await Promise.all(
      visible.map((row) => this.checkedFilesOf(row.driveCode, account.id, call.requestId)),
    );
    return {
      candidateId: account.id,
      registrationNo: account.registrationNo,
      registeredAt: account.registeredAt.toISOString(),
      profile,
      applications: visible.map((row, index) => {
        const rows = files[index] ?? null;
        return {
          driveCode: row.driveCode,
          applicationNo: row.applicationNo,
          applicationState: row.applicationState,
          paymentState: row.paymentState,
          changedAt: row.changedAt.toISOString(),
          files: rows === null ? null : fileItemsOf(rows, labels.get(row.driveCode) ?? new Map()),
        };
      }),
      contactRequests,
    };
  }

  // The signed link of the checked file of the slot of the candidate in 1 drive (design §12.1,
  // planner decisions P7, P9). StaffGuard checks the permission of the route for the drive of the
  // path. The central reads (the drive is a ready drive of the scope, else 404 drive_not_found; the
  // account exists and has a visible application in the drive, the rule of the detail, else 404
  // file_not_found, the answer of an unknown candidate) and the read of the drive database (time
  // limit HELPDESK_DRIVE_TIMEOUT_MS; no answer: 503 drive_unavailable) come first, with no open
  // transaction (as the detail: no central connection waits for a drive). No checked file of the
  // slot: 404 file_not_found. Then 1 withAudit: the store (a bad setting or a store error: 503
  // storage_unavailable) signs the link, and the event helpdesk.file_link_issued has the drive,
  // the slot and the file ID (never the key or the link). The link goes out only after the
  // commit. With FILES_SCAN=required, the result of the virus scan comes before the link (R1-173,
  // cleanVersionOf): only a clean file gives a link. That refusal writes the event
  // helpdesk.file_link_refused; each other refused or failed request writes no event. A document is a download; each link has
  // the content type of its row.
  async fileLink(call: HelpdeskCall, target: FileTarget): Promise<FileLink> {
    const { candidateId, driveCode, slot } = target;
    const file = await this.guarded(call, async () => {
      const db = this.runtime.db;
      const scope = helpdeskScope(await readDashboardDrives(db), call.actor.role, call.grants);
      if (scope.drives.length === 0) throw new ForbiddenException();
      if (!scope.drives.includes(driveCode)) {
        throw new CodedHttpException(404, 'drive_not_found');
      }
      const [account] = await findAccountContacts(db, { by: 'id', id: candidateId });
      if (account === undefined) throw new CodedHttpException(404, 'file_not_found');
      // The visibility rule of the detail: no visible (not deleted) application in the drive
      // gives the answer of an unknown candidate.
      const visible = await visibleApplications(db, account.id, [driveCode]);
      if (visible.length === 0) throw new CodedHttpException(404, 'file_not_found');
      const rows = await this.linkFilesOf(driveCode, account.id, call.requestId);
      const found = rows.find((row) => row.slot === slot);
      if (found === undefined) throw new CodedHttpException(404, 'file_not_found');
      return found;
    });
    // With off there is no tag request, and the link and the event are as before R1-173.
    const clean =
      this.scan === 'off'
        ? undefined
        : await this.guarded(call, () => this.cleanVersionOf(call, target, file));
    const version = clean?.versionId === undefined ? {} : { versionId: clean.versionId };
    const context = call.auditOf({
      action: 'helpdesk.file_link_issued',
      objectType: OBJECT_TYPE,
      objectId: candidateId,
    });
    const issued = await this.guarded(call, () =>
      withAudit(
        this.runtime.db,
        context,
        async () => {
          const store = this.storeOf(call.requestId);
          const signed = await store
            .presignGet(
              file.objectKey,
              isDocument(file.slot)
                ? { attachment: true, contentType: file.contentType, ...version }
                : { contentType: file.contentType, ...version },
            )
            .catch((error: unknown) => {
              throw this.storageUnavailable(error, call.requestId);
            });
          return {
            fileId: file.id,
            link: { slot: file.slot, url: signed.url, expiresAt: signed.expiresAt.toISOString() },
          };
        },
        {
          newValue: (result) => ({
            driveCode,
            slot: file.slot,
            fileId: result.fileId,
            ...(clean === undefined ? {} : { scan: 'clean' }),
          }),
        },
      ),
    );
    return issued.link;
  }

  // The version of the object that the virus scan found clean (R1-173; no version ID in a bucket with
  // no versioning). Each other result, no answer in HELPDESK_SCAN_TIMEOUT_MS and each error of the
  // store give no link: 1 warn line, then 1 event helpdesk.file_link_refused with 1 word for the
  // result, then the error. The tag request has no open transaction. The value of an unknown tag is
  // in no line and no event.
  private async cleanVersionOf(
    call: HelpdeskCall,
    { candidateId, driveCode }: FileTarget,
    file: FileRow,
  ): Promise<{ versionId?: string }> {
    const store = this.storeOf(call.requestId);
    let scan: ScanResult | 'unreadable';
    try {
      const { result, ...version } = await this.scanOf(store, file.objectKey);
      if (result === 'clean') return version;
      scan = result;
      this.logger.warn(
        { event: 'helpdesk_scan_refused', scan, requestId: call.requestId },
        'helpdesk scan refused',
      );
    } catch (error) {
      if (!(error instanceof FileStorageError) && !(error instanceof ScanTimeoutError)) throw error;
      scan = 'unreadable';
      this.logger.warn(
        { event: 'helpdesk_scan_unreadable', ...errorFields(error), requestId: call.requestId },
        'helpdesk scan unreadable',
      );
    }
    await withAudit(
      this.runtime.db,
      call.auditOf({
        action: 'helpdesk.file_link_refused',
        objectType: OBJECT_TYPE,
        objectId: candidateId,
      }),
      () => Promise.resolve(),
      { newValue: () => ({ driveCode, slot: file.slot, fileId: file.id, scan }) },
    );
    if (scan === 'unreadable') {
      throw new CodedHttpException(503, 'storage_unavailable', {
        retryAfterSeconds: RETRY_SECONDS,
      });
    }
    throw new CodedHttpException(409, SCAN_CODES[scan]);
  }

  // The scan result of the object, or ScanTimeoutError; the limit also stops the request.
  private scanOf(store: FileStore, key: string): ReturnType<FileStore['scanOf']> {
    const stop = new AbortController();
    return withTimeout(store.scanOf(key, { signal: stop.signal }), HELPDESK_SCAN_TIMEOUT_MS, () => {
      stop.abort();
      return new ScanTimeoutError();
    });
  }

  // The store of the settings, or 503 storage_unavailable (a bad setting).
  private storeOf(requestId: string | null): FileStore {
    try {
      return this.files.get().store;
    } catch (error) {
      throw this.storageUnavailable(error, requestId);
    }
  }

  // A bad setting (ConfigError) or a store error (FileStorageError): 1 warn line with the error
  // name and the request ID (never a setting value, a key or a link), then 503
  // storage_unavailable. Each other error goes on as it is.
  private storageUnavailable(error: unknown, requestId: string | null): unknown {
    if (!(error instanceof ConfigError) && !(error instanceof FileStorageError)) return error;
    this.logger.warn(
      { event: 'helpdesk_storage_unavailable', errorName: error.name, requestId },
      'helpdesk storage unavailable',
    );
    return new CodedHttpException(503, 'storage_unavailable', { retryAfterSeconds: RETRY_SECONDS });
  }

  // The checked files of the candidate in the drive of a link (time limit
  // HELPDESK_DRIVE_TIMEOUT_MS). A drive that does not answer (planner decision P7): 1 warn line
  // and 503 drive_unavailable. Each other error goes on as it is (500).
  private async linkFilesOf(
    driveCode: string,
    candidateId: string,
    requestId: string | null,
  ): Promise<FileRow[]> {
    try {
      return await withTimeout(
        this.drives.get(driveCode).then((db) => readCheckedFiles(db, candidateId)),
        HELPDESK_DRIVE_TIMEOUT_MS,
      );
    } catch (error) {
      if (
        !(error instanceof DriveUnavailableError) &&
        !(error instanceof DriveNotReadyError) &&
        !(error instanceof DriveNotFoundError) &&
        !(error instanceof DriveTimeoutError)
      ) {
        throw error;
      }
      this.logger.warn(
        { event: 'helpdesk_drive_unavailable', driveCode, requestId, errorName: error.name },
        'helpdesk drive unavailable',
      );
      throw new CodedHttpException(503, 'drive_unavailable', { retryAfterSeconds: RETRY_SECONDS });
    }
  }

  // The checked files of the candidate in 1 drive (time limit HELPDESK_DRIVE_TIMEOUT_MS), or null
  // for each error: the event of the request is already committed (1 warn line with the drive
  // code, the request ID and the error name).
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

  // The items of a search by a key (not name_dob), in the order of the registration number. An
  // application number counts only in a drive of the scope (planner decision P3); a read of the
  // number with more than FIND_BY_NO_LIMIT rows was cut (gate finding: the answer says more).
  private async keyItems(
    trx: Trx,
    input: Exclude<SearchInput, { kind: 'name_dob' }>,
    scope: HelpdeskScope,
  ): Promise<Found> {
    let accounts: AccountContact[];
    let cut = false;
    switch (input.kind) {
      case 'application_no': {
        const rows = await findApplicationsByNo(trx, input.value);
        cut = rows.length > FIND_BY_NO_LIMIT;
        const ids = [
          ...new Set(
            rows
              .slice(0, FIND_BY_NO_LIMIT)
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
    }
    const sorted = [...accounts].sort(byRegistrationNo);
    return { items: await this.visibleItems(trx, sorted, scope), cut };
  }

  // The items of a search by name and date of birth (gate finding G1): each page of the accounts
  // of the date (keyset paging on the registration number, ACCOUNT_CONTACT_DATE_LIMIT rows a page),
  // the name match on each page, until there are more than HELPDESK_MAX_RESULTS items or the pages
  // end. So no account of the date is lost, and more is true only when more items exist.
  private async nameItems(
    trx: Trx,
    input: Extract<SearchInput, { kind: 'name_dob' }>,
    scope: HelpdeskScope,
  ): Promise<Found> {
    const items: SearchItem[] = [];
    let after: string | undefined;
    for (;;) {
      const page = await findAccountContacts(trx, {
        by: 'dateOfBirth',
        dateOfBirth: input.dateOfBirth,
        ...(after === undefined ? {} : { after }),
      });
      const matches = page.filter(
        (account) => nameLevel(input.value, account.name, 'name') >= FIELD_THRESHOLD,
      );
      items.push(...(await this.visibleItems(trx, matches, scope)));
      const last = page.at(-1);
      if (items.length > HELPDESK_MAX_RESULTS) break;
      if (page.length < ACCOUNT_CONTACT_DATE_LIMIT || last === undefined) break;
      after = last.registrationNo;
    }
    return { items, cut: false };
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

// The visible applications of the candidate (planner decision P2): the rows that are not deleted,
// in the drives of the list, in the order of readCandidateApplications. The detail and the link use
// this 1 rule.
async function visibleApplications(
  db: Kysely<unknown> | Trx,
  candidateId: string,
  drives: readonly string[],
): Promise<CandidateApplicationRow[]> {
  return (await readCandidateApplications(db, candidateId)).filter((row) =>
    drives.includes(row.driveCode),
  );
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
