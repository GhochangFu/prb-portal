// The print copy of an upload (R1-15 Task 10): the JPEG is decoded and encoded again at the same
// pixel size. The new file has only the pixels: no EXIF, no ICC profile, no comment. jpeg-js is
// pure JavaScript, so the worker needs no native code.
import jpeg from 'jpeg-js';
import { MAX_JPEG_SIDE_PX, readJpegSize } from '../jpeg-size.js';

/** The size limit of a print copy, in bytes. */
export const PRINT_LIMITS = { photo: 25600, signature: 10240 } as const;
/** The JPEG qualities to try, from the best one. */
export const PRINT_QUALITIES = [85, 80, 75, 70, 65, 60, 55, 50] as const;

export type PrintCopy =
  | { ok: true; bytes: Uint8Array; quality: number; widthPx: number; heightPx: number }
  | { ok: false; code: 'unreadable' | 'print_too_large' };

const UNREADABLE: PrintCopy = { ok: false, code: 'unreadable' };
// Limits of the decoder: it throws above them, before it allocates the pixels.
const DECODE_LIMITS = { maxResolutionInMP: 4, maxMemoryUsageInMB: 64 } as const;

/** Decodes the JPEG and encodes it again at the same pixel size. Never throws. */
export function makePrintCopy(source: Uint8Array, kind: 'photo' | 'signature'): PrintCopy {
  const size = readJpegSize(source);
  if (!size.ok || size.widthPx > MAX_JPEG_SIDE_PX || size.heightPx > MAX_JPEG_SIDE_PX) {
    return UNREADABLE;
  }
  try {
    const { width, height, data } = jpeg.decode(source, {
      useTArray: true,
      formatAsRGBA: true,
      tolerantDecoding: false,
      ...DECODE_LIMITS,
    });
    const limit = PRINT_LIMITS[kind];
    for (const quality of PRINT_QUALITIES) {
      // Only the pixels go to the encoder, so no EXIF or comment goes to the copy.
      const bytes = jpeg.encode({ data, width, height }, quality).data;
      if (bytes.length <= limit) {
        return { ok: true, bytes, quality, widthPx: width, heightPx: height };
      }
    }
    return { ok: false, code: 'print_too_large' };
  } catch {
    return UNREADABLE;
  }
}
