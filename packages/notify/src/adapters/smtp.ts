// The SMTP email adapter (design 18), on nodemailer. Provider 'smtp'. A connection error, a
// timeout or an answer 4xx throws TransientSendError with the message 'smtp_transient'. An answer
// 5xx throws PermanentSendError with the message 'smtp_permanent'. With requireTls, a server
// without TLS throws PermanentSendError with the code and the message 'smtp_tls_required' (owner
// decision O15): a retry does not change the server. No error has the answer text, the URL or the
// password. The adapter never logs.
import { createTransport } from 'nodemailer';
import type { SMTPTransportOptions } from 'nodemailer';
import { PermanentSendError, TransientSendError } from '../errors.js';
import { EMAIL_FROM_NAME, type EmailAdapter } from './types.js';

// The time limits of the connection and of a quiet socket.
const CONNECTION_TIMEOUT_MS = 5000;
const SOCKET_TIMEOUT_MS = 10_000;

// The SMTP answer code of a nodemailer error, if the server answered.
function responseCode(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('responseCode' in error)) return undefined;
  return typeof error.responseCode === 'number' ? error.responseCode : undefined;
}

// The nodemailer code of an error: ETLS when the TLS handshake or STARTTLS failed.
function nodemailerCode(error: unknown): unknown {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return error.code;
}

// A new error with only a code: the error of nodemailer can hold the answer text or the URL. The
// TLS rule comes before the rule of the answer code: a server without STARTTLS can answer 5xx.
function cleanError(error: unknown): Error {
  if (nodemailerCode(error) === 'ETLS') {
    return new PermanentSendError('smtp_tls_required', 'smtp_tls_required');
  }
  const code = responseCode(error);
  if (code !== undefined && code >= 500 && code < 600) {
    return new PermanentSendError('smtp_permanent');
  }
  return new TransientSendError('smtp_transient');
}

// The TLS options. With requireTls (outside development and test): STARTTLS is required on a
// smtp: connection, and the certificate is checked, with TLS 1.2 or later. loadNotifyConfig
// refuses an SMTP_URL with a query, so the URL cannot change these options (lead change L11).
function tlsOptions(requireTls: boolean): SMTPTransportOptions {
  if (!requireTls) return { requireTLS: false };
  return {
    requireTLS: true,
    ignoreTLS: false,
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
  };
}

export function createSmtpEmailAdapter(options: {
  url: string;
  requireTls: boolean;
}): EmailAdapter & { close(): void } {
  const transport = createTransport({
    url: options.url,
    ...tlsOptions(options.requireTls),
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
          from: { address: message.from, name: EMAIL_FROM_NAME },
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
