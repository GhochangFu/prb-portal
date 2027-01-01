// The configuration publish of the admin group (R1-29, design §8.3, §8.4, §10, §14, §16): the drive
// list of the console, the versions of a drive with their publish states, 1 version with the result
// of its stored test candidates, the readable compare of 2 versions, the state changes prepare,
// approve, refuse and publish, and the re-check list of a corrigendum with the decision of a PRB
// admin. The publish store reads and changes the tables (no SQL here); the staff names come from
// findStaffById of @prb/staff (planner decision P5). Each read is 1 withAudit with no data change
// (design §14 point 1): 1 audit event and 0 change rows. Each state change is 1 withAudit with the
// isolation read committed (the store takes the lock of the drive): the change and 1 audit event.
// A refusal throws in the callback, so it writes no event. A drive code that does not have the
// form of a drive code gives 404 with no query and no audit context. A database error gives 1 log
// line and 500 with no detail. The service reads the application port (the re-check of a
// corrigendum) only outside a transaction, so a slow port holds no lock and no connection; the
// store compares the result of the port with the rows again under the lock.
import { createHash } from 'node:crypto';
import {
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Optional,
} from '@nestjs/common';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import {
  approveRecheck,
  approveVersion,
  collectLate,
  compareVersions,
  draftWritersOf,
  labelsOf,
  listDriveStates,
  listVersions,
  planPublish,
  prepareVersion,
  publishFirst,
  readRecheck,
  readMarker,
  readOpenMarks,
  readRecheckRun,
  recheckWorks,
  readVersionConfig,
  readVersionFile,
  recheckApproverRefusal,
  refuseRecheck,
  refuseVersion,
  withdrawVersion,
  runTestCandidates,
  seatMatrixView,
  versionOrigin,
  type ApplicationSource,
  type CentralTables,
  type Db,
  type DriveStateEntry,
  type Outcome,
  type PublishPlan,
  type PublishState,
  type LateRun,
  type OpenRecheckMarks,
  type RecheckFailure,
  type Refusal,
  type Trx,
  type VersionEntry,
  type VersionFileName,
  type VersionKey,
} from '@prb/drive-config/publish';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import { CodedHttpException, LOGGER } from '@prb/http';
import {
  PERMISSIONS,
  activeSuperAdmins,
  allows,
  findStaffById,
  type StaffAccount,
  type StaffGrant,
} from '@prb/staff';
import type { Response } from 'express';
import type { Kysely, Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { APPLICATION_SOURCE } from './application-source.js';
import {
  versionNumber,
  type CompareBody,
  type DriveItem,
  type DrivesBody,
  type Names,
  type Person,
  type PublishStateBody,
  type RecheckBody,
  type RecheckRunBody,
  type RecheckSummary,
  type StateBody,
  type VersionBody,
  type VersionDecision,
  type VersionItem,
  type VersionListBody,
} from './drive-publish.dto.js';
import { RecheckRunner, recheckFailure } from './recheck-runner.js';
import { RECHECK_SOURCE } from './tokens.js';

// The tables of the store as a type that $extendTables of Kysely takes (an index signature).
type Tables = { [K in keyof CentralTables]: CentralTables[K] };

const PERMISSION = 'config.read';
// The most code points of a reason (the audit log and the publish row have the same limit).
const MAX_REASON = 1000;
// The roles that have config.read (planner decision P6: route 1 has no drive in the path).
const READ_ROLES: readonly string[] = PERMISSIONS[PERMISSION].roles;
// The most entries of each list of the re-check answer (route 9, planner decision P9).
const RECHECK_LIST_LIMIT = 1000;
// The page of a re-check list waits this time for the applications now (R1-92).
const CHANGED_SINCE_MS = 3_000;

// The files of a recorded version that can go out (R1-108): a closed list.
const FILE_NAMES: readonly string[] = [
  'config',
  'candidates',
  'open-points',
] satisfies VersionFileName[];

function isFileName(name: string): name is VersionFileName {
  return FILE_NAMES.includes(name);
}

function fileNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'file_not_found');
}

// The plan of the publish of a version after a published version.
type CorrigendumPlan = Extract<PublishPlan, { kind: 'corrigendum' | 'renew' }>;

