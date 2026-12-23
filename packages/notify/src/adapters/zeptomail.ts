// The ZeptoMail email adapter (R1-110, design 18), on the built-in fetch. Provider 'zeptomail'.
// The rules are from the ZeptoMail API document ("Email sending" and "Error codes", read on
// 2026-12-23). The adapter tries 1 time and follows no redirect: the key goes only to the address
// of the settings. A connection error, a timeout, or an answer 429 or 5xx throws
// TransientSendError with the message 'zeptomail_transient'. An answer 401 throws
// PermanentSendError with the code 'zeptomail_key_refused'. Each other answer that is not 2xx
// throws PermanentSendError with the message 'zeptomail_permanent'. A 2xx answer without the code
// EM_104 throws PermanentSendError with the code 'zeptomail_unexpected_answer': a retry could send
// the message again. No error has the key, the address, the text or the answer, and no error has a
// cause. The adapter never logs.
import { PermanentSendError, TransientSendError } from '../errors.js';
import type { EmailAdapter, EmailMessage } from './types.js';

// The time limit of the full call: the connection, the headers and the body.
export const ZEPTOMAIL_TIMEOUT_MS = 10_000;
// The adapter reads at most this count of bytes of an answer.
export const ZEPTOMAIL_ANSWER_MAX_BYTES = 65_536;

const EMAIL_PATH = '/v1.1/email';
// The code of an accepted message.
const ACCEPTED = 'EM_104';
// The answer is untrusted text: another request_id does not go to the notification_log row.
const REQUEST_ID = /^[A-Za-z0-9._-]{1,200}$/;

function transientError(): TransientSendError {
  return new TransientSendError('zeptomail_transient');
}

function unexpectedAnswer(): PermanentSendError {
  return new PermanentSendError('zeptomail_unexpected_answer', 'zeptomail_unexpected_answer');
}

// The error of an answer that is not 2xx. The status is sufficient.
function statusError(status: number): Error {
  if (status === 401) {
    return new PermanentSendError('zeptomail_key_refused', 'zeptomail_key_refused');
  }
  if (status === 429 || status >= 500) return transientError();
  return new PermanentSendError('zeptomail_permanent');
}

function requestBody(message: EmailMessage): string {
  return JSON.stringify({
    from: { address: message.from },
    to: [{ email_address: { address: message.to } }],
    subject: message.subject,
    textbody: message.text,
    track_clicks: false,
    track_opens: false,
    ...(message.reference === undefined ? {} : { client_reference: message.reference }),
  });
}

// The text of the answer. An answer that is too large closes the connection.
async function readAnswer(response: Response, controller: AbortController): Promise<string> {
  if (response.body === null) return '';
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    let chunk: Uint8Array | undefined;
    try {
      chunk = (await reader.read()).value;
    } catch {
      throw transientError();
    }
    if (chunk === undefined) return Buffer.concat(chunks).toString('utf8');
    size += chunk.length;
    if (size > ZEPTOMAIL_ANSWER_MAX_BYTES) {
      controller.abort();
      throw unexpectedAnswer();
    }
    chunks.push(chunk);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// The request_id of an accepted answer, or 'unknown' when it is not a simple ID.
function acceptedId(text: string): string {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    throw unexpectedAnswer();
  }
  if (!isObject(answer) || !Array.isArray(answer.data)) throw unexpectedAnswer();
  const first: unknown = answer.data[0];
  if (!isObject(first) || first.code !== ACCEPTED) throw unexpectedAnswer();
  const id = answer.request_id;
  return typeof id === 'string' && REQUEST_ID.test(id) ? id : 'unknown';
}

// baseUrl is an origin, with or without a `/` at the end. loadNotifyConfig checks its scheme.
export function createZeptomailEmailAdapter(options: {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
}): EmailAdapter & { readonly timeoutMs: number } {
  const url = `${options.baseUrl.replace(/\/+$/, '')}${EMAIL_PATH}`;
  const timeoutMs = options.timeoutMs ?? ZEPTOMAIL_TIMEOUT_MS;
  return {
    provider: 'zeptomail',
    timeoutMs,
    async send(message) {
      const controller = new AbortController();
      let response: Response;
      try {
        response = await fetch(url, {
          method: 'POST',
          redirect: 'manual',
          signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), controller.signal]),
          headers: {
            authorization: `Zoho-enczapikey ${options.apiKey}`,
            'content-type': 'application/json',
            accept: 'application/json',
          },
          body: requestBody(message),
        });
      } catch {
        throw transientError();
      }
      if (response.status < 200 || response.status > 299) {
        await response.body?.cancel().catch(() => undefined);
        throw statusError(response.status);
      }
      return { providerMessageId: acceptedId(await readAnswer(response, controller)) };
    },
  };
}
