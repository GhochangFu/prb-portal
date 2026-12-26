// The search of the saved messages (R1-114, owner decision D2 of 2026-12-23) by the mobile number,
// the e-mail address or the application number. @prb/notify reads the messages and hides the text of
// a live code in its query. A message has no application number: the search finds the candidate of
// the number, then the messages to the mobile number and the e-mail address that the account has
// now. Each search is 1 withAudit with no data change (design §14 point 1): 1 audit event with the
// IDs, and no search text, recipient or message text. A refused search writes no event.
import { HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { findAccountContacts } from '@prb/accounts';
import { errorFields, withAudit } from '@prb/audit';
import { LOGGER } from '@prb/http';
import {
  MESSAGE_OBJECT_TYPE,
  NotifyError,
  normalizeRecipient,
  searchMessages,
  type Channel,
  type SavedMessage,
} from '@prb/notify';
import { FIND_BY_NO_LIMIT, findApplicationsByNo } from '@prb/summary';
import type { Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { ContactCall } from '../contact-request/admin/contact-call.js';
import { normalizeApplicationNo } from '../helpdesk/search-input.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';

const BODY_KEYS: ReadonlySet<string> = new Set(['kind', 'value']);

export interface MessageSearchInput {
  kind: 'mobile' | 'email' | 'application_no';
  value: string; // in normal form
}

export interface MessageAnswer {
  kind: MessageSearchInput['kind'];
  applicationFound: boolean | null; // null: not a search by application number
  more: boolean; // there are more messages than the answer has
  items: SavedMessage[]; // newest first
}

// The normal form of the saved recipient, or null.
function recipientOf(channel: Channel, text: string): string | null {
  try {
    return normalizeRecipient(channel, text);
  } catch (error) {
    if (error instanceof NotifyError) return null;
    throw error;
  }
}

// null: the body gives 400. Only the keys kind and value, each a string.
export function parseMessageSearch(body: unknown): MessageSearchInput | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const fields = new Map<string, unknown>(Object.entries(body));
  if ([...fields.keys()].some((key) => !BODY_KEYS.has(key))) return null;
  const kind = fields.get('kind');
  const text = fields.get('value');
  if (typeof text !== 'string') return null;
  const input = (key: MessageSearchInput['kind'], value: string | null) =>
    value === null ? null : { kind: key, value };
  switch (kind) {
    case 'mobile':
      return input(kind, recipientOf('sms', text));
    case 'email':
      return input(kind, recipientOf('email', text));
    case 'application_no':
      return input(kind, normalizeApplicationNo(text));
    default:
      return null;
  }
}

interface Recipients {
  values: string[]; // in normal form
  candidateIds?: string[]; // only for an application number
  cut: boolean; // there are more applications than the search read
}

// The same number can be in more than 1 drive: then there can be more than 1 candidate.
async function recipientsOf(
  trx: Transaction<unknown>,
  input: MessageSearchInput,
): Promise<Recipients> {
  if (input.kind !== 'application_no') return { values: [input.value], cut: false };
  const rows = await findApplicationsByNo(trx, input.value);
  const candidateIds = [...new Set(rows.slice(0, FIND_BY_NO_LIMIT).map((row) => row.candidateId))];
  const accounts = await findAccountContacts(trx, { by: 'ids', ids: candidateIds });
  // An account from the legacy system can have no e-mail address (the empty text).
  const values = accounts
    .flatMap(({ mobile, email }) => [recipientOf('sms', mobile), recipientOf('email', email)])
    .filter((value) => value !== null);
  return { values, candidateIds, cut: rows.length > FIND_BY_NO_LIMIT };
}

@Injectable()
export class MessagesService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // 1 audit event message.search. An error of the database gives 1 log line (no value of a row and
  // no search text) and 500.
  async search(call: ContactCall, input: MessageSearchInput): Promise<MessageAnswer> {
    try {
      const { answer } = await withAudit(
        this.runtime.db,
        call.auditOf({ action: 'message.search', objectType: MESSAGE_OBJECT_TYPE }),
        async (trx) => {
          const { values, candidateIds, cut } = await recipientsOf(trx, input);
          const { items, more } = await searchMessages(trx, values, this.runtime.now());
          const result: MessageAnswer = {
            kind: input.kind,
            applicationFound: candidateIds === undefined ? null : candidateIds.length > 0,
            more: more || cut,
            items,
          };
          return { answer: result, candidateIds };
        },
        {
          newValue: ({ answer: { kind, more, items }, candidateIds }) => ({
            kind,
            resultCount: items.length,
            more,
            messageIds: items.map((item) => item.id),
            ...(candidateIds === undefined ? {} : { candidateIds }),
          }),
        },
      );
      return answer;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'message_search_error',
          ...errorFields(error),
          accountId: call.actor.id,
          requestId: call.requestId,
        },
        'message search error',
      );
      throw new InternalServerErrorException();
    }
  }
}
