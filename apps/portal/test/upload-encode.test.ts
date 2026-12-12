// The browser JPEG encoder of the upload step: the highest quality that fits, no padding.
import { describe, expect, it } from 'vitest';
import {
  BISECT_STEPS,
  BROWSER_QUALITIES,
  encodeWithinLimits,
} from '../components/apply/upload/encode.js';

const LIMITS = { minBytes: 10 * 1024, maxBytes: 50 * 1024 };

/** A fake encoder: the size of the blob for each quality is known. */
function fakeEncoder(sizeOf: (quality: number) => number) {
  const calls: number[] = [];
  const encode = (quality: number): Promise<Blob> => {
    calls.push(quality);
    return Promise.resolve(new Blob([new Uint8Array(sizeOf(quality))], { type: 'image/jpeg' }));
  };
  return { encode, calls };
}

describe('the browser JPEG encoder', () => {
  it('TC-R1-15-57 the encoder picks the highest quality that fits and never pads (a)', async () => {
    const fake = fakeEncoder((q) => (q === 0.92 ? 60000 : 48000));
    const result = await encodeWithinLimits(fake.encode, LIMITS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.quality).toBe(0.85);
    expect(result.blob.size).toBe(48000);
    expect(fake.calls).toStrictEqual([0.92, 0.85]);
  });

  it('TC-R1-15-57 a size below the minimum at 0.92 and at 1.0 stops with too_small and no padding (b)', async () => {
    const fake = fakeEncoder(() => 9000);
    expect(await encodeWithinLimits(fake.encode, LIMITS)).toStrictEqual({
      ok: false,
      code: 'too_small',
    });
    expect(fake.calls).toStrictEqual([0.92, 1]);
  });

  it('TC-R1-15-57 a size below the minimum at 0.92 tries quality 1.0 before too_small (d)', async () => {
    const fake = fakeEncoder((q) => (q === 1 ? 12000 : 9000));
    const result = await encodeWithinLimits(fake.encode, LIMITS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.quality).toBe(1);
    expect(result.blob.size).toBe(12000);
    expect(fake.calls).toStrictEqual([0.92, 1]);
  });

  it('TC-R1-15-57 a size below the minimum at 0.92 and above the maximum at 1.0 gives too_small after a search between them (e)', async () => {
    const fake = fakeEncoder((q) => (q === 1 ? 60000 : 9000));
    expect(await encodeWithinLimits(fake.encode, LIMITS)).toStrictEqual({
      ok: false,
      code: 'too_small',
    });
    expect(fake.calls.slice(0, 2)).toStrictEqual([0.92, 1]);
    // The search between 0.92 and 1.0: a few steps, each inside the gap.
    const searched = fake.calls.slice(2);
    expect(searched).toHaveLength(BISECT_STEPS);
    for (const q of searched) expect(q > 0.92 && q < 1).toBe(true);
  });

  it('TC-R1-15-57 a step above the maximum and the next below the minimum: the search between them finds a fit (f)', async () => {
    // 0.85 gives 60000 (too large), 0.8 gives 9000 (too small); 0.825 gives 30000.
    const fake = fakeEncoder((q) => (q >= 0.84 ? 60000 : q > 0.81 ? 30000 : 9000));
    const result = await encodeWithinLimits(fake.encode, LIMITS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.quality).toBeCloseTo(0.825, 6);
    expect(result.blob.size).toBe(30000);
    expect(fake.calls.slice(0, 3)).toStrictEqual([0.92, 0.85, 0.8]);
    expect(fake.calls).toHaveLength(4);
  });

  it('TC-R1-15-57 a gap with no fit inside stops with too_small after the search (g)', async () => {
    const fake = fakeEncoder((q) => (q >= 0.85 ? 60000 : 9000));
    expect(await encodeWithinLimits(fake.encode, LIMITS)).toStrictEqual({
      ok: false,
      code: 'too_small',
    });
    expect(fake.calls.slice(0, 3)).toStrictEqual([0.92, 0.85, 0.8]);
    const searched = fake.calls.slice(3);
    expect(searched).toHaveLength(BISECT_STEPS);
    for (const q of searched) expect(q > 0.8 && q < 0.85).toBe(true);
  });

  it('TC-R1-15-57 the qualities go down to 0.3 before too_large (h)', async () => {
    expect(BROWSER_QUALITIES.slice(-5)).toStrictEqual([0.5, 0.45, 0.4, 0.35, 0.3]);
    const fake = fakeEncoder((q) => (q > 0.36 ? 60000 : 40000));
    const result = await encodeWithinLimits(fake.encode, LIMITS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.quality).toBe(0.35);
  });

  it('TC-R1-15-57 a size above the maximum at each quality gives too_large (c)', async () => {
    const fake = fakeEncoder(() => 60000);
    expect(await encodeWithinLimits(fake.encode, LIMITS)).toStrictEqual({
      ok: false,
      code: 'too_large',
    });
    expect(fake.calls).toStrictEqual([...BROWSER_QUALITIES]);
    expect(fake.calls).toHaveLength(13);
    expect(fake.calls.at(-1)).toBe(0.3);
  });

  it('TC-R1-15-57 a size equal to a limit fits', async () => {
    const low = await encodeWithinLimits(fakeEncoder(() => LIMITS.minBytes).encode, LIMITS);
    const high = await encodeWithinLimits(fakeEncoder(() => LIMITS.maxBytes).encode, LIMITS);
    expect(low.ok && high.ok).toBe(true);
  });
});
