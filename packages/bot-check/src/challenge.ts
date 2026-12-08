// The challenge of the bot check (owner decision 2026-12-08): `<payload>.<signature>`. The payload
// is the base64url of a JSON text with the version, a random ID, the action, the end (epoch
// seconds) and the difficulty. The adapters (pow and fake) differ only in the signature and in the
// check of the nonce. A challenge is valid 1 time: a right verify writes a one-time mark in Redis.
import { createHmac, randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

// The login has the bot check too (owner answer Q16).
export const BOT_CHECK_ACTIONS = ['otp_request', 'registration', 'login'] as const;
export type BotCheckAction = (typeof BOT_CHECK_ACTIONS)[number];

export interface IssuedChallenge {
  challenge: string; // <payload>.<signature>
  difficultyBits: number;
  expiresInSeconds: number;
}

export interface BotCheckAdapter {
  // Writes nothing to Redis.
  issue(action: BotCheckAction): IssuedChallenge;
  // false for each fault. It never throws for a bad form. Redis errors are thrown.
  verify(action: BotCheckAction, solution: unknown): Promise<boolean>;
}

export interface ChallengePayload {
  v: 1;
  id: string; // a UUID v4
  action: BotCheckAction;
  exp: number; // epoch seconds
  bits: number;
}

const NONCE_PATTERN = /^[A-Za-z0-9]{1,32}$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// A challenge of the service has less than 300 characters. A longer text is refused before the
// HMAC.
const MAX_CHALLENGE_LENGTH = 512;
// The extra life of a mark after the end of its challenge. Only for the clean-up of Redis.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

// The hex HMAC-SHA256 of a text. The Redis keys hold only such hashes, never a clear value.
export function keyedHash(key: string, text: string): string {
  return createHmac('sha256', key).update(text).digest('hex');
}

// The clock in whole epoch seconds.
export function epochSeconds(now: Date): number {
  return Math.floor(now.getTime() / MS);
}

// The payload text: the keys in the fixed order.
function encodePayload(payload: ChallengePayload): string {
  const json = JSON.stringify({
    v: payload.v,
    id: payload.id,
    action: payload.action,
    exp: payload.exp,
    bits: payload.bits,
  });
  return Buffer.from(json, 'utf8').toString('base64url');
}

function isAction(value: unknown): value is BotCheckAction {
  return BOT_CHECK_ACTIONS.some((action) => action === value);
}

// The payload of a payload text, or null for a bad form. It never throws.
export function parsePayload(text: string): ChallengePayload | null {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { v, id, action, exp, bits } = value as Record<string, unknown>;
  if (v !== 1 || typeof id !== 'string' || !UUID_V4.test(id) || !isAction(action)) return null;
  if (typeof exp !== 'number' || !Number.isSafeInteger(exp)) return null;
  if (typeof bits !== 'number' || !Number.isInteger(bits) || bits < 1 || bits > 32) return null;
  return { v, id, action, exp, bits };
}

interface SolutionForm {
  challenge: string;
  payload: string;
  signature: string;
  nonce: string;
}

// The parts of a solution: an object with exactly the string fields challenge and nonce, a nonce
// of 1 to 32 characters of [A-Za-z0-9] and a challenge of 2 parts. Null for each other value.
function solutionForm(solution: unknown): SolutionForm | null {
  if (typeof solution !== 'object' || solution === null || Array.isArray(solution)) return null;
  const keys = Object.keys(solution);
  if (keys.length !== 2 || !keys.includes('challenge') || !keys.includes('nonce')) return null;
  const { challenge, nonce } = solution as Record<string, unknown>;
  if (typeof challenge !== 'string' || typeof nonce !== 'string') return null;
  if (!NONCE_PATTERN.test(nonce) || challenge.length > MAX_CHALLENGE_LENGTH) return null;
  const parts = challenge.split('.');
  if (parts.length !== 2) return null;
  const [payload = '', signature = ''] = parts;
  return { challenge, payload, signature, nonce };
}

// The parts that make an adapter: the signature and the check of the nonce.
export interface ChallengeRules {
  redis: Redis;
  markKey: string; // the key of the keyed hash of the mark
  difficultyBits: number;
  challengeTtlSeconds: number;
  now: () => Date;
  sign(payload: string): string;
  signatureMatches(payload: string, signature: string): boolean;
  solved(challenge: string, nonce: string, bits: number): boolean;
}

export function createChallengeAdapter(rules: ChallengeRules): BotCheckAdapter {
  return {
    issue(action) {
      const payload = encodePayload({
        v: 1,
        id: randomUUID(),
        action,
        exp: epochSeconds(rules.now()) + rules.challengeTtlSeconds,
        bits: rules.difficultyBits,
      });
      return {
        challenge: `${payload}.${rules.sign(payload)}`,
        difficultyBits: rules.difficultyBits,
        expiresInSeconds: rules.challengeTtlSeconds,
      };
    },

    async verify(action, solution) {
      const form = solutionForm(solution);
      if (form === null) return false;
      if (!rules.signatureMatches(form.payload, form.signature)) return false;
      const payload = parsePayload(form.payload);
      if (payload?.action !== action) return false;
      const clock = epochSeconds(rules.now());
      if (payload.exp <= clock) return false;
      if (!rules.solved(form.challenge, form.nonce, payload.bits)) return false;
      // The one-time mark. Of many right verifies of 1 challenge, exactly 1 sets it.
      const mark = `bot:used:${keyedHash(rules.markKey, `used:${payload.id}`)}`;
      const ttl = payload.exp + CLEAN_UP_SECONDS - clock;
      return (await rules.redis.set(mark, '1', 'EX', ttl, 'NX')) !== null;
    },
  };
}
