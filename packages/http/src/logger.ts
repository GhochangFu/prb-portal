// The pino logger of the API, of the OTP service and of the worker (1 redaction rule for all
// loggers, R1-40). No secret goes to the log (design §16): the sensitive fields are replaced at
// each level of the logged object, and the request log has no headers and no query. A line in an
// active span has the trace fields trace_id, span_id and trace_flags (design §17.1).
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type DestinationStream, type Logger, type LoggerOptions, pino } from 'pino';
import { pinoHttp } from 'pino-http';
import { traceLogFields } from '@prb/telemetry';

export const LOGGER = Symbol('LOGGER');
const REDACTED = '[Redacted]';

const SENSITIVE_KEYS = new Set(['authorization', 'cookie', 'set-cookie']);
// A key that contains one of these parts (any case, without `-` and `_`) is hidden, for example
// aadhaarNumber, apiKey, x-api-key, private_key, centralDatabaseUrl, connectionString,
// recoveryCodes or totpCode. Not 'totp': the key totpEnabled is not a secret (the key totp is
// hidden by hasOtpWord).
const SENSITIVE_PARTS = [
  'password',
  'passphrase',
  'secret',
  'token',
  'aadhaar',
  'apikey',
  'privatekey',
  'credential',
  'databaseurl',
  'connectionstring',
  'recoverycode',
  'totpcode',
];
const MAX_DEPTH = 8;

// "otp" is a short word, so it must be a word of the key (otp, otpCode, mobileOtp, mobile_otp)
// or its start or end. Other keys that contain the letters o-t-p (slotPeriod, rootPath) stay.
function hasOtpWord(key: string): boolean {
  const k = key.toLowerCase();
  if (k.startsWith('otp') || k.endsWith('otp')) return true;
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/);
  return words.includes('otp');
}

function isSensitive(key: string): boolean {
  const k = key.toLowerCase();
  const joined = k.replace(/[-_]/g, '');
  return (
    SENSITIVE_KEYS.has(k) ||
    SENSITIVE_PARTS.some((part) => joined.includes(part)) ||
    hasOtpWord(key)
  );
}

// The fields of an error of PostgreSQL that can hold the values of a row or the text of a query
// (R1-35), for example detail "Key (mobile)=(...) already exists.". They are hidden in each error,
// also in an error inside another error. The code and the constraint name stay. The message stays too,
// except for a data error (see dataErrorTexts).
const ERROR_VALUE_KEYS = new Set(['detail', 'where', 'hint', 'internalquery']);

// The messages of the data errors of PostgreSQL (class 22) in an error, in its causes and in its
// fields. Such a message has the bad value, for example: invalid input syntax for type uuid: "...".
// The serializer of pino joins the message of a cause to the message and the stack of the outer
// error, so the logger replaces the text in each string of the error.
const DATA_ERROR = /^22[0-9A-Z]{3}$/;

function dataErrorTexts(value: unknown, seen = new Set<unknown>()): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => dataErrorTexts(item, seen));
  if (!(value instanceof Error) || seen.has(value)) return [];
  seen.add(value);
  const { code } = value as { code?: unknown };
  const own = typeof code === 'string' && DATA_ERROR.test(code) && value.message !== '';
  // cause and errors are not enumerable.
  const fields: unknown[] = Object.values(value);
  const inner = [value.cause, (value as { errors?: unknown }).errors, ...fields];
  return [...(own ? [value.message] : []), ...inner.flatMap((item) => dataErrorTexts(item, seen))];
}

function withoutTexts(text: string, texts: readonly string[]): string {
  return texts.reduce((left, part) => left.replaceAll(part, REDACTED), text);
}

// texts: undefined outside an error, else the texts to replace in the strings of the error.
function redactDeep(value: unknown, depth = 0, texts?: readonly string[]): unknown {
  if (typeof value === 'string') return withoutTexts(value, texts ?? []);
  if (value === null || typeof value !== 'object') return value;
  // An error is written as a plain object (message, stack, own fields), then redacted too.
  if (value instanceof Error) {
    const all = [...(texts ?? []), ...dataErrorTexts(value)];
    return redactDeep(pino.stdSerializers.err(value), depth, all);
  }
  // A Date has no own fields: write it as JSON does (an ISO string, or null for a bad date).
  if (value instanceof Date) return value.toJSON();
  if (depth >= MAX_DEPTH) return REDACTED;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, depth + 1, texts));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    const hidden =
      isSensitive(key) || (texts !== undefined && ERROR_VALUE_KEYS.has(key.toLowerCase()));
    out[key] = hidden ? REDACTED : redactDeep(v, depth + 1, texts);
  }
  return out;
}

// Only the method, the path (no query) and the status. No headers: they hold cookies and tokens.
const SAFE_SERIALIZERS = {
  req: (req: { method?: string; url?: string }) => ({
    method: req.method,
    path: (req.url ?? '').split('?')[0],
  }),
  res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
};

// The keys req and res keep their objects: their serializers below need the live request and
// response (for example res.headersSent), and they write only fields without secrets.
const SERIALIZED_KEYS = new Set(['req', 'res']);

function redactLogObject(object: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(object)) {
    if (SERIALIZED_KEYS.has(key)) out[key] = value;
    else out[key] = isSensitive(key) ? REDACTED : redactDeep(value, 1);
  }
  return out;
}

export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug';

export interface LoggerSettings {
  logLevel: LogLevel;
  // The fields of each log line: { group } for the API, { service: 'otp' } for the OTP service.
  base: Record<string, string>;
}

export function createLogger(settings: LoggerSettings, stream?: DestinationStream): Logger {
  const options: LoggerOptions = {
    level: settings.logLevel,
    base: settings.base,
    formatters: { log: redactLogObject },
    serializers: SAFE_SERIALIZERS,
    hooks: {
      // For an error with no text (also in the field err), pino writes the message of the error as
      // the text of the line. A line with a text of its own (msg) keeps it.
      logMethod(args, method) {
        const [first, text] = args as unknown[];
        const fields = first as { err?: unknown; msg?: unknown } | null | undefined;
        const error = first instanceof Error ? first : fields?.err;
        const isDefault =
          error instanceof Error && text === undefined && (first === error || !fields?.msg);
        const given = isDefault
          ? [first, withoutTexts(error.message, dataErrorTexts(error))]
          : args;
        Reflect.apply(method, this, given);
      },
    },
    // The trace fields of the active span; none outside a span.
    mixin: () => traceLogFields(),
  };
  return stream ? pino(options, stream) : pino(options);
}

const REQUEST_ID_HEADER = 'x-request-id';

// The request ID is always new (UUID v4). An ID from the caller is not used, because it is
// input that the caller controls (legacy problem 1).
export function createHttpLogger(logger: Logger) {
  return pinoHttp({
    logger,
    genReqId: (_req: IncomingMessage, res: ServerResponse) => {
      const id = randomUUID();
      res.setHeader(REQUEST_ID_HEADER, id);
      return id;
    },
    // Each log line of a request has the top-level field requestId.
    quietReqLogger: true,
    customAttributeKeys: { reqId: 'requestId' },
    // 5xx errors are logged one time, by the error filter, with the request ID.
    customLogLevel: (_req, res) => (res.statusCode >= 500 ? 'warn' : 'info'),
    serializers: SAFE_SERIALIZERS,
  });
}
