// The duplicate queue of the admin group (R1-08, design §7, §10, §14): the list of the entries,
// 1 entry and the decision of an entry, and the unlink of a confirmed duplicate (R1-50). R1-26: the
// list has the filters drive and olderThanDays, the count of the filter (total) and the codes of
// the ready drives (drives). Each read is 1 withAudit with no data change (design §14 point 1,
// plan P13); the event of a list read has the filter and the counts, never a candidate value or
// the cursor text. An answer has only the data of
// the task: no account UUID, no mobile number, no e-mail address and no hash. A database error
// gives 1 log line and 500 with no detail.
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { findAccountIdentities, type AccountIdentity } from '@prb/accounts';
import { errorFields, withAudit, type AuditContext } from '@prb/audit';
import {
  DUPLICATE_ENTRY_OBJECT_TYPE,
  countEntries,
  decideEntry,
  findEntry,
  findLinkOfEntry,
  insertLink,
  listEntries,
  unlinkEntry,
  type DuplicateDecision,
  type DuplicateEntry,
  type DuplicateStatus,
  type EntryFilter,
  type MatchFields,
  type UnlinkReasonCode,
} from '@prb/duplicates';
import { CodedHttpException, LOGGER } from '@prb/http';
import { readParentNames, type ParentNames } from '@prb/profile';
import { findStaffById, type StaffAccount } from '@prb/staff';
import { hasApplicationIn, readDashboardDrives } from '@prb/summary';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { decodeCursor, encodeCursor, type CursorFilter } from './cursor.js';
import type { ListQueryDto } from './duplicate.dto.js';
import { checkReason, checkUnlinkInput } from './reason.js';

export const DEFAULT_LIMIT = 50;
export const DAY_MS = 86_400_000;

export interface DuplicateCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

export interface QueueAccount {
  registrationNo: string;
  name: string;
  fatherName: string | null;
  motherName: string | null;
}

export interface QueueItem {
  id: string;
  status: DuplicateStatus;
  detectedAt: string; // ISO 8601
  score: number;
  accounts: [QueueAccount, QueueAccount]; // in the order of registrationNo
}

export interface QueuePage {
  items: QueueItem[];
  nextCursor: string | null;
  total: number; // the entries of the filter, all pages
  drives: string[]; // the codes of the ready drives, in "C" order
}

export interface EntryAccount extends QueueAccount {
  dateOfBirth: string;
  registeredAt: string;
}

export interface EntryView {
  id: string;
  status: DuplicateStatus;
  detectedAt: string;
  score: number;
  fields: MatchFields;
  accounts: [EntryAccount, EntryAccount];
  // The check opened the pair again after a decision, because a candidate changed the name or the
  // date of birth (R1-152).
  reopened: boolean;
  // The decision of the entry. For an unlinked pair: the confirm that made the link (reason null
  // for a link made before migration 0019).
  decision: {
    decision: DuplicateDecision;
    reason: string | null;
    decidedAt: string;
    decidedBy: { name: string };
  } | null;
  // The unlink of the link of the entry (R1-50), or null.
  unlink: {
    reasonCode: UnlinkReasonCode;
    reason: string;
    unlinkedAt: string;
    unlinkedBy: { name: string };
  } | null;
}

export interface DecisionResult {
  id: string;
  status: DuplicateDecision;
  decidedAt: string; // ISO 8601
}

export interface UnlinkAnswer {
  id: string;
  status: 'not_duplicate';
  unlinkedAt: string; // ISO 8601
  stillLinked: boolean; // the 2 accounts stay linked through other active links
}

export function duplicateNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'duplicate_not_found');
}

// The 2 accounts of an entry, in the order of the registration number.
function accountsOf(
  entry: DuplicateEntry,
  identities: ReadonlyMap<string, AccountIdentity>,
): [AccountIdentity, AccountIdentity] {
  const a = identities.get(entry.accountA);
  const b = identities.get(entry.accountB);
  if (a === undefined || b === undefined) throw new Error('duplicate_account_missing');
  return a.registrationNo <= b.registrationNo ? [a, b] : [b, a];
}

interface AccountsOf {
  identities: Map<string, AccountIdentity>;
  parents: Map<string, ParentNames>;
}