export interface PublishCall {
  actor: StaffAccount;
  grants: readonly StaffGrant[];
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

// The HTTP status of each refusal of the store (the API contract of the plan).
const STATUS: Record<Refusal['code'], number> = {
  drive_not_found: 404,
  version_not_found: 404,
  recheck_not_found: 404,
  approver_is_preparer: 403,
  approver_changed_draft: 403,
  approver_took_part: 403,
  invalid_state: 409,
  version_in_progress: 409,
  version_not_newer: 409,
  drive_not_ready: 409,
  version_unreadable: 409,
  content_changed: 409,
  recheck_stale: 409,
  recheck_running: 409,
  same_version: 422,
  test_candidates_missing: 422,
  test_candidates_failed: 422,
  legacy_layout_overflow: 422,
};

// The HTTP error of a refusal code of the store (also for the export of R1-55).
export function coded(code: Refusal['code']): CodedHttpException {
  return new CodedHttpException(STATUS[code], code);
}

function driveNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'drive_not_found');
}

// 404 drive_not_found before any query when the text is not a drive code.
export function checkDriveCode(driveCode: string): void {
  if (!DRIVE_CODE_PATTERN.test(driveCode)) throw driveNotFound();
}

// An optional reason: null when there is none, when it is empty or when it has only white space;
// 422 reason_too_long above 1000 code points. Other text is kept with no trim and no normalization.
function optionalReason(reason: string | undefined): string | null {
  if (reason === undefined) return null;
  if (Array.from(reason).length > MAX_REASON) {
    throw new CodedHttpException(422, 'reason_too_long');
  }
  return reason.trim() === '' ? null : reason;
}

// The reason of a route that needs one: no reason, an empty reason or only white space gives 422
// reason_required.
export function requiredReason(reason: string | undefined): string {
  const text = optionalReason(reason);
  if (text === null) throw new CodedHttpException(422, 'reason_required');
  return text;
}

// The audit object of a version.
function objectOf(driveCode: string, version: number): { objectType: string; objectId: string } {
  return { objectType: 'drive_config', objectId: `${driveCode}/${String(version)}` };
}

function invalidState(state: PublishState): CodedHttpException {
  return new CodedHttpException(409, 'invalid_state', { details: { state } });
}

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function driveItem(entry: DriveStateEntry): DriveItem {
  return {
    driveCode: entry.driveCode,
    driveState: entry.driveState,
    names: entry.names === null ? null : { en: entry.names.en, bn: entry.names.bn },
    publishedVersion: entry.publishedVersion,
    inProgress:
      entry.inProgress === null
        ? null
        : { version: entry.inProgress.version, state: entry.inProgress.state },
    latestVersion: entry.latestVersion,
  };
}

// The counts of the late applications for the audit event. No application number.
function lateCounts(run: LateRun): {
  applications: number;
  notEligible: number;
  feeChanged: number;
  undecided: number;
  cancelled: number;
} {
  const notEligible = run.entries.filter((entry) => entry.kind === 'not_eligible').length;
  return {
    applications: run.changed.length,
    notEligible,
    feeChanged: run.entries.length - notEligible,
    undecided: run.undecided,
    cancelled: run.cancelled,
  };
}

