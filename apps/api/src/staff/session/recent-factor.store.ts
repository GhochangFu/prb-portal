// The time of the last second factor of each staff session in Redis (R1-105, reading 4): the create
// and the cancel of a contact change request need a second factor of less than 300 s before.
// staff:2f:recent:<h> holds the time in ms. Redis holds only the keyed hash of the session token.
// The mark is of 1 session: another session of the account, and the new session of a rotation, have
// no mark. The time decides; the life of the key (360 s) is only for the clean-up.
import { createHmac } from 'node:crypto';
import { CodedHttpException } from '@prb/http';
import type { Request } from 'express';
import type { Redis } from 'ioredis';
import { staffOf } from '../request.js';
import type { StaffRuntime } from '../staff.runtime.js';

export const STAFF_RECENT_FACTOR_SECONDS = 300;

export interface RecentFactorStore {
  // The session passed a second factor now.
  mark(sessionToken: string): Promise<void>;
  // false when there is no mark, when the mark is 300 s old or older, or when its value is not a
  // time. An error of Redis goes to the caller: it never counts as recent.
  isRecent(sessionToken: string): Promise<boolean>;
}

const MS = 1000;
const CLEAN_UP_SECONDS = 60;
const TIME_PATTERN = /^[0-9]{1,15}$/;

export function createRecentFactorStore(deps: {
  redis: Redis;
  hmacKey: string; // STAFF_SESSION_HMAC_KEY
  now: () => Date;
}): RecentFactorStore {
  const { redis, hmacKey, now } = deps;
  const keyOf = (token: string): string =>
    `staff:2f:recent:${createHmac('sha256', hmacKey).update(`recent:${token}`).digest('hex')}`;

  return {
    async mark(sessionToken) {
      const life = (STAFF_RECENT_FACTOR_SECONDS + CLEAN_UP_SECONDS) * MS;
      await redis.set(keyOf(sessionToken), String(now().getTime()), 'PX', life);
    },
    async isRecent(sessionToken) {
      const value = await redis.get(keyOf(sessionToken));
      if (value === null || !TIME_PATTERN.test(value)) return false;
      return now().getTime() - Number(value) < STAFF_RECENT_FACTOR_SECONDS * MS;
    },
  };
}

// The first step of an action that needs a recent second factor, before any read. Throws
// CodedHttpException (403 second_factor_required). The caller changes an error of Redis to 500.
export async function requireRecentFactor(runtime: StaffRuntime, req: Request): Promise<void> {
  if (!(await runtime.recentFactor.isRecent(staffOf(req).session.token))) {
    throw new CodedHttpException(403, 'second_factor_required');
  }
}
