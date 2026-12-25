// The configuration drafts of the admin group (R1-108, design §8.3, §8.4, §10, §14): the list, 1
// draft, its check, the start from a recorded version, the save of 1 part or of the seat matrix,
// and the discard. The store of the drive-config package reads and changes the tables (no SQL
// here). Each read is 1 withAudit with no data change, and each change is 1 transaction with the
// isolation read committed. A refusal throws in the callback, so it writes nothing.
import {
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { applicationPrefixOf, driveYearOf } from '@prb/application';
import {
  addAuditEvent,
  errorFields,
  withAudit,
  withAuditContext,
  type AuditContext,
} from '@prb/audit';
import {
  checkDraft,
  discardDraft,
  draftBasic,
  draftOtherParts,
  draftSeatMatrix,
  draftWarnings,
  listDriveOpenings,
  listOpenDrafts,
  readDraft,
  readDraftFiles,
  saveDraft,
  saveSeatMatrix,
  startDraft,
  type CentralTables,
  type Db,
  type DraftOutcome,
  type DraftRead,
  type DraftRow,
  type Trx,
} from '@prb/drive-config/draft';
import { CodedHttpException, LOGGER } from '@prb/http';
import { listAreaMasters } from '@prb/profile';
import { PERMISSIONS, findStaffNames, type StaffAccount } from '@prb/staff';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import { checkReason } from '../duplicate/reason.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import type {
  DiscardDraftDto,
  DraftBody,
  DraftCheckBody,
  DraftListBody,
  DraftMatrixBody,
  DraftSummary,
  Person,
  PrefixWarning,
  SaveBasicDto,
  SaveSeatMatrixDto,
  StartDraftDto,
} from './drive-draft.dto.js';
import { changeOf } from './drive-draft.dto.js';
import { draftNotFound, httpErrorOf } from './errors.js';

// The tables of the store as a type that $extendTables of Kysely takes (an index signature).
type Tables = { [K in keyof CentralTables]: CentralTables[K] };

const OBJECT_TYPE = 'drive_config_draft';
// Planner decision P2: the roles of the 2 config codes, with no drive.
const READ_ROLES: readonly string[] = PERMISSIONS['config.read'].roles;
const WRITE_ROLES: readonly string[] = PERMISSIONS['config.publish'].roles;

export interface DraftCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

// The outcome of a save of the store.
type Saved = DraftOutcome<{ before: DraftRow; after: DraftRow; sourceContent: string }>;
type StaffDb = Parameters<typeof findStaffNames>[0];
type Names = ReadonlyMap<string, string>;

function checkRole(call: DraftCall, roles: readonly string[]): void {
  if (!roles.includes(call.actor.role)) throw new ForbiddenException();
}

function personOf(names: Names, id: string): Person {
  return { id, name: names.get(id) ?? '' };
}

function summaryOf(draft: DraftRow, names: Names): DraftSummary {
  return {
    id: draft.id,
    driveCode: draft.driveCode,
    version: draft.version,
    state: draft.state,
    revision: draft.revision,
    names: draftBasic(draft.config).names,
    source: { driveCode: draft.source.driveCode, version: draft.source.version },
    createdBy: personOf(names, draft.createdBy),
    createdAt: draft.createdAt.toISOString(),
    updatedBy: personOf(names, draft.updatedBy),
    updatedAt: draft.updatedAt.toISOString(),
  };
}

// The start of the application numbers of a drive, or null when the opening time has no year.
function numberStart(driveCode: string, opensAt: string): { prefix: string; year: number } | null {
  try {
    return { prefix: applicationPrefixOf(driveCode), year: driveYearOf({ opensAt }) };
  } catch {
    return null;
  }
}

// Each other drive whose application numbers have the same start (planner decision P8).
async function prefixWarnings(db: Db, draft: DraftRow): Promise<PrefixWarning[]> {
  const own = numberStart(draft.driveCode, draftBasic(draft.config).opensAt);
  if (own === null) return [];
  const warnings: PrefixWarning[] = [];
  for (const { driveCode, opensAt } of await listDriveOpenings(db)) {
    if (driveCode === draft.driveCode) continue;
    const other = numberStart(driveCode, opensAt);
    if (other?.prefix === own.prefix && other.year === own.year) {
      warnings.push({ code: 'same_application_prefix', drive: driveCode, prefix: own.prefix });
    }
  }
  return warnings;
}