@Injectable()
export class DrivePublishService {
  // The port to the applications (the re-check of a corrigendum).
  readonly source: ApplicationSource;
  // The pool of the runtime with the types of the tables of the store (the write functions).
  private readonly central: Kysely<CentralTables>;
  // The reads of changedSince now, by drive and version: page loads at the same time share 1 read.
  private readonly changedReads = new Map<string, Promise<number | null>>();

  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(RecheckRunner) private readonly runner: RecheckRunner,
    @Inject(RECHECK_SOURCE) drives: ApplicationSource,
    @Optional() @Inject(APPLICATION_SOURCE) test?: ApplicationSource,
  ) {
    this.source = test ?? drives;
    this.central = runtime.db.$extendTables<Tables>();
  }

  // Route 1: the drives that config.read allows for the caller, in the order of the drive code. A
  // role with no config.read: 403 and no audit event. 1 audit event drive_config.drives_read.
  drives(call: PublishCall): Promise<DrivesBody> {
    const { role } = call.actor;
    if (!READ_ROLES.includes(role)) throw new ForbiddenException();
    return this.guarded(call, null, null, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({ action: 'drive_config.drives_read', objectType: 'drive' }),
        async (trx) => {
          const entries = await listDriveStates(trx);
          return {
            drives: entries
              .filter((entry) =>
                allows(role, call.grants, PERMISSION, {
                  kind: 'drive',
                  driveCode: entry.driveCode,
                }),
              )
              .map(driveItem),
          };
        },
      ),
    );
  }

  // Route 2: the versions of 1 drive, highest version first. 1 audit event
  // drive_config.versions_read.
  versions(call: PublishCall, driveCode: string): Promise<VersionListBody> {
    checkDriveCode(driveCode);
    return this.guarded(call, driveCode, null, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'drive_config.versions_read',
          objectType: 'drive',
          objectId: driveCode,
        }),
        (trx) => this.versionList(trx, call, driveCode, null),
      ),
    );
  }

  // Route 3: 1 version with the result of its stored test candidates, its newest re-check list in
  // short (null when the version has no re-check list), the decision that the caller can make and the
  // source of its draft (R1-108), the labels of the fields and the
  // documents of its configuration (empty maps when the content cannot be loaded) and its seat
  // matrix (R1-11; null when it has none or the content cannot be loaded). 1 audit event
  // drive_config.version_read.
  version(call: PublishCall, driveCode: string, versionText: string): Promise<VersionBody> {
    checkDriveCode(driveCode);
    const version = versionNumber(versionText);
    return this.guarded(call, driveCode, version, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'drive_config.version_read',
          objectType: 'drive_config',
          objectId: `${driveCode}/${String(version)}`,
        }),
        async (trx) => {
          const list = await this.versionList(trx, call, driveCode, version);
          const item = list.versions.find((entry) => entry.version === version);
          if (item === undefined) throw coded('version_not_found');
          const testCandidates = await runTestCandidates(trx, driveCode, version);
          const recheck = await this.recheckSummary(trx, call, driveCode, version);
          const recheckRun = await this.recheckRun(trx, driveCode, version);
          const key = { driveCode, version, contentHash: item.contentHash };
          const decision = await this.decisionOf(trx, call, item, key);
          const origin = await versionOrigin(trx, key);
          const config = await readVersionConfig(trx, driveCode, version);
          return {
            driveCode,
            names: list.names,
            publishedVersion: list.publishedVersion,
            ...item,
            testCandidates,
            recheck,
            recheckRun,
            decision,
            origin,
            labels: config.ok ? labelsOf(config.config) : { fields: {}, documents: {} },
            seatMatrix: config.ok ? seatMatrixView(config.config) : null,
          };
        },
      ),
    );
  }

  // Route 4: the readable changes from version `from` to version `to`. 1 audit event
  // drive_config.compared.
  compare(
    call: PublishCall,
    driveCode: string,
    query: { from?: string; to?: string },
  ): Promise<CompareBody> {
    checkDriveCode(driveCode);
    const from = versionNumber(query.from);
    const to = versionNumber(query.to);
    return this.guarded(call, driveCode, null, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'drive_config.compared',
          objectType: 'drive_config',
          objectId: `${driveCode}/${String(from)}..${String(to)}`,
        }),
        async (trx) => {
          const result = await compareVersions(trx, driveCode, from, to);
          if (!result.ok) throw this.refused(call, result, driveCode, null);
          return { driveCode, from, to, identical: result.identical, sections: result.sections };
        },
      ),
    );
  }

  // Route 5: a super admin prepares a recorded version (or a refused version again). The old state
  // goes into the audit event: the service reads it before the transaction, and the store gives it
  // again under the lock of the drive; a difference gives 409 invalid_state.
  prepare(
    call: PublishCall,
    driveCode: string,
    versionText: string,
    body: { reason?: string | undefined },
  ): Promise<StateBody> {
    checkDriveCode(driveCode);
    const version = versionNumber(versionText);
    const reason = optionalReason(body.reason);
    return this.guarded(call, driveCode, version, async () => {
      const list = await listVersions(this.central, driveCode);
      if (!list.ok) throw this.refused(call, list, driveCode, version);
      const before = list.versions.find((entry) => entry.version === version)?.state ?? 'recorded';
      await this.change(
        call,
        driveCode,
        version,
        { action: 'drive_config.prepared', oldValue: { state: before }, reason },
        async (trx) => {
          const result = await prepareVersion(trx, {
            driveCode,
            version,
            actorId: call.actor.id,
            now: this.runtime.now(),
          });
          return result.ok && result.from !== before
            ? { ok: false, code: 'invalid_state', state: result.from }
            : result;
        },
        (result) => ({ state: 'prepared', contentHash: result.contentHash }),
      );
      return { driveCode, version, state: 'prepared' };
    });
  }

  // Route 6: a second super admin approves the content with the hash of the body (the content that
  // the approver saw). The stored test candidates must pass.
  approve(
    call: PublishCall,
    driveCode: string,
    versionText: string,
    body: { contentHash: string; reason?: string | undefined },
  ): Promise<StateBody> {
    checkDriveCode(driveCode);
    const version = versionNumber(versionText);
    const reason = optionalReason(body.reason);
    const { contentHash } = body;
    return this.guarded(call, driveCode, version, async () => {
      await this.change(
        call,
        driveCode,
        version,
        {
          action: 'drive_config.approved',
          oldValue: { state: 'prepared' },
          newValue: { state: 'approved', contentHash },
          reason,
        },
        (trx) =>
          approveVersion(trx, {
            driveCode,
            version,
            actorId: call.actor.id,
            contentHash,
            now: this.runtime.now(),
          }),
      );
      return { driveCode, version, state: 'approved' };
    });
  }

  // Route 7: a second super admin refuses a prepared version with a reason.
  refuse(
    call: PublishCall,
    driveCode: string,
    versionText: string,
    body: { reason?: string | undefined },
  ): Promise<StateBody> {
    checkDriveCode(driveCode);
    const version = versionNumber(versionText);
    const reason = requiredReason(body.reason);
    return this.guarded(call, driveCode, version, async () => {
      await this.change(
        call,
        driveCode,
        version,
        {
          action: 'drive_config.refused',
          oldValue: { state: 'prepared' },
          newValue: { state: 'refused' },
          reason,
          reasonRequired: true,
        },
        (trx) =>
          refuseVersion(trx, {
            driveCode,
            version,
            actorId: call.actor.id,
            reason,
            now: this.runtime.now(),
          }),
      );
      return { driveCode, version, state: 'refused' };
    });
  }

  // Route 13 (R1-56): a super admin withdraws an approved version with a reason (1 person is
  // enough). The version goes to withdrawn; it is no longer in progress, and it needs a new prepare
  // and a new approval of a second person. The published version does not change.
  withdraw(
    call: PublishCall,
    driveCode: string,
    versionText: string,
    body: { reason?: string | undefined },
  ): Promise<StateBody> {
    checkDriveCode(driveCode);
    const version = versionNumber(versionText);
    const reason = requiredReason(body.reason);
    return this.guarded(call, driveCode, version, async () => {
      await this.change(
        call,
        driveCode,
        version,
        {
          action: 'drive_config.withdrawn',
          oldValue: { state: 'approved' },
          newValue: { state: 'withdrawn' },
          reason,
          reasonRequired: true,
        },
        (trx) =>
          withdrawVersion(trx, {
            driveCode,
            version,
            actorId: call.actor.id,
            reason,
            now: this.runtime.now(),
          }),
      );
      return { driveCode, version, state: 'withdrawn' };
    });
  }

  // Route 8: a super admin publishes an approved version. The first version of a drive is live at
  // once. A version after a published version (a corrigendum) needs the re-check of the
  // applications: a run that goes on after the answer when it needs more than some seconds (R1-92,
  // RecheckRunner). At its end the version goes to awaiting_recheck. The published version does not
  // change until a PRB admin approves the list. A version in awaiting_recheck gets a new list only
  // when the marker of the port changed (planner decision P1), else 409 invalid_state.
  publish(
    call: PublishCall,
    driveCode: string,
    versionText: string,
    body: { reason?: string | undefined },
  ): Promise<PublishStateBody> {
    checkDriveCode(driveCode);
    const version = versionNumber(versionText);
    const reason = optionalReason(body.reason);
    return this.guarded(call, driveCode, version, async (): Promise<PublishStateBody> => {
      const plan = await planPublish(this.central, { driveCode, version });
      if (!plan.ok) throw this.refused(call, plan, driveCode, version);
      if (plan.kind !== 'first') {
        return this.publishCorrigendum(call, driveCode, version, reason, plan);
      }
      await this.change(
        call,
        driveCode,
        version,
        {
          action: 'drive_config.published',
          oldValue: { state: 'approved', publishedVersion: null },
          newValue: { state: 'published', publishedVersion: version },
          reason,
        },
        (trx) =>
          publishFirst(trx, {
            driveCode,
            version,
            actorId: call.actor.id,
            now: this.runtime.now(),
          }),
      );
      return { driveCode, version, state: 'published' };
    });
  }

  // Route 9: the newest re-check list of a version, with at most 1000 entries in each list. 1 audit
  // event drive_config.recheck_read.
  recheck(call: PublishCall, driveCode: string, versionText: string): Promise<RecheckBody> {
    checkDriveCode(driveCode);
    const version = versionNumber(versionText);
    return this.guarded(call, driveCode, version, async (): Promise<RecheckBody> => {
      const view = await withAudit(
        this.runtime.db,
        call.auditOf({ action: 'drive_config.recheck_read', ...objectOf(driveCode, version) }),
        async (trx) => {
          const found = await readRecheck(trx, driveCode, version, RECHECK_LIST_LIMIT);
          if (!found.ok) throw this.refused(call, found, driveCode, version);
          return found;
        },
      );
      return {
        driveCode,
        recheckId: view.id,
        fromVersion: view.fromVersion,
        toVersion: view.toVersion,
        state: view.state,
        madeAt: view.madeAt.toISOString(),
        checked: view.checked,
        notEligibleCount: view.notEligibleCount,
        feeChangedCount: view.feeChangedCount,
        otherVersionCount: view.otherVersionCount,
        total: view.total,
        cancelled: view.cancelled,
        undecided: view.undecided,
        late: view.late,
        // After the transaction: the drive database can be slow.
        changedSince:
          view.total === null ? null : await this.changedSince(driveCode, version, view.marker.sum),
        notEligible: view.notEligible,
        feeChanges: view.feeChanges,
      };
    });
  }

  // Route 10: a PRB admin approves the re-check list: the version is live and the version before it
  // is superseded. The service reads the marker of the port again (outside the transaction); a
  // different marker changes nothing (409 recheck_stale, planner decision P1). With includeLate
  // (R1-92), the service checks the applications that changed after the list, and they go into the
  // list with the approval; too many or too slow: 409 recheck_too_many_late. A list from before
  // R1-92 has no marks, so it always needs an equal marker. The published version
  // goes into the audit event: the service reads it before the transaction, and the store gives the
  // version of the list again under the lock; a difference gives 409 invalid_state. A drive that is
  // not ready gives 409 drive_not_ready before the port is read. A person who wrote the draft of the
  // version, prepared, approved or published it gets 403 before both (R1-108, owner answers Q1 and
  // Q9); the store checks the person again under the lock.
  recheckApprove(
    call: PublishCall,
    driveCode: string,
    versionText: string,
    body: {
      reason?: string | undefined;
      includeLate?: boolean | undefined;
      recheckId?: string | undefined;
    },
  ): Promise<StateBody> {
    checkDriveCode(driveCode);
    const version = versionNumber(versionText);
    const reason = optionalReason(body.reason);
    return this.guarded(call, driveCode, version, async (): Promise<StateBody> => {
      const list = await listVersions(this.central, driveCode);
      if (!list.ok) throw this.refused(call, list, driveCode, version);
      const entry = list.versions.find((item) => item.version === version);
      if (entry === undefined) throw coded('version_not_found');
      if (entry.state !== 'awaiting_recheck') throw invalidState(entry.state);
      const refusal = await recheckApproverRefusal(this.central, driveCode, entry, call.actor.id);
      if (refusal !== null) throw coded(refusal);
      // A drive that is not ready: 409 before the port, so no page of the applications is read.
      // Only this refusal of the plan counts here; the store checks the drive again under the lock.
      const plan = await planPublish(this.central, { driveCode, version });
      if (!plan.ok && plan.code === 'drive_not_ready') throw coded('drive_not_ready');
      const from = list.publishedVersion;
      const late =
        body.includeLate === true ? await this.lateOf(call, driveCode, version, plan) : null;
      const check =
        late === null
          ? {
              marker: await this.fromPort(call, driveCode, version, () =>
                readMarker(this.source, driveCode, version, this.runner.settings.lateMs),
              ),
            }
          : { late };
      await this.change(
        call,
        driveCode,
        version,
        {
          action: 'drive_config.recheck_approved',
          oldValue: { state: 'awaiting_recheck', publishedVersion: from },
          newValue: {
            state: 'published',
            publishedVersion: version,
            ...(late === null ? {} : { late: lateCounts(late.run) }),
          },
          reason,
        },
        async (trx) => {
          const result = await approveRecheck(trx, {
            driveCode,
            version,
            actorId: call.actor.id,
            reason,
            now: this.runtime.now(),
            seen: body.recheckId,
            ...check,
          });
          return result.ok && result.fromVersion !== from
            ? { ok: false, code: 'invalid_state', state: 'awaiting_recheck' }
            : result;
        },
      );
      return { driveCode, version, state: 'published' };
    });
  }

  // Route 11: a PRB admin refuses the re-check list with a reason. The published version stays.
  recheckRefuse(
    call: PublishCall,
    driveCode: string,
    versionText: string,
    body: { reason?: string | undefined },
  ): Promise<StateBody> {
    checkDriveCode(driveCode);
    const version = versionNumber(versionText);
    const reason = requiredReason(body.reason);
    return this.guarded(call, driveCode, version, async (): Promise<StateBody> => {
      await this.change(
        call,
        driveCode,
        version,
        {
          action: 'drive_config.recheck_refused',
          oldValue: { state: 'awaiting_recheck' },
          newValue: { state: 'recheck_refused' },
          reason,
          reasonRequired: true,
        },
        (trx) =>
          refuseRecheck(trx, {
            driveCode,
            version,
            actorId: call.actor.id,
            reason,
            now: this.runtime.now(),
          }),
      );
      return { driveCode, version, state: 'recheck_refused' };
    });
  }

  // Route 14 (R1-108, owner answer Q3 (a)): 1 file of a recorded version, for git. A name outside the
  // closed list, or a version with no such file: 404 file_not_found. 1 audit event
  // drive_config.file_downloaded, which is committed before the first byte goes out.
  async file(
    call: PublishCall,
    driveCode: string,
    versionText: string,
    name: string,
    res: Response,
  ): Promise<void> {
    checkDriveCode(driveCode);
    const version = versionNumber(versionText);
    if (!isFileName(name)) throw fileNotFound();
    const { fileName, bytes } = await this.guarded(call, driveCode, version, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'drive_config.file_downloaded',
          ...objectOf(driveCode, version),
        }),
        async (trx) => {
          const file = await readVersionFile(trx, { driveCode, version, name });
          if (file !== undefined) return file;
          const list = await listVersions(trx, driveCode);
          if (!list.ok) throw this.refused(call, list, driveCode, version);
          throw list.versions.some((entry) => entry.version === version)
            ? fileNotFound()
            : coded('version_not_found');
        },
        {
          newValue: (file) => ({
            name,
            sha256: createHash('sha256').update(file.bytes).digest('hex'),
          }),
        },
      ),
    );
    res.status(200);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', bytes.byteLength);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(bytes);
  }

  // The publish of a corrigendum, after the plan: the marker of the port, then the run. The store
  // checks the plan that the service saw again under the lock, at the start and at the end.
  private async publishCorrigendum(
    call: PublishCall,
    driveCode: string,
    version: number,
    reason: string | null,
    plan: CorrigendumPlan,
  ): Promise<PublishStateBody> {
    const { deadMs, waitMs } = this.runner.settings;
    const until = Date.now() + waitMs;
    // No read of the applications while a run of the drive works.
    if (await recheckWorks(this.central, driveCode, deadMs)) throw coded('recheck_running');
    // The context of the request now: the run can be longer than the request.
    const audit = call.auditOf({
      action: 'drive_config.published',
      reason,
      ...objectOf(driveCode, version),
    });
    const marker = await this.fromPort(call, driveCode, version, () =>
      readMarker(this.source, driveCode, version),
    );
    const result = await this.runner.run({
      driveCode,
      version,
      plan,
      marker,
      source: this.source,
      actorId: call.actor.id,
      audit,
      until,
    });
    if (result === null) {
      const state = plan.kind === 'renew' ? 'awaiting_recheck' : 'approved';
      return { driveCode, version, state, recheckRunning: true };
    }
    if (result.ok) return { driveCode, version, state: result.state, recheck: result.recheck };
    if ('refusal' in result) throw this.refused(call, result.refusal, driveCode, version);
    throw this.unavailable(result.failure);
  }

  // The applications that changed after the open list, checked with no transaction. null: the list
  // has no marks (from before R1-92), or the plan has no open list any more (the store refuses).
  private async lateOf(
    call: PublishCall,
    driveCode: string,
    version: number,
    plan: Awaited<ReturnType<typeof planPublish>>,
  ): Promise<{ open: OpenRecheckMarks; run: LateRun } | null> {
    if (!plan.ok) throw this.refused(call, plan, driveCode, version);
    if (plan.kind !== 'renew') return null;
    const open = await readOpenMarks(this.central, driveCode, version);
    if (open === null) return null;
    const { lateLimit, lateMs } = this.runner.settings;
    const run = await this.fromPort(call, driveCode, version, () =>
      collectLate(this.source, {
        driveCode,
        oldConfig: plan.oldConfig,
        newConfig: plan.newConfig,
        configOf: (older) => this.runner.configOf(driveCode, older),
        stored: open.marks,
        limit: lateLimit,
        until: Date.now() + lateMs,
      }),
    );
    if (run === 'too_many') throw new CodedHttpException(409, 'recheck_too_many_late');
    return { open, run };
  }

  // The applications that were submitted, edited or cancelled under an older version after the list
  // (R1-92). null: the drive database gives no answer in time; the list still shows.
  private async changedSince(
    driveCode: string,
    version: number,
    sum: number,
  ): Promise<number | null> {
    const key = `${driveCode}/${String(version)}`;
    let read = this.changedReads.get(key);
    if (read === undefined) {
      // The database ends the query at the limit, so a slow read does not hold a connection.
      read = readMarker(this.source, driveCode, version, CHANGED_SINCE_MS)
        .then(
          (marker) => marker.sum,
          () => null,
        )
        .finally(() => this.changedReads.delete(key));
      this.changedReads.set(key, read);
    }
    let timer: NodeJS.Timeout | undefined;
    const end = new Promise<null>((resolve) => {
      timer = setTimeout(resolve, CHANGED_SINCE_MS, null);
    });
    try {
      const now = await Promise.race([read, end]);
      return now === null ? null : now - sum;
    } finally {
      clearTimeout(timer);
    }
  }

  // Runs a read of the application port. A failure gives 1 log line, with no text of the error and
  // no value of an application.
  private async fromPort<T>(
    call: PublishCall,
    driveCode: string,
    version: number,
    run: () => Promise<T>,
  ): Promise<T> {
    try {
      return await run();
    } catch (error) {
      const { requestId } = call;
      throw this.unavailable(recheckFailure(this.logger, { driveCode, version, requestId }, error));
    }
  }

  // The answer of a re-check with no list: 503, and 500 for a fault of the portal.
  private unavailable(failure: RecheckFailure): HttpException {
    return failure === 'internal'
      ? new InternalServerErrorException()
      : new CodedHttpException(503, 'recheck_unavailable');
  }

  // The newest run of a version when it works or failed (R1-92), else null.
  private async recheckRun(
    db: Transaction<unknown>,
    driveCode: string,
    version: number,
  ): Promise<RecheckRunBody | null> {
    const run = await readRecheckRun(db, driveCode, version, this.runner.settings.deadMs);
    return run === null ? null : { ...run, startedAt: run.startedAt.toISOString() };
  }

  // The newest re-check list of a version in short, or null when the version has none.
  private async recheckSummary(
    db: Transaction<unknown>,
    call: PublishCall,
    driveCode: string,
    version: number,
  ): Promise<RecheckSummary | null> {
    const view = await readRecheck(db, driveCode, version, 0);
    if (!view.ok) {
      if (view.code === 'recheck_not_found') return null;
      throw this.refused(call, view, driveCode, version);
    }
    return {
      state: view.state,
      madeAt: view.madeAt.toISOString(),
      checked: view.checked,
      notEligible: view.notEligibleCount,
      feeChanged: view.feeChangedCount,
      otherVersion: view.otherVersionCount,
      total: view.total,
      cancelled: view.cancelled,
      undecided: view.undecided,
      late: view.late,
    };
  }

  // Why the caller cannot decide on a prepared version, and whether an active super admin is left who
  // can (R1-108, owner answer Q1 (a)). null: the version is not prepared.
  private async decisionOf(
    db: Transaction<unknown>,
    call: PublishCall,
    item: VersionItem,
    key: VersionKey,
  ): Promise<VersionDecision | null> {
    if (item.state !== 'prepared') return null;
    const writers = await draftWritersOf(db, key);
    const preparer = item.preparedBy?.id;
    const mine = (id: string): VersionDecision['mine'] => {
      if (id === preparer) return 'preparer';
      return writers.has(id) ? 'writer' : null;
    };
    const admins = await activeSuperAdmins(db);
    return {
      mine: mine(call.actor.id),
      anySuperAdminLeft: admins.some((admin) => mine(admin.id) === null),
    };
  }

  // 1 state change of a version: the store function and 1 audit event in 1 transaction with the
  // isolation read committed. A refusal of the store throws in the callback (no audit event).
  // newValue: the new value of the audit event from the result of the store (else the new value of
  // the action).
  private change<T>(
    call: PublishCall,
    driveCode: string,
    version: number,
    action: Pick<AuditAction, 'action' | 'oldValue' | 'newValue' | 'reason' | 'reasonRequired'>,
    run: (trx: Trx) => Promise<Outcome<T>>,
    newValue?: (result: T) => unknown,
  ): Promise<T> {
    return withAudit(
      this.central,
      call.auditOf({ ...action, ...objectOf(driveCode, version) }),
      async (trx): Promise<T> => {
        const result = await run(trx);
        if (!result.ok) throw this.refused(call, result, driveCode, version);
        return result;
      },
      { isolationLevel: 'read committed', ...(newValue === undefined ? {} : { newValue }) },
    );
  }

  // The version list of a drive with the staff names. `version`: the version of route 3 (for the
  // log line of a refusal), else null.
  private async versionList(
    db: Transaction<unknown>,
    call: PublishCall,
    driveCode: string,
    version: number | null,
  ): Promise<VersionListBody> {
    const result = await listVersions(db, driveCode);
    if (!result.ok) throw this.refused(call, result, driveCode, version);
    const { publishedVersion, versions } = result;
    const ids = new Set<string>();
    for (const entry of versions) {
      for (const id of [entry.preparedBy, entry.decidedBy, entry.publishedBy, entry.withdrawnBy]) {
        if (id !== null) ids.add(id);
      }
    }
    const names = new Map<string, string>();
    for (const id of ids) names.set(id, (await findStaffById(db, id))?.name ?? '');
    const person = (id: string | null): Person | null =>
      id === null ? null : { id, name: names.get(id) ?? '' };
    const item = (entry: VersionEntry): VersionItem => ({
      version: entry.version,
      state: entry.state,
      contentHash: entry.contentHash,
      recordedAt: entry.recordedAt.toISOString(),
      preparedBy: person(entry.preparedBy),
      preparedAt: iso(entry.preparedAt),
      decidedBy: person(entry.decidedBy),
      decidedAt: iso(entry.decidedAt),
      refusalReason: entry.refusalReason,
      publishedBy: person(entry.publishedBy),
      publishedAt: iso(entry.publishedAt),
      liveAt: iso(entry.liveAt),
      withdrawnBy: person(entry.withdrawnBy),
      withdrawnAt: iso(entry.withdrawnAt),
      withdrawalReason: entry.withdrawalReason,
    });
    return {
      driveCode,
      names: await this.namesOf(db, driveCode, publishedVersion, versions),
      publishedVersion,
      versions: versions.map(item),
    };
  }

  // The names of a drive: from the published version, else from the highest readable version,
  // else null.
  private async namesOf(
    db: Db,
    driveCode: string,
    publishedVersion: number | null,
    versions: readonly VersionEntry[],
  ): Promise<Names | null> {
    const order = [
      ...(publishedVersion === null ? [] : [publishedVersion]),
      ...versions.map((entry) => entry.version).filter((version) => version !== publishedVersion),
    ];
    for (const version of order) {
      const read = await readVersionConfig(db, driveCode, version);
      if (read.ok) {
        const { en, bn } = read.config.facts.names;
        return { en, bn };
      }
    }
    return null;
  }

  // The HTTP error of a refusal of the store. version_unreadable also gives 1 log line with the
  // kind of the problem (never a part of the content).
  private refused(
    call: PublishCall,
    refusal: Refusal,
    driveCode: string,
    version: number | null,
  ): CodedHttpException {
    switch (refusal.code) {
      case 'invalid_state':
        return invalidState(refusal.state);
      case 'version_in_progress':
        return new CodedHttpException(409, 'version_in_progress', {
          details: { version: refusal.version },
        });
      case 'version_unreadable':
        if ('detail' in refusal) {
          this.logger.error(
            {
              event: 'drive_config_unreadable',
              driveCode,
              version,
              code: refusal.detail,
              requestId: call.requestId,
            },
            'drive configuration unreadable',
          );
        }
        return coded(refusal.code);
      default:
        return coded(refusal.code);
    }
  }

  // An HttpException goes to the caller. Each other error gives 1 log line (no value of a row)
  // and 500. The drive code and the version passed their pattern checks.
  private async guarded<T>(
    call: PublishCall,
    driveCode: string | null,
    version: number | null,
    run: () => Promise<T>,
  ): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'config_publish_failed',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
          driveCode,
          version,
        },
        'configuration publish error',
      );
      throw new InternalServerErrorException();
    }
  }
}
