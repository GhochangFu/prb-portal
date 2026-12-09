// The Aadhaar key ring (owner decision 2): the keys of the Aadhaar encryption with their key IDs,
// and the ID of the active key. The settings are AADHAAR_ENC_KEYS (`<id>:<base64>,...`) and
// AADHAAR_ENC_ACTIVE_KEY_ID. A bad setting gives a ConfigError that names the setting and a fixed
// rule text, never a value: a value can be a key.
import type { KeyObject } from 'node:crypto';
import { createSecretKey } from 'node:crypto';
import { inspect } from 'node:util';
import { ConfigError } from '@prb/config';

export const AADHAAR_KEY_ID_PATTERN = /^[a-z0-9]{1,16}$/;
export const AADHAAR_KEY_BYTES = 32;

const KEYS_SETTING = 'AADHAAR_ENC_KEYS';
const ACTIVE_SETTING = 'AADHAAR_ENC_ACTIVE_KEY_ID';

type KeyRule =
  | 'required'
  | 'empty'
  | 'item_form'
  | 'key_id_form'
  | 'key_id_duplicate'
  | 'not_base64'
  | 'key_length'
  | 'active_id_unknown';

// The ConfigError of @prb/config with the rule in the message. variables has only the setting.
class KeyRingConfigError extends ConfigError {
  readonly rule: KeyRule;

  constructor(setting: string, rule: KeyRule) {
    super([setting]);
    this.message = `${this.message} (${rule})`;
    this.rule = rule;
  }
}

// Set by the static block of AadhaarKeyRing: the only way to the keys.
let keyOfRing: (ring: AadhaarKeyRing, keyId: string) => KeyObject | undefined = () => undefined;

export class AadhaarKeyRing {
  readonly activeKeyId: string;
  // In the order of the setting.
  readonly keyIds: readonly string[];
  readonly #keys: ReadonlyMap<string, KeyObject>;

  static {
    keyOfRing = (ring, keyId) => ring.#keys.get(keyId);
  }

  constructor(keys: ReadonlyMap<string, KeyObject>, activeKeyId: string) {
    this.#keys = new Map(keys);
    this.activeKeyId = activeKeyId;
    this.keyIds = Object.freeze([...keys.keys()]);
  }

  has(keyId: string): boolean {
    return this.#keys.has(keyId);
  }

  // Only the key IDs: JSON.stringify and a log line never show a key.
  toJSON(): { activeKeyId: string; keyIds: readonly string[] } {
    return { activeKeyId: this.activeKeyId, keyIds: this.keyIds };
  }

  [inspect.custom](): { activeKeyId: string; keyIds: readonly string[] } {
    return this.toJSON();
  }
}

// The key of the key ID, or undefined. Only the code of this package calls it: the entry of the
// package does not export it.
export function ringKey(ring: AadhaarKeyRing, keyId: string): KeyObject | undefined {
  return keyOfRing(ring, keyId);
}

// For tests and for loadAadhaarKeyRing. Each key ID matches AADHAAR_KEY_ID_PATTERN, each key has
// 32 bytes, and the active ID is in the ring. The key bytes are copied.
export function createAadhaarKeyRing(
  keys: ReadonlyMap<string, Buffer>,
  activeKeyId: string,
): AadhaarKeyRing {
  if (keys.size === 0) throw new KeyRingConfigError(KEYS_SETTING, 'empty');
  const secretKeys = new Map<string, KeyObject>();
  for (const [keyId, bytes] of keys) {
    if (!AADHAAR_KEY_ID_PATTERN.test(keyId)) {
      throw new KeyRingConfigError(KEYS_SETTING, 'key_id_form');
    }
    if (bytes.length !== AADHAAR_KEY_BYTES) {
      throw new KeyRingConfigError(KEYS_SETTING, 'key_length');
    }
    secretKeys.set(keyId, createSecretKey(bytes));
  }
  if (!secretKeys.has(activeKeyId)) {
    throw new KeyRingConfigError(ACTIVE_SETTING, 'active_id_unknown');
  }
  return new AadhaarKeyRing(secretKeys, activeKeyId);
}

// The bytes of a canonical base64 text, or null.
function base64Bytes(text: string): Buffer | null {
  if (text === '') return null;
  const bytes = Buffer.from(text, 'base64');
  if (bytes.toString('base64') === text) return bytes;
  bytes.fill(0);
  return null;
}

// Reads AADHAAR_ENC_KEYS and AADHAAR_ENC_ACTIVE_KEY_ID. Throws the ConfigError of @prb/config.
export function loadAadhaarKeyRing(env: Record<string, string | undefined>): AadhaarKeyRing {
  const list = env[KEYS_SETTING];
  const activeKeyId = env[ACTIVE_SETTING];
  if (list === undefined) throw new KeyRingConfigError(KEYS_SETTING, 'required');
  if (activeKeyId === undefined) throw new KeyRingConfigError(ACTIVE_SETTING, 'required');
  if (list === '') throw new KeyRingConfigError(KEYS_SETTING, 'empty');
  const keys = new Map<string, Buffer>();
  try {
    for (const item of list.split(',')) {
      const colon = item.indexOf(':');
      if (colon < 0) throw new KeyRingConfigError(KEYS_SETTING, 'item_form');
      const keyId = item.slice(0, colon);
      if (!AADHAAR_KEY_ID_PATTERN.test(keyId)) {
        throw new KeyRingConfigError(KEYS_SETTING, 'key_id_form');
      }
      if (keys.has(keyId)) throw new KeyRingConfigError(KEYS_SETTING, 'key_id_duplicate');
      const bytes = base64Bytes(item.slice(colon + 1));
      if (bytes === null) throw new KeyRingConfigError(KEYS_SETTING, 'not_base64');
      keys.set(keyId, bytes);
    }
    return createAadhaarKeyRing(keys, activeKeyId);
  } finally {
    // The ring has its own copies (KeyObject). Clear the decoded bytes.
    for (const bytes of keys.values()) bytes.fill(0);
  }
}