@Injectable()
export class DriveDraftService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  list(call: DraftCall): Promise<DraftListBody> {
    return this.guarded(call, READ_ROLES, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({ action: 'drive_config_draft.list_read', objectType: OBJECT_TYPE }),
        async (trx) => {
          const drafts = await listOpenDrafts(trx);
          const names = await findStaffNames(
            trx,
            drafts.flatMap((draft) => [draft.createdBy, draft.updatedBy]),
          );
          return { drafts: drafts.map((draft) => summaryOf(draft, names)) };
        },
      ),
    );
  }

  get(call: DraftCall, id: string): Promise<DraftBody> {
    return this.guarded(call, READ_ROLES, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'drive_config_draft.read',
          objectType: OBJECT_TYPE,
          objectId: id,
        }),
        async (trx) => {
          const read = await readDraft(trx, id);
          if (read === undefined) throw draftNotFound();
          return this.bodyOf(trx, read);
        },
      ),
    );
  }

  // The loader and the runner of the record, with the area codes of the database. The result is
  // not stored, and the check writes no draft row.
  check(call: DraftCall, id: string): Promise<DraftCheckBody> {
    return this.guarded(call, READ_ROLES, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'drive_config_draft.checked',
          objectType: OBJECT_TYPE,
          objectId: id,
        }),
        async (trx) => {
          const files = await readDraftFiles(trx, id);
          if (files === undefined) throw draftNotFound();
          const { draft, candidates, openPoints, source } = files;
          const masters = await listAreaMasters(trx);
          const result = checkDraft({
            driveCode: draft.driveCode,
            version: draft.version,
            config: draft.config,
            candidates,
            openPoints,
            source,
            areaCodes: {
              districts: new Set(masters.districts.map((row) => row.code)),
              subdivisions: new Set(masters.subdivisions.map((row) => row.code)),
            },
          });
          return {
            ...result,
            id: draft.id,
            revision: draft.revision,
            warnings: await prefixWarnings(trx, draft),
          };
        },
        {
          newValue: ({ revision, status, contentHash, candidates }) => ({
            revision,
            status,
            contentHash,
            failed: candidates.failed,
          }),
        },
      ),
    );
  }

  start(call: DraftCall, body: StartDraftDto): Promise<DraftBody> {
    const { sourceDrive, sourceVersion, driveCode } = body;
    return this.guarded(call, WRITE_ROLES, async () => {
      const { body: answer } = await withAudit(
        this.runtime.db,
        call.auditOf({ action: 'drive_config_draft.started', objectType: OBJECT_TYPE }),
        async (trx) => {
          const outcome = await startDraft(trx.$extendTables<Tables>(), {
            sourceDrive,
            sourceVersion,
            driveCode,
            actorId: call.actor.id,
          });
          if (!outcome.ok) throw httpErrorOf(outcome);
          return { draft: outcome.draft, body: await this.bodyOf(trx, outcome) };
        },
        {
          isolationLevel: 'read committed',
          objectId: ({ draft }) => draft.id,
          newValue: ({ draft }) => ({
            driveCode: draft.driveCode,
            version: draft.version,
            sourceDrive: draft.source.driveCode,
            sourceVersion: draft.source.version,
            sourceContentHash: draft.source.contentHash,
          }),
        },
      );
      return answer;
    });
  }

  // The raw matrix: a wrong one stays visible.
  seatMatrix(call: DraftCall, id: string): Promise<DraftMatrixBody> {
    return this.guarded(call, READ_ROLES, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'drive_config_draft.read',
          objectType: OBJECT_TYPE,
          objectId: id,
          newValue: { part: 'seatMatrix' },
        }),
        async (trx) => {
          const read = await readDraft(trx, id);
          if (read === undefined) throw draftNotFound();
          const { revision, state, config } = read.draft;
          return { revision, state, matrix: draftSeatMatrix(config) };
        },
      ),
    );
  }

  save(call: DraftCall, id: string, body: SaveBasicDto): Promise<DraftBody> {
    const { part, revision } = body;
    return this.guarded(call, WRITE_ROLES, () => {
      const change = changeOf(body);
      return this.savePart(call, id, part, (trx) =>
        saveDraft(trx, { id, revision, actorId: call.actor.id, change }),
      );
    });
  }

  // The event has the old and the new matrix.
  saveMatrix(call: DraftCall, id: string, body: SaveSeatMatrixDto): Promise<DraftBody> {
    const { revision, kinds, posts } = body;
    return this.guarded(call, WRITE_ROLES, () =>
      this.savePart(
        call,
        id,
        'seatMatrix',
        (trx) =>
          saveSeatMatrix(trx, { id, revision, actorId: call.actor.id, matrix: { kinds, posts } }),
        ({ config }) => ({ matrix: draftSeatMatrix(config) }),
      ),
    );
  }

  // 1 save with its event. `more`: more keys of the old and of the new value. After the commit: 1
  // log line, never with a value of the body.
  private async savePart(
    call: DraftCall,
    id: string,
    part: string,
    write: (trx: Trx) => Promise<Saved>,
    more: (draft: DraftRow) => object = () => ({}),
  ): Promise<DraftBody> {
    const context = call.auditOf({
      action: 'drive_config_draft.saved',
      objectType: OBJECT_TYPE,
      objectId: id,
    });
    const answer = await withAuditContext(
      this.runtime.db,
      context,
      async (trx) => {
        const outcome = await write(trx.$extendTables<Tables>());
        if (!outcome.ok) throw httpErrorOf(outcome);
        const { before, after, sourceContent } = outcome;
        await addAuditEvent(trx, {
          ...context,
          oldValue: { revision: before.revision, ...more(before) },
          newValue: { driveCode: after.driveCode, part, revision: after.revision, ...more(after) },
        });
        return this.bodyOf(trx, { draft: after, sourceContent });
      },
      { isolationLevel: 'read committed' },
    );
    this.logger.info(
      {
        event: 'drive_draft_saved',
        accountId: call.actor.id,
        draftId: id,
        part,
        requestId: call.requestId,
      },
      'drive draft saved',
    );
    return answer;
  }

  // The answer is the discarded draft. The reason is only in the audit event.
  discard(call: DraftCall, id: string, body: DiscardDraftDto): Promise<DraftBody> {
    const { revision } = body;
    return this.guarded(call, WRITE_ROLES, async () => {
      const checked = checkReason(body.reason);
      if ('error' in checked) throw new CodedHttpException(422, checked.error);
      const { body: answer } = await withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'drive_config_draft.discarded',
          objectType: OBJECT_TYPE,
          objectId: id,
          reason: checked.reason,
          reasonRequired: true,
          // The store refuses each other state and each other revision.
          oldValue: { state: 'open', revision },
        }),
        async (trx) => {
          const outcome = await discardDraft(trx.$extendTables<Tables>(), {
            id,
            revision,
            actorId: call.actor.id,
          });
          if (!outcome.ok) throw httpErrorOf(outcome);
          const { after, sourceContent } = outcome;
          return { after, body: await this.bodyOf(trx, { draft: after, sourceContent }) };
        },
        {
          isolationLevel: 'read committed',
          newValue: ({ after }) => ({ state: after.state, revision: after.revision }),
        },
      );
      this.logger.info(
        {
          event: 'drive_draft_discarded',
          accountId: call.actor.id,
          draftId: id,
          requestId: call.requestId,
        },
        'drive draft discarded',
      );
      return answer;
    });
  }

  private async bodyOf(db: StaffDb, { draft, sourceContent }: DraftRead): Promise<DraftBody> {
    const { config, createdBy, updatedBy, writers } = draft;
    const names = await findStaffNames(db, [createdBy, updatedBy, ...writers]);
    return {
      ...summaryOf(draft, names),
      writers: writers.map((id) => personOf(names, id)),
      basic: draftBasic(config),
      otherParts: draftOtherParts(config),
      warnings: draftWarnings({ config, sourceContent, now: this.runtime.now() }).map((code) => ({
        code,
      })),
    };
  }

  // The role comes first: 403 with no query and no audit event. An HttpException goes to the
  // caller. Each other error gives 1 log line (no value of a row) and 500 with no detail.
  private async guarded<T>(
    call: DraftCall,
    roles: readonly string[],
    run: () => Promise<T>,
  ): Promise<T> {
    checkRole(call, roles);
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'drive_draft_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'drive draft error',
      );
      throw new InternalServerErrorException();
    }
  }
}
