// The configuration publish of the admin group (R1-29, design §8.3, §8.4, §10, §14, §16): the drive
// list of the console, the versions of a drive with their publish states, 1 version with the result
// of its stored test candidates, and the readable compare of 2 versions. The publish store reads
// and changes the tables (no SQL here); the staff names come from findStaffById of @prb/staff
// (planner decision P5). Each read is 1 withAudit with no data change
// (design §14 point 1): 1 audit event and 0 change rows. A refusal throws in the callback, so it
// writes no event. A drive code that does not have the form of a drive code gives 404 with no query
// and no audit context. A database error gives 1 log line and 500 with no detail.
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
  compareVersions,
  listDriveStates,
  listVersions,
  readVersionConfig,
  runTestCandidates,
  type ApplicationSource,
  type Db,
  type DriveStateEntry,
  type Refusal,
  type VersionEntry,
} from '@prb/drive-config/publish';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import { CodedHttpException, LOGGER } from '@prb/http';
import { PERMISSIONS, allows, findStaffById, type StaffAccount, type StaffGrant } from '@prb/staff';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { APPLICATION_SOURCE, NO_APPLICATIONS } from './application-source.js';
import {
  versionNumber,
  type CompareBody,
  type DriveItem,
  type DrivesBody,
  type Names,
  type Person,
  type VersionBody,
  type VersionItem,
  type VersionListBody,
} from './drive-publish.dto.js';

const PERMISSION = 'config.read';
// The roles that have config.read (planner decision P6: route 1 has no drive in the path).
const READ_ROLES: readonly string[] = PERMISSIONS[PERMISSION].roles;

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
  invalid_state: 409,
  version_in_progress: 409,
  version_not_newer: 409,
  drive_not_ready: 409,
  version_unreadable: 409,
  content_changed: 409,
  recheck_stale: 409,
  same_version: 422,
  test_candidates_missing: 422,
  test_candidates_failed: 422,
};

function coded(code: Refusal['code']): CodedHttpException {
  return new CodedHttpException(STATUS[code], code);
}

function driveNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'drive_not_found');
}

// 404 drive_not_found before any query when the text is not a drive code.
function checkDriveCode(driveCode: string): void {
  if (!DRIVE_CODE_PATTERN.test(driveCode)) throw driveNotFound();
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

@Injectable()
export class DrivePublishService {
  // The port to the applications (the re-check of a corrigendum).
  readonly source: ApplicationSource;

  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
    @Optional() @Inject(APPLICATION_SOURCE) source?: ApplicationSource,
  ) {
    this.source = source ?? NO_APPLICATIONS;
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

  // Route 3: 1 version with the result of its stored test candidates. The re-check summary comes in
  // a later task (null until then). 1 audit event drive_config.version_read.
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
          return {
            driveCode,
            names: list.names,
            publishedVersion: list.publishedVersion,
            ...item,
            testCandidates,
            recheck: null,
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
      for (const id of [entry.preparedBy, entry.decidedBy, entry.publishedBy]) {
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
        return new CodedHttpException(409, 'invalid_state', { details: { state: refusal.state } });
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
