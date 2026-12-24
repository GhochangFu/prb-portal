// The SMS relay adapter (R1-110, design 18), on http-post.ts. Provider 'relay'. The relay belongs
// to the owner's company. It has no login: it permits only the IP addresses on its list. The
// request format is that of the brief. The company team gave a sample of a success answer
// (2026-12-23). The shape of an error answer is not confirmed. The adapter tries 1 time and
// follows no redirect. A connection error, a timeout, or an answer 429 or 5xx throws
// TransientSendError with the message 'sms_relay_transient'. An answer 403 throws
// PermanentSendError with the code 'sms_relay_ip_refused'. Each other answer that is not 2xx throws
// PermanentSendError with the message 'sms_relay_permanent'. A 2xx answer without the status OK
// throws PermanentSendError with the code 'sms_relay_not_accepted': a retry could send the message
// again. With the status OK and a state of the number that is not success, it throws
// PermanentSendError with the code 'sms_relay_number_failed' (owner answer of 2026-12-23).
// No error has a cause, the number, the text, the address or the answer. The adapter never logs.
import { PermanentSendError, TransientSendError } from '../errors.js';
import { HTTP_TIMEOUT_MS, postJson } from './http-post.js';
import type { SmsAdapter, SmsMessage } from './types.js';

export const SMS_RELAY_TIMEOUT_MS = HTTP_TIMEOUT_MS;
// The only header that the adapter sends: the registered header of the Board.
export const SMS_RELAY_HEADER = 'WBPRBR';

const SMS_PATH = '/api/Notification/send-smsserv-php';
// The status of an accepted message.
const ACCEPTED = 'OK';
// The state of the number in an accepted message, in small letters.
const NUMBER_ACCEPTED = 'success';
// The answer is untrusted text: another msgid does not go to the notification_log row.
const MSGID = /^[A-Za-z0-9._-]{1,200}$/;
const UNKNOWN_ID = 'unknown';

function transientError(): TransientSendError {
  return new TransientSendError('sms_relay_transient');
}

function permanentError(): PermanentSendError {
  return new PermanentSendError('sms_relay_permanent');
}

function notAccepted(): PermanentSendError {
  return new PermanentSendError('sms_relay_not_accepted', 'sms_relay_not_accepted');
}

function numberFailed(): PermanentSendError {
  return new PermanentSendError('sms_relay_number_failed', 'sms_relay_number_failed');
}

// The error of an answer that is not 2xx. The status is sufficient.
function statusError(status: number): Error {
  if (status === 403) return new PermanentSendError('sms_relay_ip_refused', 'sms_relay_ip_refused');
  if (status === 429 || status >= 500) return transientError();
  return permanentError();
}

// The number in the form of the relay: '+91' and 10 digits give the 10 digits. The company team
// confirmed 10 digits (2026-12-23); the legacy code sent 91 and 10 digits. This function is the
// only place to change.
export function relayNumber(to: string): string {
  const digits = /^\+91([0-9]{10})$/.exec(to)?.[1];
  if (digits === undefined) throw permanentError();
  return digits;
}

function requestBody(message: SmsMessage, mobileNumbers: string): string {
  return JSON.stringify({
    Data: {
      senderId: `${message.header}#${message.dltTemplateId}#implicit`,
      template_id: null,
      message: message.text,
      mobileNumbers,
    },
  });
}

// A simple msgid as text. Else null.
function simpleId(msgid: unknown): string | null {
  if (typeof msgid === 'string') return MSGID.test(msgid) ? msgid : null;
  if (typeof msgid !== 'number' || !Number.isSafeInteger(msgid) || msgid < 0) return null;
  return String(msgid);
}

// The JSON object of a text. Else null.
function jsonObject(text: string): Record<string, unknown> | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

// data[0].status, or undefined when a part is missing. A send has 1 number, thus 1 element.
function numberState(data: unknown): unknown {
  const first: unknown = Array.isArray(data) ? data[0] : undefined;
  if (typeof first !== 'object' || first === null) return undefined;
  return (first as Record<string, unknown>).status ?? undefined;
}

// The msgid of an accepted answer. It throws when the relay did not accept the message. The ID is
// 'unknown' when it is not simple, or when it has the number: the ID goes to the notification_log
// row. This function is the only place that reads the answer shape. Of `data`, which has the mobile
// number, it compares only the state of the number, and no error has a value of it. An answer with
// no state (missing or null) is accepted: the status is OK, and the company team did not confirm
// the shape of an error answer.
function acceptedId(text: string, number: string): string {
  const answer = jsonObject(text);
  if (answer?.status !== ACCEPTED) throw notAccepted();
  const state = numberState(answer.data);
  if (
    state !== undefined &&
    (typeof state !== 'string' || state.toLowerCase() !== NUMBER_ACCEPTED)
  ) {
    throw numberFailed();
  }
  const id = simpleId(answer.msgid);
  return id === null || id.includes(number) ? UNKNOWN_ID : id;
}

// baseUrl is an origin, with or without a `/` at the end. loadNotifyConfig checks its scheme.
export function createSmsRelayAdapter(options: {
  baseUrl: string;
  timeoutMs?: number;
}): SmsAdapter & { readonly timeoutMs: number } {
  const url = `${options.baseUrl.replace(/\/+$/, '')}${SMS_PATH}`;
  const timeoutMs = options.timeoutMs ?? SMS_RELAY_TIMEOUT_MS;
  return {
    provider: 'relay',
    timeoutMs,
    async send(message) {
      if (!message.registered || message.header !== SMS_RELAY_HEADER) {
        throw new PermanentSendError('sms_template_not_registered', 'sms_template_not_registered');
      }
      const number = relayNumber(message.to);
      const result = await postJson({ url, body: requestBody(message, number), timeoutMs });
      switch (result.kind) {
        case 'no_answer':
          throw transientError();
        case 'status':
          throw statusError(result.status);
        case 'too_large':
          throw notAccepted();
        case 'answer':
          return { providerMessageId: acceptedId(result.text, number) };
      }
    },
  };
}
