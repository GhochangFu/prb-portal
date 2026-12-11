import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { sniffType } from '../src/sniff.js';
import { PRINT_LIMITS, PRINT_QUALITIES, makePrintCopy } from '../src/jobs/index.js';
import { BOMB, J, JC, JI, JX, PNG, TRUNC } from '../src/test-support/index.js';

// The markers of the segments before the scan, with the bytes of each segment.
function segments(bytes: Uint8Array): { marker: number; body: Uint8Array }[] {
  const found: { marker: number; body: Uint8Array }[] = [];
  let pos = 2;
  while (pos + 3 < bytes.length && bytes[pos] === 0xff) {
    const marker = bytes[pos + 1] ?? 0;
    const length = ((bytes[pos + 2] ?? 0) << 8) | (bytes[pos + 3] ?? 0);
    found.push({ marker, body: bytes.subarray(pos + 4, pos + 2 + length) });
    if (marker === 0xda) break;
    pos += 2 + length;
  }
  return found;
}

function text(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('latin1');
}

function expectPlain(bytes: Uint8Array, widthPx: number, heightPx: number): void {
  expect(sniffType(bytes)).toBe('image/jpeg');
  const found = segments(bytes);
  const markers = found.map((s) => s.marker);
  expect(markers).toContain(0xc0);
  expect(markers).not.toContain(0xc2);
  expect(markers).not.toContain(0xe1);
  expect(markers).not.toContain(0xe2);
  const sof = found.find((s) => s.marker === 0xc0)?.body;
  expect(sof?.[5]).toBe(3);
  expect(((sof?.[1] ?? 0) << 8) | (sof?.[2] ?? 0)).toBe(heightPx);
  expect(((sof?.[3] ?? 0) << 8) | (sof?.[4] ?? 0)).toBe(widthPx);
}

// A higher quality than the chosen one must not fit, or the chosen one is the first.
function expectFirstFit(source: Uint8Array, quality: number, limit: number): void {
  const index = PRINT_QUALITIES.indexOf(quality as (typeof PRINT_QUALITIES)[number]);
  expect(index).toBeGreaterThanOrEqual(0);
  if (index === 0) return;
  const raw = jpeg.decode(source, { useTArray: true, formatAsRGBA: true });
  const higher = jpeg.encode(raw, PRINT_QUALITIES[index - 1]);
  expect(higher.data.length).toBeGreaterThan(limit);
}

describe('makePrintCopy', () => {
  it('TC-R1-15-45 (encoder) the photo copy is a baseline JPEG of at most 25600 bytes', () => {
    const source = J(138, 177, 51200);
    const copy = makePrintCopy(source, 'photo');
    if (!copy.ok) throw new Error('The copy failed.');
    expectPlain(copy.bytes, 138, 177);
    expect(copy.widthPx).toBe(138);
    expect(copy.heightPx).toBe(177);
    expect(copy.bytes.length).toBeLessThanOrEqual(PRINT_LIMITS.photo);
    expect(PRINT_LIMITS.photo).toBe(25600);
    expectFirstFit(source, copy.quality, PRINT_LIMITS.photo);
  });

  it('TC-R1-15-46 (encoder) the signature copy is at most 10240 bytes', () => {
    const source = J(350, 90, 30720);
    const copy = makePrintCopy(source, 'signature');
    if (!copy.ok) throw new Error('The copy failed.');
    expectPlain(copy.bytes, 350, 90);
    expect(copy.bytes.length).toBeLessThanOrEqual(PRINT_LIMITS.signature);
    expect(PRINT_LIMITS.signature).toBe(10240);
    expectFirstFit(source, copy.quality, PRINT_LIMITS.signature);
  });

  it('TC-R1-15-52 (encoder) an EXIF, a CMYK and a P3 source give a plain copy', () => {
    for (const source of [JX(138, 177, 40000), JC(138, 177, 40000), JI(138, 177, 40000)]) {
      const copy = makePrintCopy(source, 'photo');
      if (!copy.ok) throw new Error('The copy failed.');
      expectPlain(copy.bytes, 138, 177);
      const all = text(copy.bytes);
      expect(all).not.toContain('TC-CAM');
      expect(all).not.toContain('Exif');
      expect(all).not.toContain('ICC_PROFILE');
      expect(copy.bytes.length).toBeLessThanOrEqual(PRINT_LIMITS.photo);
    }
  });

  it('TC-R1-15-45 (encoder) a truncated file, a bomb and a PNG are unreadable', () => {
    const before = process.memoryUsage().heapUsed;
    for (const source of [TRUNC, BOMB, PNG(100, 100, 5000)]) {
      expect(makePrintCopy(source, 'photo')).toEqual({ ok: false, code: 'unreadable' });
    }
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(80 * 1024 * 1024);
  });
});
