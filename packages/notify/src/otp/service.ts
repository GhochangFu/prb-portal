// The OTP service (design 5.2, 15, 16). Redis holds the OTP states, the limits for each recipient
// and each IP address, and the verification tokens. Each change of Redis is 1 atomic script. A
// key or a value holds only keyed hashes, never a code, a recipient, a token or an IP address. The
// service has no log call: a caller logs only the masked recipient.
import { createHmac, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { OtpConfig } from '../config.js';
import type { RecipientDirectory } from '../directory.js';
import { NotifyError } from '../errors.js';
import type { Notifier } from '../notifier.js';
import { CHANNELS, PURPOSES, normalizeRecipient, recipientHash } from '../recipient.js';
import type { Channel, Purpose } from '../recipient.js';
import { otpCodeFor, otpHash, otpHashMatches } from './code.js';
import {
  indianDay,
  otpCooldownKey,
  otpIpCounterKey,
  otpIpHash,
  otpRecipientCounterKey,
  otpRecipientDayCounterKey,
  otpStateKey,
  otpTokenKey,
  windowEnd,
  windowNumber,
} from './keys.js';
import { OTP_CONSUME_LUA, OTP_FINISH_LUA, OTP_REQUEST_LUA, OTP_TAKE_TRY_LUA } from './scripts.js';

export interface OtpTarget {
  purpose: Purpose;
  channel: Channel;
  recipient: string; // any accepted form
}

export type OtpRequestResult =
  | { status: 'accepted'; expiresInSeconds: number; resendAfterSeconds: number }
  // dayLimit: the recipient has no more codes in this Indian day (R1-122).
  | { status: 'limited'; retryAfterSeconds: number; dayLimit?: true };

export type OtpVerifyResult =
  | { verified: true; verificationToken: string }
  | { verified: false }
  | { status: 'limited'; retryAfterSeconds: number };

export interface OtpService {
  requestOtp(input: OtpTarget & { ip: string }): Promise<OtpRequestResult>;
  verifyOtp(input: OtpTarget & { code: string; ip: string }): Promise<OtpVerifyResult>;
  consumeVerification(input: OtpTarget & { token: string }): Promise<boolean>;
  // The same checks as consumeVerification (the binding and the end), but the token stays: a
  // caller can check a token before other rules and consume it after them.
  checkVerification(input: OtpTarget & { token: string }): Promise<boolean>;
}

type ScriptArg = string | number;

// The 4 commands that defineCommand adds to the Redis client.
interface OtpCommands {
  otpRequest(...args: ScriptArg[]): Promise<unknown>;
  otpTakeTry(...args: ScriptArg[]): Promise<unknown>;
  otpFinish(...args: ScriptArg[]): Promise<unknown>;
  otpConsume(...args: ScriptArg[]): Promise<unknown>;
}

const CODE_PATTERN = /^[0-9]{6}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const TOKEN_BYTES = 32;
// The length of an OTP hash. A decoy hash has the same length.
const HASH_BYTES = 32;
// The extra life of a key after the end of its value. Only for the clean-up of Redis.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;
const DAY_SECONDS = 86_400;

function defineOtpCommands(redis: Redis): OtpCommands {
  redis.defineCommand('otpRequest', { numberOfKeys: 5, lua: OTP_REQUEST_LUA });
  redis.defineCommand('otpTakeTry', { numberOfKeys: 2, lua: OTP_TAKE_TRY_LUA });
  redis.defineCommand('otpFinish', { numberOfKeys: 2, lua: OTP_FINISH_LUA });
  redis.defineCommand('otpConsume', { numberOfKeys: 1, lua: OTP_CONSUME_LUA });
  return redis as unknown as OtpCommands;
}

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

function resultList(result: unknown): unknown[] {
  if (!Array.isArray(result)) throw badResult();
  return result as unknown[];
}

function resultNumber(value: unknown): number {
  if (typeof value !== 'number') throw badResult();
  return value;
}

function retryAfter(waitMs: number): { status: 'limited'; retryAfterSeconds: number } {
  return { status: 'limited', retryAfterSeconds: Math.ceil(waitMs / MS) };
}

interface CheckedTarget {
  purpose: Purpose;
  channel: Channel;
  recipient: string; // the normal form
  recipientHash: string;
}

export function createOtpService(deps: {
  redis: Redis; // ioredis; the service adds its 4 commands to it
  config: OtpConfig;
  notifier: Notifier;
  directory: RecipientDirectory;
  now?: () => Date; // default the real time
}): OtpService {
  const { config, notifier, directory } = deps;
  const commands = defineOtpCommands(deps.redis);
  const now = deps.now ?? (() => new Date());
  const hmacKey = config.otpHmacKey;

  // Checks the purpose, the channel and the recipient. Throws NotifyError.
  function checkTarget(input: OtpTarget): CheckedTarget {
    const purpose: unknown = input.purpose;
    const channel: unknown = input.channel;
    if (!PURPOSES.some((known) => known === purpose)) throw new NotifyError('invalid_purpose');
    if (!CHANNELS.some((known) => known === channel)) throw new NotifyError('invalid_channel');
    const recipient = normalizeRecipient(input.channel, input.recipient);
    return {
      purpose: input.purpose,
      channel: input.channel,
      recipient,
      recipientHash: recipientHash(hmacKey, input.channel, recipient),
    };
  }

  function binding(target: CheckedTarget): string {
    return `${target.purpose}:${target.recipientHash}`;
  }

  function tokenHash(token: string): string {
    return createHmac('sha256', hmacKey).update(`token:${token}`).digest('hex');
  }

  return {
    async requestOtp(input) {
      const target = checkTarget(input);
      const ipHash = otpIpHash(hmacKey, input.ip);
      // Only the 2 password resets (candidate and staff) need an account. For an unknown
      // recipient, the service writes a state of the same form (a decoy) and gives the same
      // answer, but sends no message. The hash of a decoy is a random value, not the hash of a
      // code: no code can verify it.
      const send =
        target.purpose === 'password_reset' || target.purpose === 'staff_password_reset'
          ? await directory.hasAccount({ channel: target.channel, recipient: target.recipient })
          : true;
      // Also for a decoy: the work of the 2 cases stays the same.
      const code = otpCodeFor(config, target.purpose);
      const time = now();
      const nowMs = time.getTime();
      const expiresAt = nowMs + config.otpTtlSeconds * MS;
      const recipientWindow = windowNumber(time, config.recipientWindowSeconds);
      const ipWindow = windowNumber(time, config.ipWindowSeconds);
      const day = indianDay(time);
      const hash = send
        ? otpHash(hmacKey, { ...target, code }).toString('hex')
        : randomBytes(HASH_BYTES).toString('hex');
      const result = resultList(
        await commands.otpRequest(
          otpStateKey(target.purpose, target.recipientHash),
          otpCooldownKey(target.purpose, target.recipientHash),
          otpRecipientCounterKey(target.purpose, target.recipientHash, recipientWindow),
          otpIpCounterKey('req', ipHash, ipWindow),
          otpRecipientDayCounterKey(target.purpose, target.recipientHash, day.number),
          nowMs,
          nowMs + config.resendCooldownSeconds * MS,
          config.recipientLimit,
          windowEnd(recipientWindow, config.recipientWindowSeconds),
          config.ipLimit,
          windowEnd(ipWindow, config.ipWindowSeconds),
          hash,
          expiresAt,
          config.otpTtlSeconds + CLEAN_UP_SECONDS,
          config.resendCooldownSeconds + CLEAN_UP_SECONDS,
          config.recipientWindowSeconds + CLEAN_UP_SECONDS,
          config.ipWindowSeconds + CLEAN_UP_SECONDS,
          config.recipientDayLimit,
          day.endMs,
          DAY_SECONDS + CLEAN_UP_SECONDS,
        ),
      );
      if (resultNumber(result[0]) !== 1) {
        const limited = retryAfter(resultNumber(result[1]));
        return resultNumber(result[2]) === 1 ? { ...limited, dayLimit: true } : limited;
      }
      if (send) {
        await notifier.enqueue({
          templateCode: `otp_${target.purpose}_${target.channel}`,
          channel: target.channel,
          recipient: target.recipient,
          variables: { code },
          purpose: target.purpose,
          expiresAt: new Date(expiresAt),
        });
      }
      return {
        status: 'accepted',
        expiresInSeconds: config.otpTtlSeconds,
        resendAfterSeconds: config.resendCooldownSeconds,
      };
    },

    async verifyOtp(input) {
      const target = checkTarget(input);
      const code: unknown = input.code;
      if (typeof code !== 'string' || !CODE_PATTERN.test(code)) {
        throw new NotifyError('invalid_code');
      }
      const ipHash = otpIpHash(hmacKey, input.ip);
      const time = now();
      const nowMs = time.getTime();
      const ipWindow = windowNumber(time, config.verifyIpWindowSeconds);
      const stateKey = otpStateKey(target.purpose, target.recipientHash);
      const result = resultList(
        await commands.otpTakeTry(
          stateKey,
          otpIpCounterKey('verify', ipHash, ipWindow),
          nowMs,
          config.verifyIpLimit,
          windowEnd(ipWindow, config.verifyIpWindowSeconds),
          config.verifyIpWindowSeconds + CLEAN_UP_SECONDS,
          config.otpMaxTries,
        ),
      );
      if (result[0] === 'limited') return retryAfter(resultNumber(result[1]));
      if (result[0] !== 'try') return { verified: false };
      const storedHash = result[1];
      const last = resultNumber(result[2]);
      if (typeof storedHash !== 'string') throw badResult();
      if (!otpHashMatches(storedHash, otpHash(hmacKey, { ...target, code }))) {
        return { verified: false };
      }
      const verificationToken = randomBytes(TOKEN_BYTES).toString('base64url');
      const finished = await commands.otpFinish(
        stateKey,
        otpTokenKey(tokenHash(verificationToken)),
        storedHash,
        last,
        binding(target),
        nowMs + config.verificationTtlSeconds * MS,
        config.verificationTtlSeconds + CLEAN_UP_SECONDS,
      );
      if (resultNumber(finished) !== 1) return { verified: false };
      return { verified: true, verificationToken };
    },

    async consumeVerification(input) {
      const target = checkTarget(input);
      const token: unknown = input.token;
      if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return false;
      const result = await commands.otpConsume(
        otpTokenKey(tokenHash(token)),
        now().getTime(),
        binding(target),
      );
      return resultNumber(result) === 1;
    },

    async checkVerification(input) {
      const target = checkTarget(input);
      const token: unknown = input.token;
      if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return false;
      // 1 read command: no change of Redis.
      const [stored, expiresAt] = await deps.redis.hmget(
        otpTokenKey(tokenHash(token)),
        'binding',
        'expiresAt',
      );
      if (stored !== binding(target) || expiresAt === null) return false;
      return now().getTime() < Number(expiresAt);
    },
  };
}
