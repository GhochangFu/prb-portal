// The configuration drafts of the admin group (R1-108, design §8.3, §8.4, §10, §14): the list, 1
// draft, its check, the start from a recorded version, the save of 1 part or of the seat matrix,
// the changed results and their accept, the send with its cancel, the next version and the discard.
// The store of the drive-config package reads and changes the tables (no SQL here). Each read is 1
// withAudit with no data change, and each change is 1 transaction with the isolation read
// committed. A refusal throws in the callback, so it writes nothing.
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
  acceptResults,
  cancelSend,
  changedResults,
  checkDraft,
  discardDraft,
  draftBasic,
  draftOtherParts,
  draftSeatMatrix,
  draftWarnings,
  listDriveAgeDates,
  listOpenDrafts,
  moveDraftVersion,
  readDraft,
  readDraftFiles,
  readSend,
  saveDraft,
  saveSeatMatrix,
  sendDraft,
  startDraft,
  type CentralTables,
  type CheckInput,
  type Db,
  type DraftOutcome,
  type DraftRead,
  type DraftRow,
  type SendView,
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
  AcceptResultsDto,
  CancelSendDto,
  DiscardDraftDto,
  DraftBody,
  DraftCheckBody,
  DraftListBody,
  DraftMatrixBody,
  DraftRequest,
  DraftResultsBody,
  DraftSummary,
  NextVersionDto,
  Person,
  PrefixWarning,
  SaveBasicDto,
  SaveSeatMatrixDto,
  SendDraftDto,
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
  // Throws 403 second_factor_required when the session has no recent second factor.
  requireRecentFactor: (runtime: StaffRuntime) => Promise<void>;
}

// 1 change of a draft with 1 event and 1 log line.
interface Change<T> {
  audit: Omit<AuditAction, 'objectType' | 'objectId' | 'oldValue' | 'newValue'>;
  write: (trx: Trx) => Promise<DraftOutcome<T>>;
  values: (result: T) => { oldValue?: object; newValue: object };
  // Never a value of the body: no configuration, no candidate and no reason.
  log: { event: string; text: string; part?: string };
}

type Saved = { before: DraftRow; after: DraftRow };
type AreaCodes = CheckInput['areaCodes'];
type StaffDb = Parameters<typeof findStaffNames>[0];
type Names = ReadonlyMap<string, string>;

function checkRole(call: DraftCall, roles: readonly string[]): void {
  if (!roles.includes(call.actor.role)) throw new ForbiddenException();
}

// The reason of an accept or of a send: a line break or another control character becomes 1 space (rule R24),
// because a page and a file show a reason on 1 line.
function reasonOf(reason: string | null | undefined): string {
  const checked = checkReason(reason?.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim());
  if ('error' in checked) throw new CodedHttpException(422, checked.error);
  return checked.reason;
}

