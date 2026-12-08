// TC-R1-38-06: the hover and focus pairs of the tokens have the WCAG 2.1 AA contrast in each theme.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio, parseCssColor, type TokensJson } from '../src/testing/index.js';
import { readText, repoDir } from './support/css.js';

const THEMES = ['light', 'dark', 'contrast'] as const;
type Theme = (typeof THEMES)[number];

const tokens = JSON.parse(readText(join(repoDir, 'docs/design-system/tokens.json'))) as TokensJson;

/** The colour of a token in a theme, with each alias resolved. */
function colour(name: string, theme: Theme): string {
  const token = tokens.color.tokens.find((t) => t.name === name);
  if (token === undefined) throw new Error(`tokens.json has no colour ${name}`);
  const value = token.value[theme];
  return value.startsWith('{') ? colour(value.slice(1, -1), theme) : value;
}

const TEXT_PAIRS: [fg: string, bg: string][] = [
  ['on-primary', 'primary-hover'],
  ['on-primary', 'primary'],
  ['primary-text', 'primary-soft'],
  ['primary-hover', 'surface'],
  ['primary-hover', 'canvas'],
  ['on-brand-deep', 'brand-deep'],
  ['on-brand-deep-muted', 'brand-deep'],
];

const NON_TEXT_PAIRS: [fg: string, bg: string][] = [
  ['focus-ring', 'surface'],
  ['focus-ring', 'canvas'],
  ['focus-ring', 'surface-sunken'],
  ['focus-ring', 'primary-soft'],
  ['focus-ring-inverse', 'brand-deep'],
  ['focus-ring-inverse', 'primary'],
];

describe('contrast of the hover and focus pairs', () => {
  it('TC-R1-38-06 text pairs are 4.5:1 (light, dark) or 7:1 (contrast), other pairs 3:1', () => {
    const failures: string[] = [];
    for (const theme of THEMES) {
      const textMinimum = theme === 'contrast' ? 7 : 4.5;
      for (const [fg, bg] of TEXT_PAIRS) {
        const ratio = contrastRatio(colour(fg, theme), colour(bg, theme));
        if (ratio < textMinimum) failures.push(`${theme}: ${fg} on ${bg} is ${ratio.toFixed(2)}`);
      }
      for (const [fg, bg] of NON_TEXT_PAIRS) {
        const ratio = contrastRatio(colour(fg, theme), colour(bg, theme));
        if (ratio < 3) failures.push(`${theme}: ${fg} on ${bg} is ${ratio.toFixed(2)}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('TC-R1-38-06 (helper) black on white is 21 and white on white is 1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBe(21);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
    expect(contrastRatio('rgb(255, 255, 255)', '#000000')).toBe(21);
  });

  it('TC-R1-38-06 (helper) reads hex and rgb() colours', () => {
    expect(parseCssColor('#23407a')).toEqual([0x23, 0x40, 0x7a]);
    expect(parseCssColor('#FFF')).toEqual([255, 255, 255]);
    expect(parseCssColor('rgb(35, 64, 122)')).toEqual([35, 64, 122]);
    expect(parseCssColor('rgba(35, 64, 122, 1)')).toEqual([35, 64, 122]);
    expect(() => parseCssColor('blue')).toThrow(/blue/);
  });
});
