// The bot check of a route of the candidate group (design 16.1). A thin wrapper over
// enforceBotCheck of @prb/bot-check (pre-flight ruling S8 (c)): the gate steps, the log line and the
// error are there. This function only gives the values of the request: the client IP address, the
// device cookie and the request ID. It sets the device cookie with append, not setHeader: an
// answer can set more than 1 cookie.
import { DEVICE_COOKIE, enforceBotCheck as enforce, type BotCheckAction } from '@prb/bot-check';
import { clientIpOf, cookieValue, requestIdOf } from '@prb/http';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from './account.runtime.js';

// Sets the device cookie when the device is new. Writes the log line and throws
// CodedHttpException(428, 'bot_check_required') when the request is not allowed. An error of the
// gate (Redis) goes to the caller.
export function enforceBotCheck(
  runtime: AccountRuntime,
  logger: Logger,
  req: Request,
  res: Response,
  action: BotCheckAction,
  solution: unknown,
): Promise<void> {
  return enforce(
    runtime.botCheck,
    {
      action,
      ip: clientIpOf(req),
      deviceId: cookieValue(req.headers.cookie, DEVICE_COOKIE),
      solution,
    },
    {
      requestId: requestIdOf(req),
      logger,
      setCookie: (text) => res.append('Set-Cookie', text),
    },
  );
}
