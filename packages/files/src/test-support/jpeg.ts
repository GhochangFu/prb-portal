// Test pictures made with sharp: a colour gradient with seeded noise. sharp has only an async
// API, so a worker thread does the encoding and the maker waits for it (Atomics.wait). The makers
// are plain functions that give a Uint8Array of exactly n bytes, as the test cases write them.
import { createRequire } from 'node:module';
import { MessageChannel, Worker, receiveMessageOnPort } from 'node:worker_threads';

type Call = [method: string, ...args: unknown[]];
interface Job {
  raw: Uint8Array;
  width: number;
  height: number;
  calls: Call[];
}

// The worker runs the calls of a job on a sharp image and sends the bytes back.
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const sharp = require(workerData.sharpPath);
parentPort.on('message', async ({ port, flag, job }) => {
  try {
    let image = sharp(job.raw, { raw: { width: job.width, height: job.height, channels: 3 } });
    for (const [method, ...args] of job.calls) image = image[method](...args);
    const data = await image.toBuffer();
    port.postMessage({ ok: true, data: new Uint8Array(data) });
  } catch (error) {
    port.postMessage({ ok: false, message: String(error && error.message) });
  }
  Atomics.store(flag, 0, 1);
  Atomics.notify(flag, 0);
});
`;

let worker: Worker | undefined;

function encode(job: Job): Uint8Array {
  worker ??= new Worker(WORKER_SOURCE, {
    eval: true,
    workerData: { sharpPath: createRequire(import.meta.url).resolve('sharp') },
  });
  worker.unref();
  const flag = new Int32Array(new SharedArrayBuffer(4));
  const { port1, port2 } = new MessageChannel();
  worker.postMessage({ port: port2, flag, job }, [port2]);
  if (Atomics.wait(flag, 0, 0, 60_000) === 'timed-out') throw new Error('sharp did not answer.');
  const answer = receiveMessageOnPort(port1)?.message as
    { ok: true; data: Uint8Array } | { ok: false; message: string } | undefined;
  port1.close();
  if (answer === undefined || !answer.ok) {
    throw new Error(`sharp failed: ${answer?.ok === false ? answer.message : 'no answer'}`);
  }
  return answer.data;
}

// A seeded generator (mulberry32): the same arguments give the same bytes.
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// RGB pixels: a gradient with small noise.
function pixels(width: number, height: number, seed: number): Uint8Array {
  const next = random(seed * 7919 + width * 31 + height);
  const raw = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 3;
      const base = [(x / width) * 255, (y / height) * 255, ((x + y) / (width + height)) * 255];
      base.forEach((value, c) => {
        raw[at + c] = Math.max(0, Math.min(255, Math.round(value + (next() - 0.5) * 12)));
      });
    }
  }
  return raw;
}

const cache = new Map<string, Uint8Array>();

// A made file is cached by its arguments. The caller gets a copy, so a test can change its bytes.
function cached(key: string, make: () => Uint8Array): Uint8Array {
  let bytes = cache.get(key);
  if (bytes === undefined) {
    bytes = make();
    cache.set(key, bytes);
  }
  return bytes.slice();
}

function tooSmall(what: string, n: number): RangeError {
  return new RangeError(`A ${what} of ${String(n)} bytes is too small.`);
}

// The first picture of the ladder that is at most n bytes and that can be filled to n bytes.
function fit(
  n: number,
  width: number,
  height: number,
  seed: number,
  ladder: Call[][],
  fillable: (rest: number) => boolean,
  what: string,
): Uint8Array {
  const raw = pixels(width, height, seed);
  for (const calls of ladder) {
    const bytes = encode({ raw, width, height, calls });
    if (bytes.length <= n && fillable(n - bytes.length)) return bytes;
  }
  throw tooSmall(what, n);
}

const QUALITIES = [92, 85, 80, 75, 70, 60, 50, 40, 30, 20, 10, 5, 1];
// A comment segment has 4 bytes at least.
const JPEG_FILL = (rest: number) => rest === 0 || rest >= 4;

function insertAfterStart(jpeg: Uint8Array, extra: Uint8Array): Uint8Array {
  const out = new Uint8Array(jpeg.length + extra.length);
  out.set(jpeg.subarray(0, 2));
  out.set(extra, 2);
  out.set(jpeg.subarray(2), 2 + extra.length);
  return out;
}

// COM segments (FFFE, each at most 65535 bytes with the marker) fill a JPEG to n bytes.
function comments(total: number): Uint8Array {
  const out = new Uint8Array(total);
  let at = 0;
  while (at < total) {
    let size = Math.min(total - at, 65535 + 2);
    // Never leave 1 to 3 bytes: no segment is so small.
    if (total - at - size > 0 && total - at - size < 4) size -= 4;
    const length = size - 2;
    out.set([0xff, 0xfe, length >> 8, length & 0xff], at);
    out.fill(0x20, at + 4, at + size);
    at += size;
  }
  return out;
}

function jpeg(
  n: number,
  width: number,
  height: number,
  seed: number,
  options: Call[],
  head?: Uint8Array,
): Uint8Array {
  const used = head?.length ?? 0;
  const ladder = QUALITIES.map((quality): Call[] => [
    ...options.filter(([m]) => m !== 'jpeg'),
    ['jpeg', { quality, ...(options.find(([m]) => m === 'jpeg')?.[1] as object | undefined) }],
  ]);
  const base = fit(n - used, width, height, seed, ladder, (r) => JPEG_FILL(r), 'JPEG');
  const withHead = head === undefined ? base : insertAfterStart(base, head);
  return insertAfterStart(withHead, comments(n - withHead.length));
}

function key(...parts: (string | number)[]): string {
  return parts.join(':');
}

/** A baseline JPEG, sRGB, w x h px, exactly n bytes. */
export function J(w: number, h: number, n: number, seed = 1): Uint8Array {
  return cached(key('J', w, h, n, seed), () => jpeg(n, w, h, seed, [['jpeg', {}]]));
}

/** The same picture as a progressive JPEG (a SOF2 segment). */
export function JP(w: number, h: number, n: number): Uint8Array {
  return cached(key('JP', w, h, n), () => jpeg(n, w, h, 1, [['jpeg', { progressive: true }]]));
}

// An EXIF segment (little-endian TIFF) with the model TC-CAM and the GPS 22.5726 N, 88.3639 E.
function exifSegment(): Uint8Array {
  const tiff = new Uint8Array(148);
  const view = new DataView(tiff.buffer);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    view.setUint16(at, tag, true);
    view.setUint16(at + 2, type, true);
    view.setUint32(at + 4, count, true);
    view.setUint32(at + 8, value, true);
  };
  tiff.set([0x49, 0x49, 0x2a, 0x00]);
  view.setUint32(4, 8, true);
  // IFD0 at 8: the model (text at 38) and the pointer to the GPS IFD (at 46).
  view.setUint16(8, 2, true);
  entry(10, 0x0110, 2, 7, 38);
  entry(22, 0x8825, 4, 1, 46);
  tiff.set(new TextEncoder().encode('TC-CAM'), 38);
  // GPS IFD at 46: the 2 references inline, the 2 rational triples at 100 and 124.
  view.setUint16(46, 4, true);
  entry(48, 0x0001, 2, 2, 0x4e); // "N"
  entry(60, 0x0002, 5, 3, 100);
  entry(72, 0x0003, 2, 2, 0x45); // "E"
  entry(84, 0x0004, 5, 3, 124);
  const rationals = (at: number, values: [number, number][]) => {
    values.forEach(([num, den], i) => {
      view.setUint32(at + i * 8, num, true);
      view.setUint32(at + i * 8 + 4, den, true);
    });
  };
  rationals(100, [
    [22, 1],
    [34, 1],
    [2136, 100],
  ]);
  rationals(124, [
    [88, 1],
    [21, 1],
    [5004, 100],
  ]);
  const body = new Uint8Array(6 + tiff.length);
  body.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);
  body.set(tiff, 6);
  const length = body.length + 2;
  const segment = new Uint8Array(2 + length);
  segment.set([0xff, 0xe1, length >> 8, length & 0xff]);
  segment.set(body, 4);
  return segment;
}

/** A JPEG with an EXIF segment: GPS and the camera model TC-CAM. */
export function JX(w: number, h: number, n: number): Uint8Array {
  return cached(key('JX', w, h, n), () => jpeg(n, w, h, 1, [['jpeg', {}]], exifSegment()));
}

/** A CMYK JPEG (4 components, an Adobe segment). */
export function JC(w: number, h: number, n: number): Uint8Array {
  return cached(key('JC', w, h, n), () =>
    jpeg(n, w, h, 1, [
      ['toColourspace', 'cmyk'],
      ['jpeg', {}],
    ]),
  );
}

/** A JPEG with a Display P3 ICC profile. */
export function JI(w: number, h: number, n: number): Uint8Array {
  return cached(key('JI', w, h, n), () =>
    jpeg(n, w, h, 1, [
      ['withIccProfile', 'p3'],
      ['jpeg', {}],
    ]),
  );
}

// Bytes at the end of a picture of another format, up to n bytes.
function padded(bytes: Uint8Array, n: number): Uint8Array {
  const out = new Uint8Array(n);
  out.set(bytes);
  return out;
}

function picture(
  format: 'png' | 'gif' | 'webp',
  w: number,
  h: number,
  n: number,
  steps: object[],
): Uint8Array {
  return cached(key(format, w, h, n), () => {
    const ladder = steps.map((options): Call[] => [[format, options]]);
    return padded(
      fit(n, w, h, 1, ladder, () => true, format.toUpperCase()),
      n,
    );
  });
}

const COLOURS = [256, 128, 64, 32, 16, 8, 4, 2];

/** The same picture as a PNG (a palette), n bytes. */
export function PNG(w: number, h: number, n: number): Uint8Array {
  return picture(
    'png',
    w,
    h,
    n,
    COLOURS.map((colours) => ({ palette: true, colours })),
  );
}

/** The same picture as a GIF, n bytes. */
export function GIF(w: number, h: number, n: number): Uint8Array {
  return picture(
    'gif',
    w,
    h,
    n,
    COLOURS.map((colours) => ({ colours })),
  );
}

/** The same picture as a WebP, n bytes. */
export function WEBP(w: number, h: number, n: number): Uint8Array {
  return picture(
    'webp',
    w,
    h,
    n,
    QUALITIES.map((quality) => ({ quality })),
  );
}

// The segments of a JPEG before the scan: [marker, start, end].
function segments(bytes: Uint8Array): [number, number, number][] {
  const found: [number, number, number][] = [];
  let pos = 2;
  while (pos + 4 <= bytes.length && bytes[pos] === 0xff && bytes[pos + 1] !== 0xda) {
    const end = pos + 2 + (((bytes[pos + 2] ?? 0) << 8) | (bytes[pos + 3] ?? 0));
    found.push([bytes[pos + 1] ?? 0, pos, end]);
    pos = end;
  }
  return found;
}

function sofOf(bytes: Uint8Array): [number, number, number] {
  const sof = segments(bytes).find(([marker]) => marker >= 0xc0 && marker <= 0xc2);
  if (sof === undefined) throw new Error('The test JPEG has no SOF segment.');
  return sof;
}

const BASE = J(138, 177, 20480);

// The shared files below are made once. A test must not change them: f1() and the other
// functions give a copy for a test that changes the bytes.
/**
 * 10240 bytes of J(138,177,20480), cut inside the SOF segment (6 bytes of it are there): a cut
 * header. The comment fill is before the headers, so the cut comes after the fill.
 */
export const TRUNC: Uint8Array = (() => {
  const [, sofStart] = sofOf(BASE);
  const first = segments(BASE).find(([marker]) => marker !== 0xfe);
  if (first === undefined) throw new Error('The test JPEG has no header segment.');
  const head = BASE.subarray(first[1], sofStart + 6);
  const out = new Uint8Array(10240);
  out.set(BASE.subarray(0, 2));
  out.set(comments(10240 - 2 - head.length), 2);
  out.set(head, 10240 - head.length);
  return out;
})();

/** A JPEG of 20480 bytes whose SOF0 says 65000 x 65000 px. */
export const BOMB: Uint8Array = (() => {
  const bytes = BASE.slice();
  const [, start] = sofOf(bytes);
  bytes.set([65000 >> 8, 65000 & 0xff, 65000 >> 8, 65000 & 0xff], start + 5);
  return bytes;
})();

/** J(138,177,20480) with no SOF segment. A comment segment of the same length is in its place. */
export const NOSOF: Uint8Array = (() => {
  const bytes = BASE.slice();
  const [, start, end] = sofOf(bytes);
  bytes.set(comments(end - start), start);
  return bytes;
})();

/** J(138,177,38211), and the same size with other noise (another checksum). */
export const F1: Uint8Array = J(138, 177, 38211);
export const F2: Uint8Array = J(138, 177, 38211, 2);

// Copies of the shared files, for a test that changes the bytes.
export const trunc = (): Uint8Array => TRUNC.slice();
export const bomb = (): Uint8Array => BOMB.slice();
export const nosof = (): Uint8Array => NOSOF.slice();
export const f1 = (): Uint8Array => F1.slice();
export const f2 = (): Uint8Array => F2.slice();