// The accounts of the entries and the names of their parents (the read functions of
// @prb/accounts and @prb/profile: no SQL on their tables here).
async function accountsOfEntries(
  trx: Transaction<unknown>,
  entries: readonly DuplicateEntry[],
): Promise<AccountsOf> {
  const ids = [...new Set(entries.flatMap((entry) => [entry.accountA, entry.accountB]))];
  const found = await findAccountIdentities(trx, ids);
  return {
    identities: new Map(found.map((identity) => [identity.id, identity])),
    parents: await readParentNames(trx, ids),
  };
}

const queueAccount = (
  identity: AccountIdentity,
  parents: ReadonlyMap<string, ParentNames>,
): QueueAccount => ({
  registrationNo: identity.registrationNo,
  name: identity.name,
  fatherName: parents.get(identity.id)?.fatherName ?? null,
  motherName: parents.get(identity.id)?.motherName ?? null,
});

// The name of a staff account of a decision or an unlink (the read function of @prb/staff).
async function staffNameOf(trx: Transaction<unknown>, id: string): Promise<string> {
  const staff = await findStaffById(trx, id);
  if (staff === undefined) throw new Error('duplicate_decider_missing');
  return staff.name;
}

// The entry ID as PostgreSQL stores it (lower case). ParseUUIDPipe of the controller also accepts
// capital letters (planner decision P16); the audit event, the answer and the log line use the
// stored form, so that a search of the audit log by the entry ID finds them.
function storedIdOf(pathId: string): string {
  return pathId.toLowerCase();
}

