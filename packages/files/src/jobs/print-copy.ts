// The print copy of an upload (R1-15 Task 10, design 12.1): a fixed pixel size and a fixed quality
// for print. The JPEG is decoded and the whole image is scaled with an area average to fit inside
// the print size (the aspect ratio is kept, nothing is cut); the free space is white (owner
// decision, PR #62). The new file has only the pixels: no EXIF, no ICC profile, no comment. jpeg-js is pure JavaScript, so the worker needs no native code.
import jpeg from 'jpeg-js';
import { MAX_JPEG_SIDE_PX, readJpegSize } from '../jpeg-size.js';

/** The pixel size of a print copy (the pixel sizes of the legacy system). The owner confirms them (OQ9). */
export const PRINT_SIZES = {
  photo: { widthPx: 138, heightPx: 177 },
  signature: { widthPx: 350, heightPx: 90 },
} as const;
/** The JPEG quality of a print copy. */
export const PRINT_QUALITY = 85;
/** The size limit of a print copy, in bytes: a safety cap. */
export const PRINT_LIMITS = { photo: 25600, signature: 10240 } as const;
/** The JPEG qualities to try when a copy is over the cap, from the fixed one. */
export const PRINT_QUALITIES = [PRINT_QUALITY, 80, 75, 70, 65, 60, 55, 50] as const;

export type PrintCopy =
  | { ok: true; bytes: Uint8Array; quality: number; widthPx: number; heightPx: number }
  | { ok: false; code: 'unreadable' | 'print_too_large' };

const UNREADABLE: PrintCopy = { ok: false, code: 'unreadable' };
// Limits of the decoder: it throws above them, before it allocates the pixels.
const DECODE_LIMITS = { maxResolutionInMP: 4, maxMemoryUsageInMB: 64 } as const;

interface Span {
  first: number;
  weights: number[];
}

// For each of `count` new pixels: the old pixels in [start, start + length) that it covers, and
// the part of the new pixel that each one gives (the sum is 1).
function spans(start: number, length: number, count: number, limit: number): Span[] {
  const step = length / count;
  const result: Span[] = [];
  for (let n = 0; n < count; n += 1) {
    const from = start + n * step;
    const to = from + step;
    const first = Math.max(0, Math.floor(from));
    const last = Math.min(limit - 1, Math.ceil(to) - 1);
    const weights: number[] = [];
    for (let i = first; i <= last; i += 1) {
      weights.push(Math.max(0, Math.min(to, i + 1) - Math.max(from, i)) / step);
    }
    result.push({ first, weights });
  }
  return result;
}

// Scales the whole source to fit inside the print size (the aspect ratio is kept) and puts it in the
// middle of a white image of the print size (RGBA). Nothing is cut.
function resize(
  data: Uint8Array,
  width: number,
  height: number,
  target: { widthPx: number; heightPx: number },
): Uint8Array {
  const { widthPx, heightPx } = target;
  const scale = Math.min(widthPx / width, heightPx / height);
  // The size of the scaled image in whole pixels, and its place in the middle of the print size.
  const fitWidth = Math.max(1, Math.min(widthPx, Math.round(width * scale)));
  const fitHeight = Math.max(1, Math.min(heightPx, Math.round(height * scale)));
  const left = Math.floor((widthPx - fitWidth) / 2);
  const top = Math.floor((heightPx - fitHeight) / 2);
  const columns = spans(0, width, fitWidth, width);
  const rows = spans(0, height, fitHeight, height);
  // The rows first: each new row from the old rows that it covers, then the columns.
  const rowPass = new Float32Array(width * fitHeight * 3);
  rows.forEach(({ first, weights }, y) => {
    weights.forEach((weight, k) => {
      const from = (first + k) * width * 4;
      const to = y * width * 3;
      for (let x = 0; x < width; x += 1) {
        for (let c = 0; c < 3; c += 1) {
          rowPass[to + x * 3 + c] =
            (rowPass[to + x * 3 + c] ?? 0) + (data[from + x * 4 + c] ?? 0) * weight;
        }
      }
    });
  });
  // White everywhere first: the free space around the scaled image stays white.
  const out = new Uint8Array(widthPx * heightPx * 4).fill(255);
  for (let y = 0; y < fitHeight; y += 1) {
    columns.forEach(({ first, weights }, x) => {
      const sum = [0, 0, 0];
      weights.forEach((weight, k) => {
        const from = (y * width + first + k) * 3;
        for (let c = 0; c < 3; c += 1) sum[c] = (sum[c] ?? 0) + (rowPass[from + c] ?? 0) * weight;
      });
      const to = ((top + y) * widthPx + left + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        out[to + c] = Math.max(0, Math.min(255, Math.round(sum[c] ?? 0)));
      }
    });
  }
  return out;
}

/** Decodes the JPEG and makes the copy at the print size and quality. Never throws. */
export function makePrintCopy(source: Uint8Array, kind: 'photo' | 'signature'): PrintCopy {
  const size = readJpegSize(source);
  if (!size.ok || size.widthPx > MAX_JPEG_SIDE_PX || size.heightPx > MAX_JPEG_SIDE_PX) {
    return UNREADABLE;
  }
  try {
    const decoded = jpeg.decode(source, {
      useTArray: true,
      formatAsRGBA: true,
      tolerantDecoding: false,
      ...DECODE_LIMITS,
    });
    const target = PRINT_SIZES[kind];
    // Only the pixels go to the encoder, so no EXIF or comment goes to the copy.
    const data = resize(decoded.data, decoded.width, decoded.height, target);
    const limit = PRINT_LIMITS[kind];
    for (const quality of PRINT_QUALITIES) {
      const bytes = jpeg.encode(
        { data, width: target.widthPx, height: target.heightPx },
        quality,
      ).data;
      if (bytes.length <= limit) {
        return { ok: true, bytes, quality, widthPx: target.widthPx, heightPx: target.heightPx };
      }
    }
    return { ok: false, code: 'print_too_large' };
  } catch {
    return UNREADABLE;
  }
}
