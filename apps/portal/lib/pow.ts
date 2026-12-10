// The solver of the bot check in the browser (planner decision P5): the proof of work of the pow
// adapter of @prb/bot-check. It finds the same nonce as solveChallenge of that package. It runs
// on the main thread in short time slices, so that the page stays usable (the CSP has no
// worker-src). A small SHA-256 on 32-bit words; no import.

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const INITIAL = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const BLOCK = 64;
const W = new Uint32Array(64);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

// Adds the 64-byte block of bytes at offset to the state.
function compress(state: Uint32Array, bytes: Uint8Array, offset: number): void {
  for (let i = 0; i < 16; i += 1) {
    const j = offset + i * 4;
    W[i] =
      ((bytes[j] ?? 0) << 24) |
      ((bytes[j + 1] ?? 0) << 16) |
      ((bytes[j + 2] ?? 0) << 8) |
      (bytes[j + 3] ?? 0);
  }
  for (let i = 16; i < 64; i += 1) {
    const w15 = W[i - 15] ?? 0;
    const w2 = W[i - 2] ?? 0;
    const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
    const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
    W[i] = ((W[i - 16] ?? 0) + s0 + (W[i - 7] ?? 0) + s1) | 0;
  }
  let a = state[0] ?? 0;
  let b = state[1] ?? 0;
  let c = state[2] ?? 0;
  let d = state[3] ?? 0;
  let e = state[4] ?? 0;
  let f = state[5] ?? 0;
  let g = state[6] ?? 0;
  let h = state[7] ?? 0;
  for (let i = 0; i < 64; i += 1) {
    const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const ch = (e & f) ^ (~e & g);
    const t1 = (h + s1 + ch + (K[i] ?? 0) + (W[i] ?? 0)) | 0;
    const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (s0 + maj) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  state[0] = ((state[0] ?? 0) + a) | 0;
  state[1] = ((state[1] ?? 0) + b) | 0;
  state[2] = ((state[2] ?? 0) + c) | 0;
  state[3] = ((state[3] ?? 0) + d) | 0;
  state[4] = ((state[4] ?? 0) + e) | 0;
  state[5] = ((state[5] ?? 0) + f) | 0;
  state[6] = ((state[6] ?? 0) + g) | 0;
  state[7] = ((state[7] ?? 0) + h) | 0;
}

// The last blocks of a message: the tail bytes, the byte 0x80, zeros and the bit length of the
// whole message (totalBytes) in 8 bytes. 1 block, or 2 blocks when the tail has 56 bytes or more.
function finish(state: Uint32Array, tail: Uint8Array, totalBytes: number): void {
  const blocks = tail.length + 9 > BLOCK ? 2 : 1;
  const last = new Uint8Array(blocks * BLOCK);
  last.set(tail);
  last[tail.length] = 0x80;
  const bits = totalBytes * 8;
  const end = last.length;
  // The high word of the bit length (the messages here are short, but the form is exact).
  const high = Math.floor(bits / 0x100000000);
  last[end - 8] = high >>> 24;
  last[end - 7] = (high >>> 16) & 0xff;
  last[end - 6] = (high >>> 8) & 0xff;
  last[end - 5] = high & 0xff;
  last[end - 4] = (bits >>> 24) & 0xff;
  last[end - 3] = (bits >>> 16) & 0xff;
  last[end - 2] = (bits >>> 8) & 0xff;
  last[end - 1] = bits & 0xff;
  for (let offset = 0; offset < last.length; offset += BLOCK) compress(state, last, offset);
}

function digestOf(state: Uint32Array): Uint8Array {
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i += 1) {
    const word = state[i] ?? 0;
    out[i * 4] = word >>> 24;
    out[i * 4 + 1] = (word >>> 16) & 0xff;
    out[i * 4 + 2] = (word >>> 8) & 0xff;
    out[i * 4 + 3] = word & 0xff;
  }
  return out;
}

/** The SHA-256 of the bytes: 32 bytes. */
export function sha256(bytes: Uint8Array): Uint8Array {
  const state = new Uint32Array(INITIAL);
  const full = Math.floor(bytes.length / BLOCK) * BLOCK;
  for (let offset = 0; offset < full; offset += BLOCK) compress(state, bytes, offset);
  finish(state, bytes.subarray(full), bytes.length);
  return digestOf(state);
}

/** True when the hash starts with the number of zero bits (as hasZeroBits of @prb/bot-check). */
export function hasLeadingZeroBits(hash: Uint8Array, bits: number): boolean {
  const fullBytes = Math.floor(bits / 8);
  for (let i = 0; i < fullBytes; i += 1) {
    if (hash[i] !== 0) return false;
  }
  const rest = bits % 8;
  return rest === 0 || (hash[fullBytes] ?? 0xff) >> (8 - rest) === 0;
}

/** The bits of the payload of `<payload>.<signature>`, 1 to 32; null for a bad form. */
export function challengeBits(challenge: string): number | null {
  const parts = challenge.split('.');
  if (parts.length !== 2) return null;
  let value: unknown;
  try {
    const base64 = (parts[0] ?? '').replaceAll('-', '+').replaceAll('_', '/');
    value = JSON.parse(atob(base64));
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { bits } = value as { bits?: unknown };
  if (typeof bits !== 'number' || !Number.isInteger(bits) || bits < 1 || bits > 32) return null;
  return bits;
}

function defaultPause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * The first n (from 0) for which SHA-256 of `<challenge>:<n.toString(36)>` starts with the zero
 * bits of the challenge: the same nonce as solveChallenge of @prb/bot-check. The loop works in
 * slices of sliceMs (default 12) and then calls pause (default: a setTimeout of 0). null: a bad
 * challenge, the signal aborted, or limitMs (default 60 000) ended.
 */
export async function solvePow(
  challenge: string,
  options?: {
    sliceMs?: number;
    limitMs?: number;
    signal?: AbortSignal;
    now?: () => number;
    pause?: () => Promise<void>;
  },
): Promise<string | null> {
  const bits = challengeBits(challenge);
  if (bits === null) return null;
  const sliceMs = options?.sliceMs ?? 12;
  const limitMs = options?.limitMs ?? 60_000;
  const now = options?.now ?? (() => Date.now());
  const pause = options?.pause ?? defaultPause;
  const signal = options?.signal;

  // The bytes of `<challenge>:` go 1 time through the full blocks; each nonce needs only the
  // last 1 or 2 blocks.
  const prefix = new TextEncoder().encode(`${challenge}:`);
  const full = Math.floor(prefix.length / BLOCK) * BLOCK;
  const middle = new Uint32Array(INITIAL);
  for (let offset = 0; offset < full; offset += BLOCK) compress(middle, prefix, offset);
  const head = prefix.subarray(full);
  const tail = new Uint8Array(head.length + 16);
  tail.set(head);
  const state = new Uint32Array(8);

  const started = now();
  let n = 0;
  for (;;) {
    if (signal?.aborted === true || now() - started >= limitMs) return null;
    const sliceStart = now();
    do {
      const nonce = n.toString(36);
      for (let i = 0; i < nonce.length; i += 1) tail[head.length + i] = nonce.charCodeAt(i);
      state.set(middle);
      finish(state, tail.subarray(0, head.length + nonce.length), prefix.length + nonce.length);
      if (hasLeadingZeroBits(digestOf(state), bits)) return nonce;
      n += 1;
    } while (now() - sliceStart < sliceMs);
    await pause();
  }
}
