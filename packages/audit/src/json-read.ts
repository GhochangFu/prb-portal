// The helpers that read the JSON of an object of the write-once store: a manifest of the daily
// copy (chain-check.ts) and an anchor object (anchors.ts).
import { JsonNumber, parseLossless } from './canonical-json.js';

export const SHA256_HEX = /^[0-9a-f]{64}$/;
const INTEGER = /^-?[0-9]+$/;
const INT8_MAX = 2n ** 63n - 1n;
const UTF8 = new TextDecoder('utf-8', { fatal: true });

// A seq of a copy: an integer JSON number from 1 to the highest bigint, or undefined.
export function seqOf(value: unknown): bigint | undefined {
  if (!(value instanceof JsonNumber) || !INTEGER.test(value.source)) return undefined;
  const seq = BigInt(value.source);
  return seq >= 1n && seq <= INT8_MAX ? seq : undefined;
}

// The bytes as UTF-8 text, or undefined when they are not UTF-8.
export function decode(bytes: Uint8Array): string | undefined {
  try {
    return UTF8.decode(bytes);
  } catch {
    return undefined;
  }
}

// The JSON object of the text, or undefined when the text is not one.
export function jsonObject(text: string): Record<string, unknown> | undefined {
  try {
    const value = parseLossless(text);
    const isObject =
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      !(value instanceof JsonNumber);
    return isObject ? value : undefined;
  } catch {
    return undefined;
  }
}
