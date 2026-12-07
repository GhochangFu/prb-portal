// The SMTP email adapter (design 18), on nodemailer. Provider 'smtp'. A connection error, a
// timeout or an answer 4xx throws TransientSendError with the message 'smtp_transient'. An answer
// 5xx throws PermanentSendError with the message 'smtp_permanent'. No error has the answer text,
// the URL or the password. The adapter never logs.
import { createTransport } from 'nodemailer';
import { PermanentSendError, TransientSendError } from '../errors.js';
import type { EmailAdapter } from './types.js';

// The time limits of the connection and of a quiet socket.
const CONNECTION_TIMEOUT_MS = 5000;
const SOCKET_TIMEOUT_MS = 10_000;

// The SMTP answer code of a nodemailer error, if the server answered.
function responseCode(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('responseCode' in error)) return undefined;
  return typeof error.responseCode === 'number' ? error.responseCode : undefined;
}

// A new error with only a code: the error of nodemailer can hold the answer text or the URL.
function cleanError(error: unknown): Error {
  const code = responseCode(error);
  if (code !== undefined && code >= 500 && code < 600) {
    return new PermanentSendError('smtp_permanent');
  }
  return new TransientSendError('smtp_transient');
}

export function createSmtpEmailAdapter(options: { url: string }): EmailAdapter & { close(): void } {
  const transport = createTransport({
    url: options.url,
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: CONNECTION_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
    logger: false,
    debug: false,
  });
  return {
    provider: 'smtp',
    async send(message) {
      let info: { messageId: string };
      try {
        info = await transport.sendMail({
          from: message.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
        });
      } catch (error) {
        throw cleanError(error);
      }
      return { providerMessageId: info.messageId };
    },
    close() {
      transport.close();
    },
  };
}