@Injectable()
export class DuplicateService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // 400 for a cursor that is changed, broken or of another filter, for a cursor whose cutoff is
  // later than the cutoff of now (planner decision D5), and for a drive that is not ready (thrown
  // in the transaction: no audit row). 1 audit event duplicate.list_read with the filter, the
  // limit, the page kind and the counts (D8). The count and the page use the same filter and the
  // same cutoff (D7).
  list(call: DuplicateCall, query: ListQueryDto): Promise<QueuePage> {
    return this.guarded(call, async () => {
      const filter: CursorFilter = {
        status: (query.status ?? 'open') as DuplicateStatus,
        drive: query.drive ?? null,
        olderThanDays: query.olderThanDays === undefined ? null : Number(query.olderThanDays),
      };
      const limit = query.limit === undefined ? DEFAULT_LIMIT : Number(query.limit);
      const now = this.runtime.now();
      const position = query.cursor === undefined ? null : decodeCursor(query.cursor, filter);
      if (position === undefined) throw new BadRequestException();
      const cutoff = this.cutoffOf(filter, position?.cutoffText ?? null, now);
      const { drive } = filter;
      const where: EntryFilter = {
        status: filter.status,
        ...(cutoff === null ? {} : { detectedUntil: cutoff }),
        ...(drive === null ? {} : { accountMatch: (account) => hasApplicationIn(account, drive) }),
      };
      const context = call.auditOf({
        action: 'duplicate.list_read',
        objectType: DUPLICATE_ENTRY_OBJECT_TYPE,
      });
      return withAudit(
        this.runtime.db,
        context,
        async (trx): Promise<QueuePage> => {
          const drives = (await readDashboardDrives(trx)).map((drive) => drive.driveCode);
          if (drive !== null && !drives.includes(drive)) {
            throw new BadRequestException();
          }
          const total = await countEntries(trx, where);
          const rows = await listEntries(trx, {
            ...where,
            limit: limit + 1,
            ...(position === null
              ? {}
              : { after: { detectedAtText: position.detectedAtText, id: position.id } }),
          });
          const page = rows.slice(0, limit);
          const { identities, parents } = await accountsOfEntries(trx, page);
          const items = page.map((entry): QueueItem => {
            const [a, b] = accountsOf(entry, identities);
            return {
              id: entry.id,
              status: entry.status,
              detectedAt: entry.detectedAt.toISOString(),
              score: entry.score,
              accounts: [queueAccount(a, parents), queueAccount(b, parents)],
            };
          });
          const last = page.at(-1);
          const nextCursor =
            rows.length > limit && last !== undefined
              ? encodeCursor({
                  filter,
                  cutoffText: cutoff === null ? null : cutoff.toISOString(),
                  detectedAtText: last.detectedAtText,
                  id: last.id,
                })
              : null;
          return { items, nextCursor, total, drives };
        },
        {
          newValue: (result) => ({
            filter: {
              status: filter.status,
              ...(drive === null ? {} : { drive }),
              ...(filter.olderThanDays === null ? {} : { olderThanDays: filter.olderThanDays }),
            },
            limit,
            page: position === null ? 'first' : 'next',
            returned: result.items.length,
            total: result.total,
          }),
        },
      );
    });
  }

  // The latest detected_at of the age filter, or null with no age filter. The first page makes it
  // from now; a next page uses the cutoff of its cursor, which must not be later than the cutoff
  // of now (a made cursor can only make the list smaller): else 400.
  private cutoffOf(filter: CursorFilter, cursorCutoff: string | null, now: Date): Date | null {
    if (filter.olderThanDays === null) return null;
    const current = new Date(now.getTime() - filter.olderThanDays * DAY_MS);
    if (cursorCutoff === null) return current;
    const cutoff = new Date(cursorCutoff);
    if (Number.isNaN(cutoff.getTime()) || cutoff.getTime() > current.getTime()) {
      throw new BadRequestException();
    }
    return cutoff;
  }

  // 404 duplicate_not_found (no audit row). 1 audit event duplicate.read. The accounts have their
  // current values.
  get(call: DuplicateCall, pathId: string): Promise<EntryView> {
    const id = storedIdOf(pathId);
    return this.guarded(call, async () => {
      const context = call.auditOf({
        action: 'duplicate.read',
        objectType: DUPLICATE_ENTRY_OBJECT_TYPE,
        objectId: id,
      });
      return withAudit(this.runtime.db, context, async (trx) => {
        const entry = await findEntry(trx, id);
        if (entry === undefined) throw duplicateNotFound();
        const { identities, parents } = await accountsOfEntries(trx, [entry]);
        const pair = accountsOf(entry, identities);
        const [a, b] = pair.map((identity): EntryAccount => ({
          ...queueAccount(identity, parents),
          dateOfBirth: identity.dateOfBirth,
          registeredAt: identity.registeredAt.toISOString(),
        })) as [EntryAccount, EntryAccount];
        return {
          id: entry.id,
          status: entry.status,
          detectedAt: entry.detectedAt.toISOString(),
          score: entry.score,
          fields: entry.fields,
          accounts: [a, b],
          reopened: entry.reopened,
          ...(await this.historyOf(trx, entry)),
        };
      });
    });
  }

  // 422 reason_required, 422 reason_too_long, 404 duplicate_not_found, 409
  // duplicate_already_decided. The decision, the link (for duplicate) and the audit event are 1
  // transaction. The 2 accounts of the link come only from the stored entry. A match never blocks
  // the candidate: no account, profile or session changes.
  decide(
    call: DuplicateCall,
    pathId: string,
    input: { decision: DuplicateDecision; reason?: string | null | undefined },
  ): Promise<DecisionResult> {
    const id = storedIdOf(pathId);
    return this.guarded(call, async () => {
      const { decision } = input;
      const checked = checkReason(input.reason);
      if ('error' in checked) throw new CodedHttpException(422, checked.error);
      const { reason } = checked;
      const at = this.runtime.now();
      const context = call.auditOf({
        action: 'duplicate.decide',
        objectType: DUPLICATE_ENTRY_OBJECT_TYPE,
        objectId: id,
        oldValue: { status: 'open' },
        newValue: { status: decision },
        reason,
        reasonRequired: true,
      });
      await withAudit(
        this.runtime.db,
        context,
        async (trx) => {
          const entry = await decideEntry(trx, {
            id,
            decision,
            decidedBy: call.actor.id,
            reason,
            now: at,
          });
          if (entry === 'not_found') throw duplicateNotFound();
          if (entry === 'already_decided') {
            throw new CodedHttpException(409, 'duplicate_already_decided');
          }
          if (decision === 'duplicate') {
            await insertLink(trx, {
              id: randomUUID(),
              accountA: entry.accountA,
              accountB: entry.accountB,
              entryId: entry.id,
              linkedBy: call.actor.id,
              reason,
              now: at,
            });
          }
        },
        { isolationLevel: 'read committed' },
      );
      this.logger.info(
        {
          event: 'duplicate_decided',
          entryId: id,
          decision,
          actorId: call.actor.id,
          requestId: call.requestId,
        },
        'duplicate decided',
      );
      return { id, status: decision, decidedAt: at.toISOString() };
    });
  }

  // 422 reason_code_invalid, 422 reason_required, 422 reason_too_long, 404 duplicate_not_found,
  // 409 duplicate_not_linked. The link, the entry and the audit event are 1 transaction. The link
  // row stays for the history; the entry gets the status not_duplicate. No account ID, no reason
  // text and no name is in the answer or in the log line.
  unlink(
    call: DuplicateCall,
    pathId: string,
    input: { reasonCode?: string | null | undefined; reason?: string | null | undefined },
  ): Promise<UnlinkAnswer> {
    const id = storedIdOf(pathId);
    return this.guarded(call, async () => {
      const refusal = checkUnlinkInput(input);
      if (refusal !== null) throw new CodedHttpException(422, refusal);
      // checkUnlinkInput accepted the 2 values.
      const reasonCode = input.reasonCode as UnlinkReasonCode;
      const reason = input.reason as string;
      const at = this.runtime.now();
      const context = call.auditOf({
        action: 'duplicate.unlink',
        objectType: DUPLICATE_ENTRY_OBJECT_TYPE,
        objectId: id,
        oldValue: { status: 'duplicate', linked: true },
        newValue: { status: 'not_duplicate', linked: false, reasonCode },
        reason,
        reasonRequired: true,
      });
      const stillLinked = await withAudit(
        this.runtime.db,
        context,
        async (trx) => {
          const result = await unlinkEntry(trx, {
            id,
            unlinkedBy: call.actor.id,
            reasonCode,
            reason,
            now: at,
          });
          if (result === 'not_found') throw duplicateNotFound();
          if (result === 'not_linked') throw new CodedHttpException(409, 'duplicate_not_linked');
          return result.stillLinked;
        },
        { isolationLevel: 'read committed' },
      );
      this.logger.info(
        {
          event: 'duplicate_unlinked',
          entryId: id,
          reasonCode,
          actorId: call.actor.id,
          requestId: call.requestId,
        },
        'duplicate unlinked',
      );
      return { id, status: 'not_duplicate', unlinkedAt: at.toISOString(), stillLinked };
    });
  }

  // The decision and the unlink of the entry (planner decision D10). A link with unlinked_at set:
  // the decision is the confirm that made the link (linked_at, linked_by, link_reason) and the
  // unlink is next to it. An unlink sets decided_at of the entry to its own time; another time is a
  // later decision, after the pair opened again (R1-152). An open pair that opened again has no
  // decision, and its last unlink. Each other entry: the decision of the entry columns, unlink null. The
  // staff IDs give only the names.
  private async historyOf(
    trx: Transaction<unknown>,
    entry: DuplicateEntry,
  ): Promise<Pick<EntryView, 'decision' | 'unlink'>> {
    if (entry.status === 'open' && !entry.reopened) return { decision: null, unlink: null };
    const link = await findLinkOfEntry(trx, entry.id);
    if (
      link !== undefined &&
      link.unlinkedAt !== null &&
      link.unlinkedBy !== null &&
      link.unlinkReasonCode !== null &&
      link.unlinkReason !== null &&
      (entry.status === 'open' || link.unlinkedAt.getTime() === entry.decidedAt?.getTime())
    ) {
      return {
        decision:
          entry.status === 'open'
            ? null
            : {
                decision: 'duplicate',
                reason: link.linkReason,
                decidedAt: link.linkedAt.toISOString(),
                decidedBy: { name: await staffNameOf(trx, link.linkedBy) },
              },
        unlink: {
          reasonCode: link.unlinkReasonCode,
          reason: link.unlinkReason,
          unlinkedAt: link.unlinkedAt.toISOString(),
          unlinkedBy: { name: await staffNameOf(trx, link.unlinkedBy) },
        },
      };
    }
    if (
      entry.status === 'open' ||
      entry.decidedAt === null ||
      entry.decidedBy === null ||
      entry.decisionReason === null
    ) {
      return { decision: null, unlink: null };
    }
    return {
      decision: {
        decision: entry.status,
        reason: entry.decisionReason,
        decidedAt: entry.decidedAt.toISOString(),
        decidedBy: { name: await staffNameOf(trx, entry.decidedBy) },
      },
      unlink: null,
    };
  }

  // An HttpException goes to the caller. Each other error gives 1 log line (no value of a row)
  // and 500.
  private async guarded<T>(call: DuplicateCall, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'duplicate_admin_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'duplicate admin error',
      );
      throw new InternalServerErrorException();
    }
  }
}
