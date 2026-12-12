// The pixel size of a JPEG from the headers only. There is no decode, so a file with a very large
// size in its header costs no memory (TC-R1-15-24).
export const MAX_JPEG_SIDE_PX = 16384;

export type JpegSize = { ok: true; widthPx: number; heightPx: number } | { ok: false };

const NOT_OK: JpegSize = { ok: false };

// Markers with no length: TEM, RST0 to RST7.
function hasNoLength(marker: number): boolean {
  return marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);
}

/** A JPEG needs FFD8 at the start, FFD9 at the end and a SOF0, SOF1 or SOF2 before the scan. */
export function readJpegSize(bytes: Uint8Array): JpegSize {
  const end = bytes.length;
  if (end < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return NOT_OK;
  if (bytes[end - 2] !== 0xff || bytes[end - 1] !== 0xd9) return NOT_OK;
  let pos = 2;
  while (pos + 1 < end) {
    if (bytes[pos] !== 0xff) return NOT_OK;
    const marker = bytes[pos + 1] ?? 0;
    if (marker === 0xff) {
      pos += 1; // A fill byte.
      continue;
    }
    if (hasNoLength(marker)) {
      pos += 2;
      continue;
    }
    // The end of the image or the scan, before a SOF.
    if (marker === 0xd9 || marker === 0xda) return NOT_OK;
    if (pos + 4 > end) return NOT_OK;
    const length = ((bytes[pos + 2] ?? 0) << 8) | (bytes[pos + 3] ?? 0);
    if (length < 2 || pos + 2 + length > end) return NOT_OK;
    if (marker >= 0xc0 && marker <= 0xc2) {
      if (length < 8) return NOT_OK;
      const heightPx = ((bytes[pos + 5] ?? 0) << 8) | (bytes[pos + 6] ?? 0);
      const widthPx = ((bytes[pos + 7] ?? 0) << 8) | (bytes[pos + 8] ?? 0);
      if (widthPx === 0 || heightPx === 0) return NOT_OK;
      return { ok: true, widthPx, heightPx };
    }
    pos += 2 + length;
  }
  return NOT_OK;
}
