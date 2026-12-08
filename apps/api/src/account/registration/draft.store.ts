// The registration drafts in Redis (owner decision 3, planner decision P13): the identity data of
// step 1 and the e-mail address of step 2, until the complete makes the account. A registrationId
// is 32 random bytes (base64url). Redis holds only the keyed hash of a registrationId, never the
// registrationId: reg:draft:<h> is a string with the JSON of the draft. The clock of the service
// decides the end (expiresAt in the value); the Redis TTL is the life plus 60 s, for the clean-up.
import { createHmac, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { DRAFT_SET_EMAIL_LUA } from './draft.scripts.js';

// The form of a registrationId: 43 characters of base64url (32 bytes).
export const REGISTRATION_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface RegistrationDraft {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email?: string;
  expiresAt: number; // epoch ms of the service clock
}

export interface DraftStore {
  create(draft: {
    name: string;
    dateOfBirth: string;
    mobile: string;
  }): Promise<{ registrationId: string; expiresInSeconds: number }>;
  read(registrationId: string): Promise<RegistrationDraft | undefined>; // undefined: no draft, or expiresAt <= now
  setEmail(registrationId: string, email: string): Promise<boolean>; // false: no draft (1 Lua script)
  claim(registrationId: string): Promise<RegistrationDraft | undefined>; // reads and deletes in 1 step
  restore(registrationId: string, draft: RegistrationDraft): Promise<void>; // SET NX, the old expiresAt
}

// The command that defineCommand adds to the Redis client.
interface DraftCommands {
  draftSetEmail(key: string, now: number, email: string): Promise<unknown>;
}

const ID_BYTES = 32;
// The extra life of a key after the end of the draft. Only for the clean-up of Redis.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

// An unexpected value in Redis. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

function field(value: unknown): string {
  if (typeof value !== 'string') throw badResult();
  return value;
}

// The draft of a stored JSON text. Throws for a value of another form.
function parseDraft(text: string): RegistrationDraft {
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null) throw badResult();
  const record = value as Record<string, unknown>;
  const { expiresAt, email } = record;
  if (typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt)) throw badResult();
  return {
    name: field(record.name),
    dateOfBirth: field(record.dateOfBirth),
    mobile: field(record.mobile),
    ...(email === undefined ? {} : { email: field(email) }),
    expiresAt,
  };
}

export function createDraftStore(deps: {
  redis: Redis;
  hmacKey: string;
  ttlSeconds: number;
  now: () => Date;
}): DraftStore {
  const { redis, hmacKey, ttlSeconds } = deps;
  redis.defineCommand('draftSetEmail', { numberOfKeys: 1, lua: DRAFT_SET_EMAIL_LUA });
  const commands = redis as unknown as DraftCommands;

  const draftKey = (registrationId: string): string =>
    `reg:draft:${createHmac('sha256', hmacKey).update(`registration:${registrationId}`).digest('hex')}`;
  const nowMs = (): number => deps.now().getTime();
  // A draft that has not ended, or undefined.
  const live = (text: string | null): RegistrationDraft | undefined => {
    if (text === null) return undefined;
    const draft = parseDraft(text);
    return draft.expiresAt <= nowMs() ? undefined : draft;
  };

  return {
    async create(draft) {
      const registrationId = randomBytes(ID_BYTES).toString('base64url');
      const value: RegistrationDraft = {
        name: draft.name,
        dateOfBirth: draft.dateOfBirth,
        mobile: draft.mobile,
        expiresAt: nowMs() + ttlSeconds * MS,
      };
      await redis.set(
        draftKey(registrationId),
        JSON.stringify(value),
        'EX',
        ttlSeconds + CLEAN_UP_SECONDS,
      );
      return { registrationId, expiresInSeconds: ttlSeconds };
    },

    async read(registrationId) {
      // A value of another form is never a registrationId: no Redis call.
      if (!REGISTRATION_ID_PATTERN.test(registrationId)) return undefined;
      return live(await redis.get(draftKey(registrationId)));
    },

    async setEmail(registrationId, email) {
      if (!REGISTRATION_ID_PATTERN.test(registrationId)) return false;
      const result = await commands.draftSetEmail(draftKey(registrationId), nowMs(), email);
      if (result !== 0 && result !== 1) throw badResult();
      return result === 1;
    },

    async claim(registrationId) {
      if (!REGISTRATION_ID_PATTERN.test(registrationId)) return undefined;
      return live(await redis.getdel(draftKey(registrationId)));
    },

    async restore(registrationId, draft) {
      if (!REGISTRATION_ID_PATTERN.test(registrationId)) return;
      // The draft keeps its end. A draft that has ended is not written again.
      const lifeMs = draft.expiresAt - nowMs();
      if (lifeMs <= 0) return;
      const value: RegistrationDraft = {
        name: draft.name,
        dateOfBirth: draft.dateOfBirth,
        mobile: draft.mobile,
        ...(draft.email === undefined ? {} : { email: draft.email }),
        expiresAt: draft.expiresAt,
      };
      await redis.set(
        draftKey(registrationId),
        JSON.stringify(value),
        'PX',
        lifeMs + CLEAN_UP_SECONDS * MS,
        'NX',
      );
    },
  };
}
