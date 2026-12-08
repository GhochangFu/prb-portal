// The steps of the bot check on a route (pre-flight ruling S8 (c)). The OTP service and the
// candidate group call this function, so the 2 apps have the same rule, the same cookie, the same
// log line and the same error. The parameters do not depend on the web framework.
import { CodedHttpException, cookieText } from '@prb/http';
import type { BotCheckAction } from './challenge.js';
import { DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE_SECONDS } from './gate.js';
import type { BotCheckGate } from './gate.js';

export interface BotCheckRequest {
  action: BotCheckAction;
  ip: string; // the client address (clientIpOf of @prb/http)
  deviceId: string | undefined; // the value of the device cookie, or undefined
  solution: unknown; // the botCheck of the body: { challenge, nonce }, or undefined
}

export interface BotCheckEffects {
  requestId: string | null;
  logger: { info(fields: object, message: string): void };
  // Sets the header Set-Cookie of the answer.
  setCookie(text: string): void;
}

// Counts the request with the gate. A new device gets the device cookie, also when the request is
// refused. A refused request gives 1 log line (event bot_check_required or bot_check_failed,
// action, ip, requestId) and throws CodedHttpException(428, 'bot_check_required'). The log line
// has no device ID, no challenge and no nonce. Errors of the gate (Redis) go to the caller.
export async function enforceBotCheck(
  gate: BotCheckGate,
  request: BotCheckRequest,
  effects: BotCheckEffects,
): Promise<void> {
  const result = await gate.check(request);
  if (result.newDevice) {
    effects.setCookie(
      cookieText(DEVICE_COOKIE, result.deviceId, { maxAgeSeconds: DEVICE_COOKIE_MAX_AGE_SECONDS }),
    );
  }
  if (result.allowed) return;
  effects.logger.info(
    {
      event: `bot_check_${result.reason}`,
      action: request.action,
      ip: request.ip,
      requestId: effects.requestId,
    },
    'bot check',
  );
  throw new CodedHttpException(428, 'bot_check_required');
}
