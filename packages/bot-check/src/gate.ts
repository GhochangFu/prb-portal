// The gate of the bot check (owner decision 2026-12-08): 10 requests for each IP address and 5 for
// each device in 600 s for each action need no challenge. Above a free limit, the request needs a
// solution that verifies. The device ID is the value of the device cookie.
import { randomBytes } from 'node:crypto';
import { ipLimitKey, windowNumber } from '@prb/notify';
import type { Redis } from 'ioredis';
import { keyedHash } from './challenge.js';
import type { BotCheckAction, BotCheckAdapter, IssuedChallenge } from './challenge.js';
import { hashKeyOf } from './config.js';
import type { BotCheckConfig } from './config.js';
import { botDeviceCounterKey, botIpCounterKey, createCounter } from './counters.js';
import { createFakeAdapter } from './fake.js';
import { createPowAdapter } from './pow.js';

// The prefix __Host- needs Secure, Path=/ and no Domain (owner review 2 M5, ASVS V3.4.4): a host
// of the parent domain cannot set the cookie.
export const DEVICE_COOKIE = '__Host-prb_device';
export const DEVICE_COOKIE_MAX_AGE_SECONDS = 31536000;

const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DEVICE_ID_BYTES = 32;
// The extra life of a counter after the end of its window. Only for the clean-up of Redis.
const CLEAN_UP_SECONDS = 60;

export type BotCheckResult =
  | { allowed: true; deviceId: string; newDevice: boolean }
  | { allowed: false; reason: 'required' | 'failed'; deviceId: string; newDevice: boolean };

export interface BotCheckGate {
  issue(action: BotCheckAction): IssuedChallenge;
  // Counts the request for the IP address and for the device, in 1 Lua script. When a counter is
  // above its free limit, the solution must verify. A deviceId that is not 43 characters of
  // [A-Za-z0-9_-] (or undefined) gives a new random device ID and newDevice true.
  check(input: {
    action: BotCheckAction;
    ip: string;
    deviceId: string | undefined;
    solution: unknown;
  }): Promise<BotCheckResult>;
}

function adapterOf(redis: Redis, config: BotCheckConfig, now: () => Date): BotCheckAdapter {
  const common = {
    redis,
    difficultyBits: config.difficultyBits,
    challengeTtlSeconds: config.challengeTtlSeconds,
    now,
  };
  if (config.adapter === 'fake') return createFakeAdapter(common);
  return createPowAdapter({ ...common, hmacKey: hashKeyOf(config) });
}

export function createBotCheckGate(deps: {
  redis: Redis;
  config: BotCheckConfig;
  adapter?: BotCheckAdapter; // default: the adapter of config.adapter
  now?: () => Date;
}): BotCheckGate {
  const { redis, config } = deps;
  const now = deps.now ?? (() => new Date());
  const hashKey = hashKeyOf(config);
  const adapter = deps.adapter ?? adapterOf(redis, config, now);
  const count = createCounter(redis);

  return {
    issue: (action) => adapter.issue(action),

    async check(input) {
      const known = input.deviceId !== undefined && DEVICE_ID_PATTERN.test(input.deviceId);
      const deviceId =
        known && input.deviceId !== undefined
          ? input.deviceId
          : randomBytes(DEVICE_ID_BYTES).toString('base64url');
      const newDevice = !known;
      // Throws NotifyError('invalid_ip') for a bad IP address, before a counter changes.
      const ipHash = keyedHash(hashKey, `ip:${ipLimitKey(input.ip)}`);
      const deviceHash = keyedHash(hashKey, `device:${deviceId}`);
      const window = windowNumber(now(), config.windowSeconds);
      const counts = await count(
        botIpCounterKey(input.action, ipHash, window),
        botDeviceCounterKey(input.action, deviceHash, window),
        config.windowSeconds + CLEAN_UP_SECONDS,
      );
      if (counts.ip <= config.ipFree && counts.device <= config.deviceFree) {
        return { allowed: true, deviceId, newDevice };
      }
      if (input.solution === undefined || input.solution === null) {
        return { allowed: false, reason: 'required', deviceId, newDevice };
      }
      if (!(await adapter.verify(input.action, input.solution))) {
        return { allowed: false, reason: 'failed', deviceId, newDevice };
      }
      return { allowed: true, deviceId, newDevice };
    },
  };
}
