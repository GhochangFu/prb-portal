// The password hash (design 16.1, owner decision): Argon2id of node:crypto, no library. The stored
// text is '$argon2id$v=19$m=<m>,t=<t>,p=<p>$<salt>$<hash>', with standard base64 without '='.
// No error holds a password or a stored text.
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

export interface Argon2Params {
  memoryKib: number; // 19456
  timeCost: number; // 2
  parallelism: number; // 1
}

const SALT_BYTES = 16;
const HASH_BYTES = 32;
// One strict pattern for a stored text (pre-flight ruling S7). The version 19 is 0x13, the version
// of node:crypto.
const STORED_PATTERN =
  /^\$argon2id\$v=19\$m=(\d{1,7}),t=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9+/]{22,})\$([A-Za-z0-9+/]{43})$/;
// The limits of a stored text. node:crypto throws for a value out of its range (for example
// memory below 8 * parallelism): these limits stop such a call.
const MEMORY_MAX_KIB = 1_048_576;
const TIME_MAX = 10;
const PARALLELISM_MAX = 16;

interface StoredHash extends Argon2Params {
  salt: Buffer;
  hash: Buffer;
}

// true when the parameters are integers in the limits of a stored text.
function inLimits({ memoryKib, timeCost, parallelism }: Argon2Params): boolean {
  if (![memoryKib, timeCost, parallelism].every(Number.isInteger)) return false;
  if (parallelism < 1 || parallelism > PARALLELISM_MAX) return false;
  if (timeCost < 1 || timeCost > TIME_MAX) return false;
  return memoryKib >= 8 * parallelism && memoryKib <= MEMORY_MAX_KIB;
}

// The parts of a stored text, or null when it is not a full Argon2id text in the limits.
function parseStored(stored: string): StoredHash | null {
  const match = STORED_PATTERN.exec(stored);
  if (match === null) return null;
  const [, memory = '', time = '', lanes = '', salt = '', hash = ''] = match;
  const memoryKib = Number(memory);
  const timeCost = Number(time);
  const parallelism = Number(lanes);
  if (!inLimits({ memoryKib, timeCost, parallelism })) return null;
  return {
    memoryKib,
    timeCost,
    parallelism,
    salt: Buffer.from(salt, 'base64'),
    hash: Buffer.from(hash, 'base64'),
  };
}

function base64(bytes: Buffer): string {
  return bytes.toString('base64').replace(/=+$/, '');
}

// The Argon2id key of the password. node:crypto throws at once for a bad parameter: the promise
// rejects with a code, never with the password.
function derive(password: string, salt: Buffer, params: Argon2Params): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const fail = (cause: unknown): void => {
      reject(new Error('password_hash_failed', { cause }));
    };
    try {
      argon2(
        'argon2id',
        {
          message: password,
          nonce: salt,
          parallelism: params.parallelism,
          tagLength: HASH_BYTES,
          memory: params.memoryKib,
          passes: params.timeCost,
        },
        (error, key) => {
          if (error === null) resolve(key);
          else fail(error);
        },
      );
    } catch (error) {
      fail(error);
    }
  });
}

// '$argon2id$v=19$m=<m>,t=<t>,p=<p>$<salt>$<hash>': a new random salt of 16 bytes and a hash of 32
// bytes, each as standard base64 without '='. Parameters out of the limits of a stored text reject
// with 'password_hash_failed' before argon2: verifyPassword could not read such a hash.
export async function hashPassword(password: string, params: Argon2Params): Promise<string> {
  if (!inLimits(params)) throw new Error('password_hash_failed');
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(password, salt, params);
  const { memoryKib, timeCost, parallelism } = params;
  const head = `$argon2id$v=19$m=${memoryKib},t=${timeCost},p=${parallelism}`;
  return `${head}$${base64(salt)}$${base64(hash)}`;
}

// false for a wrong password and for each stored text that is not a full Argon2id text of this
// form. It never throws for a bad stored text, and no error holds the text.
export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  const parsed = parseStored(stored);
  if (parsed === null) return false;
  const hash = await derive(password, parsed.salt, parsed);
  return timingSafeEqual(hash, parsed.hash);
}

// true when the stored m or t is lower than params, or the stored p is not params.parallelism.
// A stored text that is not a full Argon2id text also needs a new hash.
export function needsRehash(stored: string, params: Argon2Params): boolean {
  const parsed = parseStored(stored);
  if (parsed === null) return true;
  return (
    parsed.memoryKib < params.memoryKib ||
    parsed.timeCost < params.timeCost ||
    parsed.parallelism !== params.parallelism
  );
}
