// The search of the saved messages for the staff (R1-114, owner decision D2 of 2026-12-23). The
// login is prb_admin: prb_app cannot read the messages. The query hides the text of a live OTP, so
// the process of the caller never gets a code that a person can still use. The whole text is
// hidden, not only the digits: no rule must find the code in a text. Never log a row, a recipient
// or an error of this read.
import { sql } from 'kysely';
import type { Kysely, Transaction } from 'kysely';
import type { Channel } from './recipient.js';
import { TEMPLATES } from './templates.js';

// The object type of the audit event of a search (no other package names the table).
export const MESSAGE_OBJECT_TYPE = 'notification_log';
// The most messages of 1 answer.
export const MESSAGE_LIMIT = 100;
// The time after the end of a code before its text shows. It covers the difference between the
// clocks of 2 servers.
const CODE_MARGIN_SECONDS = 60;

// shown: the text is in the answer. code_live: the text has a code that can still be valid.
// not_saved: the row has no text.
export type MessageTextState = 'shown' | 'code_live' | 'not_saved';

export interface SavedMessage {
  id: string;
  queuedAt: string; // ISO, UTC
  finishedAt: string;
  channel: Channel;
  templateCode: string;
  recipient: string; // masked
  status: 'sent' | 'failed' | 'expired';
  provider: string;
  providerMessageId: string | null;
  errorCode: string | null;
  subject: string | null;
  text: string | null;
  textState: MessageTextState;
  // The time from which the text shows. Only with code_live; null when it is not known.
  codeEndsAt: string | null;
}

export interface MessageSearchResult {
  items: SavedMessage[]; // newest first
  more: boolean; // there are more than MESSAGE_LIMIT messages
}

interface MessageRow {
  id: string;
  queued_at: Date;
  finished_at: Date;
  channel: Channel;
  template_code: string;
  recipient_masked: string;
  status: SavedMessage['status'];
  provider: string;
  provider_message_id: string | null;
  error_code: string | null;
  subject: string | null;
  message_text: string | null;
  text_state: MessageTextState;
  code_ends_at: Date | null;
}

// The templates that are known to have no code. A row with no end time shows its text only when its
// template is in this list: a code with no end time and an unknown template stay hidden.
const NO_CODE_TEMPLATES: readonly string[] = [...TEMPLATES.sms, ...TEMPLATES.email]
  .filter((template) => !template.variables.includes('code'))
  .map((template) => template.code);

function toMessage(row: MessageRow): SavedMessage {
  return {
    id: row.id,
    queuedAt: row.queued_at.toISOString(),
    finishedAt: row.finished_at.toISOString(),
    channel: row.channel,
    templateCode: row.template_code,
    recipient: row.recipient_masked,
    status: row.status,
    provider: row.provider,
    providerMessageId: row.provider_message_id,
    errorCode: row.error_code,
    subject: row.subject,
    text: row.message_text,
    textState: row.text_state,
    codeEndsAt: row.code_ends_at?.toISOString() ?? null,
  };
}

// The messages to each recipient of the list (normal form, see normalizeRecipient), at most
// MESSAGE_LIMIT. `now` is the clock of the service: the clock of the database has no effect. 1
// statement with parameters.
export async function searchMessages(
  db: Kysely<unknown> | Transaction<unknown>,
  recipients: readonly string[],
  now: Date,
): Promise<MessageSearchResult> {
  const result = await sql<MessageRow>`
    select id::text as id, queued_at, finished_at, channel, template_code, recipient_masked, status,
      provider, provider_message_id, error_code,
      case when code_ended then subject end as subject,
      case when code_ended then message_text end as message_text,
      case when message_text is null then 'not_saved'
        when code_ended then 'shown'
        else 'code_live' end as text_state,
      case when message_text is not null and not code_ended then shows_from end as code_ends_at
    from (
      select m.*, t.shows_from,
        case when t.shows_from is null then m.template_code = any(${[...NO_CODE_TEMPLATES]}::text[])
          else t.shows_from <= ${now}::timestamptz end as code_ended
      from public.notification_log m
      cross join lateral (
        select m.expires_at + make_interval(secs => ${CODE_MARGIN_SECONDS}) as shows_from
      ) t
      where m.recipient = any(${[...recipients]}::text[])
      order by m.queued_at desc, m.id desc
      limit ${MESSAGE_LIMIT + 1}
    ) found
    order by queued_at desc, found.id desc`.execute(db);
  return {
    items: result.rows.slice(0, MESSAGE_LIMIT).map(toMessage),
    more: result.rows.length > MESSAGE_LIMIT,
  };
}
