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

interface Pixels {
  data: Uint8Array;
  width: number;
}

function decoded(bytes: Uint8Array): Pixels {
  const { data, width } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
  return { data, width };
}

type Level = boolean | 'mid';
interface Colour {
  red: Level;
  green: Level;
  blue: Level;
}
const RED = { red: true, green: false, blue: false };
const GREEN = { red: false, green: true, blue: false };
const WHITE = { red: true, green: true, blue: true };

// The mean colour of a rectangle of a copy, as "high" (over 160) or "low" (under 60) per channel.
function area(pixels: Pixels, box: { x: number; y: number; w: number; h: number }): Colour {
  const sum = [0, 0, 0];
  for (let y = box.y; y < box.y + box.h; y += 1) {
    for (let x = box.x; x < box.x + box.w; x += 1) {
      for (let c = 0; c < 3; c += 1) {
        sum[c] = (sum[c] ?? 0) + (pixels.data[(y * pixels.width + x) * 4 + c] ?? 0);
      }
    }
  }
  const [r, g, b] = sum.map((v) => v / (box.w * box.h)) as [number, number, number];
  const level = (v: number): Level => (v > 160 ? true : v < 60 ? false : 'mid');
  return { red: level(r), green: level(g), blue: level(b) };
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

  it('TC-R1-15-45 (encoder) a signature of 350 x 63 px keeps its full width, with white bands top and bottom', () => {
    // 350 x 63: red 20 px at each side, green in the centre. Nothing is cut: the copy is the whole
    // source at 350 x 63 in the middle of 350 x 90, with white rows above and below.
    const copy = makePrintCopy(bands(350, 63, { from: 20, to: 330, along: 'x' }), 'signature');
    if (!copy.ok) throw new Error(`The copy failed: ${copy.code}`);
    expectPlain(copy.bytes, 350, 90);
    expect(copy.quality).toBe(85);
    expect(copy.bytes.length).toBeLessThanOrEqual(PRINT_LIMITS.signature);
    const pixels = decoded(copy.bytes);
    // The red sides are kept (full width), in the rows of the source.
    expect(area(pixels, { x: 2, y: 30, w: 14, h: 30 })).toMatchObject(RED);
    expect(area(pixels, { x: 334, y: 30, w: 14, h: 30 })).toMatchObject(RED);
    expect(area(pixels, { x: 100, y: 30, w: 150, h: 30 })).toMatchObject(GREEN);
    // White bands of about 13 rows top and bottom.
    expect(area(pixels, { x: 0, y: 0, w: 350, h: 11 })).toMatchObject(WHITE);
    expect(area(pixels, { x: 0, y: 79, w: 350, h: 11 })).toMatchObject(WHITE);
  });

  it('TC-R1-15-45 (encoder) a photo of another shape is scaled to fit inside, nothing cut, white padding', () => {
    // 300 x 200 (wide): scaled to 138 x 92, white rows above and below; the red sides are kept.
    const wide = makePrintCopy(bands(300, 200, { from: 30, to: 270, along: 'x' }), 'photo');
    if (!wide.ok) throw new Error(`The copy failed: ${wide.code}`);
    expectPlain(wide.bytes, 138, 177);
    const w = decoded(wide.bytes);
    expect(area(w, { x: 1, y: 70, w: 10, h: 36 })).toMatchObject(RED);
    expect(area(w, { x: 127, y: 70, w: 10, h: 36 })).toMatchObject(RED);
    expect(area(w, { x: 30, y: 70, w: 78, h: 36 })).toMatchObject(GREEN);
    expect(area(w, { x: 0, y: 0, w: 138, h: 38 })).toMatchObject(WHITE);
    expect(area(w, { x: 0, y: 139, w: 138, h: 38 })).toMatchObject(WHITE);
    // 200 x 200 (square): scaled to 138 x 138, white rows above and below; the red top and bottom
    // of the source are kept.
    const square = makePrintCopy(bands(200, 200, { from: 20, to: 180, along: 'y' }), 'photo');
    if (!square.ok) throw new Error(`The copy failed: ${square.code}`);
    expectPlain(square.bytes, 138, 177);
    const q = decoded(square.bytes);
    expect(area(q, { x: 10, y: 22, w: 118, h: 8 })).toMatchObject(RED);
    expect(area(q, { x: 10, y: 147, w: 118, h: 8 })).toMatchObject(RED);
    expect(area(q, { x: 10, y: 60, w: 118, h: 57 })).toMatchObject(GREEN);
    expect(area(q, { x: 0, y: 0, w: 138, h: 17 })).toMatchObject(WHITE);
    expect(area(q, { x: 0, y: 160, w: 138, h: 17 })).toMatchObject(WHITE);
    // 100 x 300 (tall): scaled to 59 x 177, white columns at the sides; the red top is kept.
    const tall = makePrintCopy(bands(100, 300, { from: 30, to: 300, along: 'y' }), 'photo');
    if (!tall.ok) throw new Error(`The copy failed: ${tall.code}`);
    expectPlain(tall.bytes, 138, 177);
    const t = decoded(tall.bytes);
    expect(area(t, { x: 45, y: 2, w: 48, h: 12 })).toMatchObject(RED);
    expect(area(t, { x: 45, y: 40, w: 48, h: 130 })).toMatchObject(GREEN);
    expect(area(t, { x: 0, y: 0, w: 36, h: 177 })).toMatchObject(WHITE);
    expect(area(t, { x: 102, y: 0, w: 36, h: 177 })).toMatchObject(WHITE);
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
