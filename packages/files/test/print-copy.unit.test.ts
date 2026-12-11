import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { sniffType } from '../src/sniff.js';
import {
  PRINT_LIMITS,
  PRINT_QUALITIES,
  PRINT_QUALITY,
  PRINT_SIZES,
  makePrintCopy,
} from '../src/jobs/index.js';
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

// A source of 1 colour in the centre and another colour at the 2 sides (or top and bottom).
function bands(
  width: number,
  height: number,
  centre: { from: number; to: number; along: 'x' | 'y' },
): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = centre.along === 'x' ? x : y;
      const inside = at >= centre.from && at < centre.to;
      data.set(inside ? [0, 200, 0, 255] : [220, 0, 0, 255], (y * width + x) * 4);
    }
  }
  return jpeg.encode({ data, width, height }, 95).data;
}

// The mean of each colour of a copy.
function means(bytes: Uint8Array): { red: number; green: number } {
  const { data, width, height } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
  let red = 0;
  let green = 0;
  for (let i = 0; i < width * height; i += 1) {
    red += data[i * 4] ?? 0;
    green += data[i * 4 + 1] ?? 0;
  }
  return { red: red / (width * height), green: green / (width * height) };
}

// Pixels of noise only: the copy at quality 85 is larger than the limit.
function noise(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  let state = 12345;
  for (let i = 0; i < data.length; i += 1) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    data[i] = i % 4 === 3 ? 255 : state >>> 24;
  }
  return jpeg.encode({ data, width, height }, 100).data;
}

describe('makePrintCopy', () => {
  it('TC-R1-15-45 (encoder) the photo copy is a baseline JPEG of 138 x 177 px at quality 85', () => {
    expect(PRINT_SIZES.photo).toEqual({ widthPx: 138, heightPx: 177 });
    expect(PRINT_QUALITY).toBe(85);
    expect(PRINT_LIMITS.photo).toBe(25600);
    for (const source of [J(138, 177, 51200), J(276, 354, 120000), J(300, 300, 90000)]) {
      const copy = makePrintCopy(source, 'photo');
      if (!copy.ok) throw new Error('The copy failed.');
      expectPlain(copy.bytes, 138, 177);
      expect(copy).toMatchObject({ widthPx: 138, heightPx: 177, quality: 85 });
      expect(copy.bytes.length).toBeLessThanOrEqual(PRINT_LIMITS.photo);
    }
  });

  it('TC-R1-15-46 (encoder) the signature copy is 350 x 90 px at quality 85', () => {
    expect(PRINT_SIZES.signature).toEqual({ widthPx: 350, heightPx: 90 });
    expect(PRINT_LIMITS.signature).toBe(10240);
    for (const source of [J(350, 90, 30720), J(700, 180, 60000), J(500, 300, 60000)]) {
      const copy = makePrintCopy(source, 'signature');
      if (!copy.ok) throw new Error('The copy failed.');
      expectPlain(copy.bytes, 350, 90);
      expect(copy).toMatchObject({ widthPx: 350, heightPx: 90, quality: 85 });
      expect(copy.bytes.length).toBeLessThanOrEqual(PRINT_LIMITS.signature);
    }
  });

  it('TC-R1-15-45 (encoder) a source of 2000 px gives the fixed size, not print_too_large', () => {
    const photo = makePrintCopy(J(2000, 2000, 1_500_000), 'photo');
    if (!photo.ok) throw new Error(`The copy failed: ${photo.code}`);
    expectPlain(photo.bytes, 138, 177);
    expect(photo.bytes.length).toBeLessThanOrEqual(PRINT_LIMITS.photo);
    const signature = makePrintCopy(J(2000, 520, 600_000), 'signature');
    if (!signature.ok) throw new Error(`The copy failed: ${signature.code}`);
    expectPlain(signature.bytes, 350, 90);
    expect(signature.bytes.length).toBeLessThanOrEqual(PRINT_LIMITS.signature);
  });

  it('TC-R1-15-45 (encoder) the copy is the centre of the source at the print aspect ratio', () => {
    // 400 x 177: the centre 138 px are green, the sides red. The copy has only the centre.
    const wide = makePrintCopy(bands(400, 177, { from: 131, to: 269, along: 'x' }), 'photo');
    if (!wide.ok) throw new Error('The copy failed.');
    expect(means(wide.bytes).red).toBeLessThan(20);
    expect(means(wide.bytes).green).toBeGreaterThan(180);
    // 276 x 800: the centre 354 rows are green. The copy is half the size of that centre.
    const tall = makePrintCopy(bands(276, 800, { from: 223, to: 577, along: 'y' }), 'photo');
    if (!tall.ok) throw new Error('The copy failed.');
    expectPlain(tall.bytes, 138, 177);
    expect(means(tall.bytes).red).toBeLessThan(20);
    expect(means(tall.bytes).green).toBeGreaterThan(180);
  });

  it('TC-R1-15-45 (encoder) a copy over the limit at quality 85 gets the first lower quality that fits', () => {
    const source = noise(138, 177);
    const copy = makePrintCopy(source, 'photo');
    if (!copy.ok) throw new Error(`The copy failed: ${copy.code}`);
    expect(copy.quality).toBeLessThan(85);
    expect(copy.bytes.length).toBeLessThanOrEqual(PRINT_LIMITS.photo);
    expectFirstFit(source, copy.quality, PRINT_LIMITS.photo);
  });

  it('TC-R1-15-52 (encoder) an EXIF, a CMYK and a P3 source give a plain copy', () => {
    for (const source of [
      JX(138, 177, 40000),
      JC(138, 177, 40000),
      JI(138, 177, 40000),
      JX(276, 354, 90000),
      JC(276, 354, 90000),
      JI(276, 354, 90000),
    ]) {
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
