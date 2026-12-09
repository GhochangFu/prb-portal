import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/sha256.js';

const FIXTURES = new URL('./fixtures/', import.meta.url);

/** Bytes of a length, made with a fixed counter (no random source). */
function counterBytes(length: number, seed: number): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) {
    bytes[index] = (seed * 31 + index * 7 + (index >> 8)) & 0xff;
  }
  return bytes;
}

describe('sha256Hex', () => {
  it('TC-R1-10-19 (hash) the hash of minimal.canonical.json is the value of minimal.sha256', () => {
    const canonical = readFileSync(new URL('minimal.canonical.json', FIXTURES));
    const expected = readFileSync(new URL('minimal.sha256', FIXTURES), 'utf8').slice(0, 64);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex(new Uint8Array(canonical))).toBe(expected);
  });

  it('TC-R1-10-19 (hash) the known value of the empty input and of "abc"', () => {
    expect(sha256Hex(new Uint8Array([]))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(sha256Hex(new Uint8Array([0x61, 0x62, 0x63]))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('TC-R1-10-19 (hash) sha256Hex is equal to node:crypto for 200 inputs', () => {
    const lengths: number[] = [];
    for (let counter = 0; lengths.length < 194; counter += 1) {
      lengths.push((counter * 37) % 301);
    }
    lengths.push(55, 56, 63, 64, 65, 1_048_576);
    expect(lengths).toHaveLength(200);
    lengths.forEach((length, seed) => {
      const bytes = counterBytes(length, seed);
      const expected = createHash('sha256').update(bytes).digest('hex');
      expect(sha256Hex(bytes), `length ${String(length)}`).toBe(expected);
    });
  });
});
