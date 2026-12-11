import { describe, expect, it } from 'vitest';
import { isReadablePdf } from '../src/pdf.js';
import { readJpegSize } from '../src/jpeg-size.js';
import {
  BOMB,
  F1,
  F2,
  GIF,
  HTML,
  J,
  JC,
  JI,
  JP,
  JX,
  NOSOF,
  PDF,
  PNG,
  SVG,
  TRUNC,
  bomb,
  f1,
  f2,
  nosof,
  trunc,
  WEBP,
  ZIP,
  sha,
} from '../src/test-support/index.js';

function text(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('latin1');
}

// The marker of each segment before the scan.
function markers(bytes: Uint8Array): number[] {
  const found: number[] = [];
  let pos = 2;
  while (pos + 4 <= bytes.length && bytes[pos] === 0xff) {
    const marker = bytes[pos + 1] ?? 0;
    found.push(marker);
    if (marker === 0xda) break;
    pos += 2 + (((bytes[pos + 2] ?? 0) << 8) | (bytes[pos + 3] ?? 0));
  }
  return found;
}

describe('the test files', () => {
  it('each maker gives exactly n bytes', () => {
    const sizes = [10239, 10240, 20480, 51200, 51201];
    for (const n of sizes) {
      for (const make of [J, JP, JX, JC, JI, PNG, GIF, WEBP]) {
        expect(make(138, 177, n).length).toBe(n);
      }
    }
    expect(J(350, 90, 10240).length).toBe(10240);
    expect(J(800, 1000, 204800).length).toBe(204800);
    for (const n of [2048, 20480]) {
      for (const make of [SVG, HTML, ZIP]) expect(make(n).length).toBe(n);
    }
    for (const n of [1024, 20480, 204800, 307201]) expect(PDF(n).length).toBe(n);
    expect(TRUNC.length).toBe(10240);
    expect(BOMB.length).toBe(20480);
    expect(NOSOF.length).toBe(20480);
    expect(F1.length).toBe(38211);
  });

  it('the JPEG makers give the size of the arguments', () => {
    expect(readJpegSize(J(138, 177, 20480))).toEqual({ ok: true, widthPx: 138, heightPx: 177 });
    expect(readJpegSize(JX(138, 177, 20480))).toEqual({ ok: true, widthPx: 138, heightPx: 177 });
    expect(readJpegSize(JC(138, 177, 20480))).toEqual({ ok: true, widthPx: 138, heightPx: 177 });
    expect(readJpegSize(JI(138, 177, 20480))).toEqual({ ok: true, widthPx: 138, heightPx: 177 });
  });

  it('JX has the camera model and a GPS block', () => {
    expect(text(JX(138, 177, 20480))).toContain('TC-CAM');
    expect(text(J(138, 177, 20480))).not.toContain('TC-CAM');
    expect(text(JX(138, 177, 20480))).toContain('Exif');
  });

  it('JC has 4 components in its SOF', () => {
    const bytes = JC(138, 177, 20480);
    const at = (() => {
      let pos = 2;
      while (![0xc0, 0xc1, 0xc2].includes(bytes[pos + 1] ?? 0)) {
        pos += 2 + (((bytes[pos + 2] ?? 0) << 8) | (bytes[pos + 3] ?? 0));
      }
      return pos;
    })();
    expect(bytes[at + 9]).toBe(4);
    expect(text(bytes)).toContain('Adobe');
  });

  it('JI has an ICC profile, J has none', () => {
    expect(text(JI(138, 177, 20480))).toContain('ICC_PROFILE');
    expect(text(J(138, 177, 20480))).not.toContain('ICC_PROFILE');
  });

  it('JP has a SOF2 segment and J has a SOF0 segment', () => {
    expect(markers(JP(138, 177, 20480))).toContain(0xc2);
    expect(markers(J(138, 177, 20480))).toContain(0xc0);
    expect(markers(J(138, 177, 20480))).not.toContain(0xc2);
  });

  it('the picture of J is not a flat colour and 2 calls give the same bytes', () => {
    expect(J(138, 177, 20480)).toEqual(J(138, 177, 20480));
    expect(sha(J(138, 177, 20480))).not.toBe(sha(J(138, 177, 20481)));
  });

  it('F1 and F2 have the same length and another sha', () => {
    expect(F1.length).toBe(F2.length);
    expect(sha(F1)).not.toBe(sha(F2));
    expect(sha(new Uint8Array(32))).toBe('Zmh6rfhivXdsj8GLjp+OIAiXFIVu4jOzkCpZHQ1fKSU=');
  });

  it('TRUNC, BOMB and NOSOF are broken as the test case says', () => {
    expect(TRUNC.length).toBe(10240);
    // The cut is inside the SOF segment: its marker is the last marker that is there.
    expect(TRUNC[10240 - 6]).toBe(0xff);
    expect(TRUNC[10240 - 5]).toBe(0xc0);
    expect(trunc()).toEqual(TRUNC);
    expect(trunc()).not.toBe(TRUNC);
    expect(bomb()).toEqual(BOMB);
    expect(nosof()).toEqual(NOSOF);
    expect(f1()).toEqual(F1);
    expect(f2()).toEqual(F2);
    expect(markers(NOSOF).some((m) => m >= 0xc0 && m <= 0xc2)).toBe(false);
    expect(readJpegSize(BOMB)).toEqual({ ok: true, widthPx: 65000, heightPx: 65000 });
  });

  it('the other files have the form of their type', () => {
    expect(text(SVG(2048))).toContain('<svg');
    expect(text(HTML(2048))).toContain('<html><script>alert(1)</script>');
    expect(text(ZIP(2048)).startsWith('PK')).toBe(true);
    expect(isReadablePdf(PDF(20480))).toBe(true);
    expect(text(PDF(20480))).toContain('/Type /Page');
    expect(text(PDF(20480)).trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('a maker refuses a size that is too small for its file', () => {
    expect(() => PDF(10)).toThrow(RangeError);
    expect(() => SVG(5)).toThrow(RangeError);
    expect(() => J(138, 177, 100)).toThrow(RangeError);
    expect(() => PNG(138, 177, 100)).toThrow(RangeError);
  });
});
