// The pino logger of the API and of the OTP service. No secret goes to the log (design §16): the
// sensitive fields are replaced at each level of the logged object, and the request log has no
// headers and no query.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type DestinationStream, type Logger, pino } from 'pino';
import { pinoHttp } from 'pino-http';

export const LOGGER = Symbol('LOGGER');
const REDACTED = '[Redacted]';

const SENSITIVE_KEYS = new Set(['authorization', 'cookie', 'set-cookie']);
// A key that contains one of these parts (any case, without `-` and `_`) is hidden, for example
// aadhaarNumber, apiKey, x-api-key, private_key, centralDatabaseUrl or connectionString.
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

function redactDeep(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  // An error is written as a plain object (message, stack, own fields), then redacted too.
  if (value instanceof Error) return redactDeep(pino.stdSerializers.err(value), depth);
  // A Date has no own fields: write it as JSON does (an ISO string, or null for a bad date).
  if (value instanceof Date) return value.toJSON();
  if (depth >= MAX_DEPTH) return REDACTED;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = isSensitive(key) ? REDACTED : redactDeep(v, depth + 1);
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
  const options = {
    level: settings.logLevel,
    base: settings.base,
    formatters: { log: redactLogObject },
    serializers: SAFE_SERIALIZERS,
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
