import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fontFaceCss } from '../src/fonts.js';

describe('fontFaceCss', () => {
  it('TC-R1-17-23 a missing font file stops the start', () => {
    const dir = mkdtempSync(join(tmpdir(), 'prb-fonts-'));
    try {
      expect(() => fontFaceCss({ fontsDir: dir })).toThrow(
        new Error('font_missing: public-sans-latin-400-normal.woff2'),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('TC-R1-17-23 the rules are read 1 time', () => {
    const first = fontFaceCss();
    expect(fontFaceCss()).toBe(first);
    expect(first.split('@font-face{').length - 1).toBe(4);
  });
});