// The codes of the master tables: a rule of a drive can name only these.
async function areaCodesOf(db: Parameters<typeof listAreaMasters>[0]): Promise<AreaCodes> {
  const masters = await listAreaMasters(db);
  return {
    districts: new Set(masters.districts.map((row) => row.code)),
    subdivisions: new Set(masters.subdivisions.map((row) => row.code)),
  };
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

function requestOf(request: SendView, names: Names): DraftRequest {
  const { id, state, version, resultCode, expectedVersion, versionStored } = request;
  return {
    id,
    state,
    version,
    requestedBy: personOf(names, request.requestedBy),
    requestedAt: request.requestedAt.toISOString(),
    finishedAt: request.finishedAt?.toISOString() ?? null,
    resultCode,
    expectedVersion,
    versionStored,
  };
}

// The start of the application numbers of a drive, or null when the age date has no year.
function numberStart(
  driveCode: string,
  ageReferenceDate: string,
): { prefix: string; year: number } | null {
  try {
    return { prefix: applicationPrefixOf(driveCode), year: driveYearOf({ ageReferenceDate }) };
  } catch {
    return null;
  }
}

// Each other drive whose application numbers have the same start (planner decision P8).
async function prefixWarnings(db: Db, draft: DraftRow): Promise<PrefixWarning[]> {
  const own = numberStart(draft.driveCode, draftBasic(draft.config).ageReferenceDate);
  if (own === null) return [];
  const warnings: PrefixWarning[] = [];
  for (const { driveCode, ageReferenceDate } of await listDriveAgeDates(db)) {
    if (driveCode === draft.driveCode) continue;
    const other = numberStart(driveCode, ageReferenceDate);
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
          const { draft, input } = await this.checkInput(trx, id);
          const result = checkDraft(input);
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

  // The event has the number of the changed results, not the results.
  results(call: DraftCall, id: string): Promise<DraftResultsBody> {
    return this.guarded(call, READ_ROLES, () =>
      withAudit(
        this.runtime.db,
        call.auditOf({
          action: 'drive_config_draft.results_read',
          objectType: OBJECT_TYPE,
          objectId: id,
        }),
        async (trx) => {
          const { draft, input } = await this.checkInput(trx, id);
          const { total, gaps, changed } = changedResults(input);
          return { revision: draft.revision, total, gaps, changed };
        },
        {
          newValue: ({ revision, changed }) => ({ revision, changed: changed?.length ?? null }),
        },
      ),
    );
  }

  // The event has the reason, and the old and the new value of each accepted candidate. The area
  // codes come before the transaction: the lock of the draft is short.
  accept(call: DraftCall, id: string, body: AcceptResultsDto): Promise<DraftBody> {
    const { revision, candidateIds: ids } = body;
    return this.guarded(call, WRITE_ROLES, async () => {
      const reason = reasonOf(body.reason);
      const areaCodes = await areaCodesOf(this.runtime.db);
      return this.change(call, id, {
        audit: { action: 'drive_config_draft.results_accepted', reason, reasonRequired: true },
        write: (trx) =>
          acceptResults(trx, { id, revision, actorId: call.actor.id, ids, areaCodes }),
        values: ({ before, after, accepted }) => ({
          oldValue: { revision: before.revision },
          newValue: {
            revision: after.revision,
            results: accepted.map(({ id: candidate, changes }) => ({ id: candidate, changes })),
          },
        }),
        log: { event: 'drive_draft_results_accepted', text: 'drive draft results accepted' },
      });
    });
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

  // `more`: more keys of the old and of the new value of the event.
  private savePart(
    call: DraftCall,
    id: string,
    part: string,
    write: Change<Saved>['write'],
    more: (draft: DraftRow) => object = () => ({}),
  ): Promise<DraftBody> {
    return this.change(call, id, {
      audit: { action: 'drive_config_draft.saved' },
      write,
      values: ({ before, after }) => ({
        oldValue: { revision: before.revision, ...more(before) },
        newValue: { driveCode: after.driveCode, part, revision: after.revision, ...more(after) },
      }),
      log: { event: 'drive_draft_saved', text: 'drive draft saved', part },
    });
  }

  // 1 change of the store and its event in 1 transaction. The answer is the draft after it. The log
  // line comes after the commit.
  private async change<T>(
    call: DraftCall,
    id: string,
    { audit, write, values, log }: Change<T>,
  ): Promise<DraftBody> {
    const context = call.auditOf({ ...audit, objectType: OBJECT_TYPE, objectId: id });
    const answer = await withAuditContext(
      this.runtime.db,
      context,
      async (trx) => {
        const outcome = await write(trx.$extendTables<Tables>());
        if (!outcome.ok) throw httpErrorOf(outcome);
        await addAuditEvent(trx, { ...context, ...values(outcome) });
        const read = await readDraft(trx, id);
        if (read === undefined) throw draftNotFound();
        return this.bodyOf(trx, read);
      },
      { isolationLevel: 'read committed' },
    );
    const { text, ...fields } = log;
    this.logger.info(
      { ...fields, accountId: call.actor.id, draftId: id, requestId: call.requestId },
      text,
    );
    return answer;
  }

  // The factor comes after the role and before each read. The store runs the check again and makes
  // the request; the draft stays as it is.
  send(call: DraftCall, id: string, body: SendDraftDto): Promise<DraftBody> {
    const { revision } = body;
    return this.guarded(call, WRITE_ROLES, async () => {
      await call.requireRecentFactor(this.runtime);
      const reason = reasonOf(body.reason);
      const areaCodes = await areaCodesOf(this.runtime.db);
      return this.change(call, id, {
        audit: { action: 'drive_config_draft.sent', reason, reasonRequired: true },
        write: (trx) => sendDraft(trx, { id, revision, actorId: call.actor.id, reason, areaCodes }),
        values: ({ requestId, draft, contentHash }) => ({
          newValue: {
            requestId,
            driveCode: draft.driveCode,
            version: draft.version,
            revision: draft.revision,
            contentHash,
            sourceDrive: draft.source.driveCode,
            sourceVersion: draft.source.version,
          },
        }),
        log: { event: 'drive_draft_sent', text: 'drive draft sent' },
      });
    });
  }

  cancelSend(call: DraftCall, id: string, { requestId }: CancelSendDto): Promise<DraftBody> {
    return this.guarded(call, WRITE_ROLES, () =>
      this.change(call, id, {
        audit: { action: 'drive_config_draft.send_cancelled' },
        write: (trx) => cancelSend(trx, { id, requestId }),
        values: () => ({ newValue: { requestId } }),
        log: { event: 'drive_draft_send_cancelled', text: 'drive draft send cancelled' },
      }),
    );
  }

  nextVersion(call: DraftCall, id: string, { revision }: NextVersionDto): Promise<DraftBody> {
    return this.guarded(call, WRITE_ROLES, () =>
      this.change(call, id, {
        audit: { action: 'drive_config_draft.version_moved' },
        write: (trx) => moveDraftVersion(trx, { id, revision, actorId: call.actor.id }),
        values: ({ before, after }) => ({
          oldValue: { version: before.version, revision: before.revision },
          newValue: { version: after.version, revision: after.revision },
        }),
        log: { event: 'drive_draft_version_moved', text: 'drive draft version moved' },
      }),
    );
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

  // The texts of a draft and of its source, with the area codes of the database.
  private async checkInput(
    db: Db & StaffDb,
    id: string,
  ): Promise<{ draft: DraftRow; input: CheckInput }> {
    const files = await readDraftFiles(db, id);
    if (files === undefined) throw draftNotFound();
    const { draft, candidates, openPoints, source } = files;
    const { driveCode, version, config } = draft;
    const areaCodes = await areaCodesOf(db);
    const input = { driveCode, version, config, candidates, openPoints, source, areaCodes };
    return { draft, input };
  }

  private async bodyOf(db: Db & StaffDb, { draft, sourceContent }: DraftRead): Promise<DraftBody> {
    const { config, createdBy, updatedBy, writers } = draft;
    const { request, database, newerVersion } = await readSend(db, draft);
    const sender = request === null ? [] : [request.requestedBy];
    const names = await findStaffNames(db, [createdBy, updatedBy, ...writers, ...sender]);
    return {
      ...summaryOf(draft, names),
      writers: writers.map((id) => personOf(names, id)),
      basic: draftBasic(config),
      otherParts: draftOtherParts(config),
      warnings: draftWarnings({ config, sourceContent, now: this.runtime.now() }).map((code) => ({
        code,
      })),
      request: request === null ? null : requestOf(request, names),
      database,
      newerVersion,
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
