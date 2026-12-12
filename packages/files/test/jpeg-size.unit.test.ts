import { describe, expect, it } from 'vitest';
import { MAX_JPEG_SIDE_PX, readJpegSize } from '../src/jpeg-size.js';
import { BOMB, J, JP, NOSOF, TRUNC } from '../src/test-support/index.js';

function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}

const SOF0 = segment(0xc0, [8, 0, 20, 0, 10, 1, 1, 0x11, 0]);

describe('readJpegSize', () => {
  it('TC-R1-15-55 the JPEG size comes from the SOF segment', () => {
    expect(readJpegSize(J(138, 177, 20480))).toEqual({ ok: true, widthPx: 138, heightPx: 177 });
    expect(readJpegSize(JP(350, 90, 10240))).toEqual({ ok: true, widthPx: 350, heightPx: 90 });
  });

  it('TC-R1-15-55 a JPEG with 3 APP segments before SOF0', () => {
    const bytes = Uint8Array.from([
      0xff,
      0xd8,
      ...segment(0xe0, [1, 2, 3]),
      ...segment(0xe1, [4, 5, 6, 7]),
      ...segment(0xe2, [8]),
      ...SOF0,
      0xff,
      0xd9,
    ]);
    expect(readJpegSize(bytes)).toEqual({ ok: true, widthPx: 10, heightPx: 20 });
  });

  it('TC-R1-15-55 BOMB gives 65000 x 65000 from the header in less than 50 ms', () => {
    const start = performance.now();
    const size = readJpegSize(BOMB);
    expect(performance.now() - start).toBeLessThan(50);
    expect(size).toEqual({ ok: true, widthPx: 65000, heightPx: 65000 });
    expect(65000).toBeGreaterThan(MAX_JPEG_SIDE_PX);
    expect(MAX_JPEG_SIDE_PX).toBe(16384);
  });

  it('TC-R1-15-55 TRUNC, NOSOF, a bad segment length and a start alone are not ok', () => {
    expect(readJpegSize(TRUNC)).toEqual({ ok: false });
    expect(readJpegSize(NOSOF)).toEqual({ ok: false });
    expect(readJpegSize(Uint8Array.from([0xff, 0xd8]))).toEqual({ ok: false });
    expect(readJpegSize(new Uint8Array())).toEqual({ ok: false });
    // A segment length that points after the end of the file.
    const long = [0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2, 3, 0xff, 0xd9];
    expect(readJpegSize(Uint8Array.from(long))).toEqual({ ok: false });
    // A segment length of less than 2.
    const short = [0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01, 0xff, 0xd9];
    expect(readJpegSize(Uint8Array.from(short))).toEqual({ ok: false });
  });

  it('TC-R1-15-55 the first bytes, the last bytes and the scan are checked', () => {
    const ok = [0xff, 0xd8, ...SOF0, 0xff, 0xd9];
    expect(readJpegSize(Uint8Array.from(ok)).ok).toBe(true);
    expect(readJpegSize(Uint8Array.from([0x00, ...ok.slice(1)]))).toEqual({ ok: false });
    expect(readJpegSize(Uint8Array.from(ok.slice(0, -1)))).toEqual({ ok: false });
    const sos = [0xff, 0xd8, ...segment(0xda, [1, 2]), ...SOF0, 0xff, 0xd9];
    expect(readJpegSize(Uint8Array.from(sos))).toEqual({ ok: false });
    const eoi = [0xff, 0xd8, 0xff, 0xd9, ...SOF0, 0xff, 0xd9];
    expect(readJpegSize(Uint8Array.from(eoi))).toEqual({ ok: false });
    const noMarker = [0xff, 0xd8, 0x00, 0x01, 0x00, 0x02, 0xff, 0xd9];
    expect(readJpegSize(Uint8Array.from(noMarker))).toEqual({ ok: false });
  });

  it('TC-R1-15-55 SOF1 and SOF2 are read, fill bytes and standalone markers are skipped', () => {
    const sof1 = segment(0xc1, [8, 0, 7, 0, 9, 1, 1, 0x11, 0]);
    const sof2 = segment(0xc2, [8, 0, 7, 0, 9, 1, 1, 0x11, 0]);
    for (const sof of [sof1, sof2]) {
      const bytes = [0xff, 0xd8, 0xff, 0xff, 0x01, 0xff, 0xd0, ...sof, 0xff, 0xd9];
      const withMarkers = [0xff, 0xd8, 0xff, 0x01, 0xff, 0xff, 0xd0, ...sof, 0xff, 0xd9];
      expect(readJpegSize(Uint8Array.from(bytes))).toEqual({ ok: true, widthPx: 9, heightPx: 7 });
      expect(readJpegSize(Uint8Array.from(withMarkers))).toEqual({
        ok: true,
        widthPx: 9,
        heightPx: 7,
      });
    }
  });

  it('TC-R1-15-55 a SOF with a zero side or a short SOF is not ok', () => {
    const zero = segment(0xc0, [8, 0, 0, 0, 10, 1, 1, 0x11, 0]);
    expect(readJpegSize(Uint8Array.from([0xff, 0xd8, ...zero, 0xff, 0xd9]))).toEqual({
      ok: false,
    });
    const tiny = segment(0xc0, [8, 0, 1]);
    expect(readJpegSize(Uint8Array.from([0xff, 0xd8, ...tiny, 0xff, 0xd9]))).toEqual({
      ok: false,
    });
  });
});
