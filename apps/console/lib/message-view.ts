// The pure functions and types of the page Messages (R1-114). The admin group checks each value
// again. No 'server-only': the search form uses them in the browser. No log line: a search text is a
// candidate value.
import { normalEmail, normalMobile, type Checked } from './contact-view';
import { validateSearch } from './helpdesk-view';
import { MESSAGES_TEXT } from './message-text';

export const MESSAGES_PATH = '/messages';
export const MESSAGE_KINDS = ['mobile', 'email', 'application_no'] as const;
export const FIELD_KIND = 'message-kind';
export const FIELD_VALUE = 'message-value';

/** 1 saved message of the admin group. text null: textState gives the reason. */
export interface MessageItemView {
  id: string;
  queuedAt: string;
  finishedAt: string;
  channel: string;
  templateCode: string;
  recipient: string; // masked
  status: string;
  provider: string;
  providerMessageId: string | null;
  errorCode: string | null;
  subject: string | null;
  text: string | null;
  textState: string; // shown, code_live or not_saved
  codeEndsAt: string | null; // the text shows from this time
}

export interface MessageAnswerView {
  kind: string;
  applicationFound: boolean | null; // null: not a search by application number
  more: boolean;
  items: MessageItemView[]; // newest first
}

function normalApplicationNo(value: string): string | null {
  const checked = validateSearch({ kind: 'application_no', value, dateOfBirth: '' });
  return checked.ok ? (checked.body.value ?? null) : null;
}

const RULES = {
  mobile: [normalMobile, MESSAGES_TEXT.mobile],
  email: [normalEmail, MESSAGES_TEXT.email],
  application_no: [normalApplicationNo, MESSAGES_TEXT.applicationNo],
} as const;

/** The body for the admin group, or the error at its field. */
export function validateMessageSearch(form: { kind: string; value: string }): Checked {
  const kind = MESSAGE_KINDS.find((key) => key === form.kind);
  const fail = (field: string, message: string): Checked => ({
    ok: false,
    errors: [{ field, message }],
  });
  if (kind === undefined) return fail(FIELD_KIND, MESSAGES_TEXT.chooseKind);
  if (form.value.trim() === '') return fail(FIELD_VALUE, MESSAGES_TEXT.enterText);
  const [normalize, message] = RULES[kind];
  const value = normalize(form.value);
  return value === null ? fail(FIELD_VALUE, message) : { ok: true, body: { kind, value } };
}

/** true for a body with the form of an answer with 200. */
export function isMessageAnswer(body: unknown): body is MessageAnswerView {
  if (typeof body !== 'object' || body === null) return false;
  const answer = body as Record<string, unknown>;
  return (
    typeof answer.kind === 'string' &&
    typeof answer.more === 'boolean' &&
    Array.isArray(answer.items) &&
    answer.items.every((item) => typeof item === 'object' && item !== null)
  );
}
