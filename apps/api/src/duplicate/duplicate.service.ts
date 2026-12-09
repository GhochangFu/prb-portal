// The duplicate queue of the admin group (R1-08, design §7, §10, §14): the list of the entries
// and 1 entry. Each read is 1 withAudit with no data change (design §14 point 1, plan P13). An
// answer has only the data of the task: no account UUID, no mobile number, no e-mail address and
// no hash. A database error gives 1 log line and 500 with no detail.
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
  findEntry,
  listEntries,
  type DuplicateDecision,
  type DuplicateEntry,
  type DuplicateStatus,
  type MatchFields,
} from '@prb/duplicates';
import { CodedHttpException, LOGGER } from '@prb/http';
import { readFatherNames } from '@prb/profile';
import { findStaffById, type StaffAccount } from '@prb/staff';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AuditAction } from '../audit/request-audit.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import type { ListQueryDto } from './duplicate.dto.js';

export const DEFAULT_LIMIT = 50;

export interface DuplicateCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

export interface QueueAccount {
  registrationNo: string;
  name: string;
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
}

export interface EntryAccount extends QueueAccount {
  dateOfBirth: string;
  fatherName: string | null;
  registeredAt: string;
}

export interface EntryView {
  id: string;
  status: DuplicateStatus;
  detectedAt: string;
  score: number;
  fields: MatchFields;
  accounts: [EntryAccount, EntryAccount];
  decision: {
    decision: DuplicateDecision;
    reason: string;
    decidedAt: string;
    decidedBy: { name: string };
  } | null;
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

async function identitiesOf(
  trx: Transaction<unknown>,
  entries: readonly DuplicateEntry[],
): Promise<Map<string, AccountIdentity>> {
  const ids = [...new Set(entries.flatMap((entry) => [entry.accountA, entry.accountB]))];
  const found = await findAccountIdentities(trx, ids);
  return new Map(found.map((identity) => [identity.id, identity]));
}

const queueAccount = (identity: AccountIdentity): QueueAccount => ({
  registrationNo: identity.registrationNo,
  name: identity.name,
});

@Injectable()
export class DuplicateService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // 400 for a cursor that is changed, broken or of another status. 1 audit event
  // duplicate.list_read.
  list(call: DuplicateCall, query: ListQueryDto): Promise<QueuePage> {
    return this.guarded(call, async () => {
      const status = (query.status ?? 'open') as DuplicateStatus;
      const limit = query.limit === undefined ? DEFAULT_LIMIT : Number(query.limit);
      const position = query.cursor === undefined ? null : decodeCursor(query.cursor, status);
      if (position === undefined) throw new BadRequestException();
      const context = call.auditOf({
        action: 'duplicate.list_read',
        objectType: DUPLICATE_ENTRY_OBJECT_TYPE,
      });
      return withAudit(this.runtime.db, context, async (trx) => {
        const rows = await listEntries(trx, {
          status,
          limit: limit + 1,
          ...(position === null
            ? {}
            : { after: { detectedAtText: position.detectedAtText, id: position.id } }),
        });
        const page = rows.slice(0, limit);
        const identities = await identitiesOf(trx, page);
        const items = page.map((entry): QueueItem => {
          const [a, b] = accountsOf(entry, identities);
          return {
            id: entry.id,
            status: entry.status,
            detectedAt: entry.detectedAt.toISOString(),
            score: entry.score,
            accounts: [queueAccount(a), queueAccount(b)],
          };
        });
        const last = page.at(-1);
        const nextCursor =
          rows.length > limit && last !== undefined
            ? encodeCursor({ status, detectedAtText: last.detectedAtText, id: last.id })
            : null;
        return { items, nextCursor };
      });
    });
  }

  // 404 duplicate_not_found (no audit row). 1 audit event duplicate.read. The accounts have their
  // current values.
  get(call: DuplicateCall, id: string): Promise<EntryView> {
    return this.guarded(call, async () => {
      const context = call.auditOf({
        action: 'duplicate.read',
        objectType: DUPLICATE_ENTRY_OBJECT_TYPE,
        objectId: id,
      });
      return withAudit(this.runtime.db, context, async (trx) => {
        const entry = await findEntry(trx, id);
        if (entry === undefined) throw duplicateNotFound();
        const pair = accountsOf(entry, await identitiesOf(trx, [entry]));
        const fathers = await readFatherNames(
          trx,
          pair.map((identity) => identity.id),
        );
        const [a, b] = pair.map((identity): EntryAccount => ({
          ...queueAccount(identity),
          dateOfBirth: identity.dateOfBirth,
          fatherName: fathers.get(identity.id) ?? null,
          registeredAt: identity.registeredAt.toISOString(),
        })) as [EntryAccount, EntryAccount];
        return {
          id: entry.id,
          status: entry.status,
          detectedAt: entry.detectedAt.toISOString(),
          score: entry.score,
          fields: entry.fields,
          accounts: [a, b],
          decision: await this.decisionOf(trx, entry),
        };
      });
    });
  }

  private async decisionOf(
    trx: Transaction<unknown>,
    entry: DuplicateEntry,
  ): Promise<EntryView['decision']> {
    if (
      entry.status === 'open' ||
      entry.decidedAt === null ||
      entry.decidedBy === null ||
      entry.decisionReason === null
    ) {
      return null;
    }
    const staff = await findStaffById(trx, entry.decidedBy);
    if (staff === undefined) throw new Error('duplicate_decider_missing');
    return {
      decision: entry.status,
      reason: entry.decisionReason,
      decidedAt: entry.decidedAt.toISOString(),
      decidedBy: { name: staff.name },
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
