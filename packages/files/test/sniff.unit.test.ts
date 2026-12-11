import { describe, expect, it } from 'vitest';
import { sniffType } from '../src/sniff.js';
import {
  GIF,
  HTML,
  J,
  JC,
  JI,
  JP,
  JX,
  PDF,
  PNG,
  SVG,
  WEBP,
  ZIP,
} from '../src/test-support/index.js';

describe('sniffType', () => {
  it('TC-R1-15-54 the type comes from the bytes', () => {
    for (const file of [J(138, 177, 20480), JP(138, 177, 20480), JX(138, 177, 20480)]) {
      expect(sniffType(file)).toBe('image/jpeg');
    }
    expect(sniffType(JC(138, 177, 20480))).toBe('image/jpeg');
    expect(sniffType(JI(138, 177, 20480))).toBe('image/jpeg');
    expect(sniffType(PNG(138, 177, 20480))).toBe('image/png');
    expect(sniffType(GIF(138, 177, 20480))).toBe('image/gif');
    expect(sniffType(WEBP(138, 177, 20480))).toBe('image/webp');
    expect(sniffType(PDF(20480))).toBe('application/pdf');
    expect(sniffType(SVG(2048))).toBe('unknown');
    expect(sniffType(HTML(2048))).toBe('unknown');
    expect(sniffType(ZIP(2048))).toBe('unknown');
  });

  it('TC-R1-15-54 empty bytes and short bytes are unknown', () => {
    expect(sniffType(new Uint8Array())).toBe('unknown');
    expect(sniffType(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('image/jpeg');
    expect(sniffType(new Uint8Array([0x89, 0x50, 0x4e]))).toBe('unknown');
    expect(sniffType(new Uint8Array([0x25, 0x50, 0x44]))).toBe('unknown');
  });

  it('TC-R1-15-54 the 2 GIF headers, and a RIFF file that is not WebP', () => {
    expect(sniffType(new TextEncoder().encode('GIF87a....'))).toBe('image/gif');
    expect(sniffType(new TextEncoder().encode('GIF89a....'))).toBe('image/gif');
    expect(sniffType(new TextEncoder().encode('GIF88a....'))).toBe('unknown');
    expect(sniffType(new TextEncoder().encode('RIFF\0\0\0\0WAVEfmt '))).toBe('unknown');
  });
});
