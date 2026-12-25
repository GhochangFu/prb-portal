// The HTTP parts that the API and the OTP service share (lead change L7): the logger with the
// redaction of the sensitive fields, the HTTP logger, the NestJS logger bridge, the error filter,
// the cookie helpers, the values of a request and the Origin rule. 1 copy keeps 1 redaction rule and 1 error body
// for all apps (design 16).
export { cookieText, cookieValue } from './cookies.js';
export { clientIpOf, requestIdOf } from './request.js';
export { SAFE_METHODS, isSafeMethod, originAllowed } from './origin.js';
export { CodedHttpException, SafeErrorFilter } from './error.filter.js';
export type {
  HttpErrorCode,
  HttpErrorDetails,
  HttpErrorLists,
  HttpFieldError,
} from './error.filter.js';
export { LOGGER, createHttpLogger, createLogger } from './logger.js';
export type { LoggerSettings, LogLevel } from './logger.js';
export { noStore } from './no-store.js';
export { PinoNestLogger } from './nest-logger.js';
export { httpTelemetry } from './telemetry.middleware.js';
