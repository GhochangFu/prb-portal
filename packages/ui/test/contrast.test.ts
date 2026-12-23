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
  ['primary-text', 'surface'],
  ['primary-text', 'canvas'],
  // R1-96: the hover colour of a link is link-hover; primary-hover is a ground only.
  ['link-hover', 'surface'],
  ['link-hover', 'canvas'],
  ['ink', 'surface'],
  ['ink', 'canvas'],
  ['ink-muted', 'surface'],
  ['ink-muted', 'canvas'],
  ['ink-muted', 'surface-sunken'],
  ['marigold-text', 'marigold-soft'],
  ['marigold-text', 'surface'],
  ['on-brand-deep', 'brand-deep'],
  ['on-brand-deep-muted', 'brand-deep'],
];

const NON_TEXT_PAIRS: [fg: string, bg: string][] = [
  ['focus-ring', 'surface'],
  ['focus-ring', 'canvas'],
  ['focus-ring', 'surface-sunken'],
  ['focus-ring', 'primary-soft'],
  ['line-strong', 'surface'],
  ['line-strong', 'canvas'],
  // The inverse ring is used only on the dark bars (lead change L1 of the test-case file).
  ['focus-ring-inverse', 'brand-deep'],
];

/** R1-97: the grounds of the home page (banner, tiles, slab, main button, step number). */
const HOME_TEXT_PAIRS: [fg: string, bg: string][] = [
  ['on-brand-deep', 'brand-deep'],
  ['on-brand-deep', 'brand-deep-raised'],
  ['on-brand-deep-muted', 'brand-deep'],
  ['on-brand-deep-muted', 'brand-deep-raised'],
  ['on-primary', 'primary'],
  ['on-bright', 'bright'],
  ['primary-ink', 'primary-soft'],
];

/** The slab is orange only in Light and Dark; in High contrast its ground is brand-deep. */
const HOME_NON_TEXT_PAIRS: [fg: string, bg: string, themes: readonly Theme[]][] = [
  ['brand-deep-line', 'brand-deep', THEMES],
  ['focus-ring-inverse', 'brand-deep', THEMES],
  ['focus-ring-inverse', 'brand-deep-raised', THEMES],
  ['focus-ring-inverse', 'primary', ['light', 'dark']],
];

describe('contrast pairs of the home page', () => {
  for (const theme of THEMES) {
    const textMinimum = theme === 'contrast' ? 7 : 4.5;
    for (const [fg, bg] of HOME_TEXT_PAIRS) {
      it(`TC-R1-97-96 ${theme}: ${fg} on ${bg} is ${textMinimum}:1 or more`, () => {
        expect(contrastRatio(colour(fg, theme), colour(bg, theme))).toBeGreaterThanOrEqual(
          textMinimum,
        );
      });
    }
    for (const [fg, bg, themes] of HOME_NON_TEXT_PAIRS) {
      if (!themes.includes(theme)) continue;
      it(`TC-R1-97-96 ${theme}: ${fg} on ${bg} is 3:1 or more`, () => {
        expect(contrastRatio(colour(fg, theme), colour(bg, theme))).toBeGreaterThanOrEqual(3);
      });
    }
  }
});

describe('contrast of the hover and focus pairs', () => {
  for (const theme of THEMES) {
    const textMinimum = theme === 'contrast' ? 7 : 4.5;
    for (const [fg, bg] of TEXT_PAIRS) {
      it(`TC-R1-38-06 ${theme}: ${fg} on ${bg} is ${textMinimum}:1 or more`, () => {
        expect(contrastRatio(colour(fg, theme), colour(bg, theme))).toBeGreaterThanOrEqual(
          textMinimum,
        );
      });
    }
    for (const [fg, bg] of NON_TEXT_PAIRS) {
      it(`TC-R1-38-06 ${theme}: ${fg} on ${bg} is 3:1 or more`, () => {
        expect(contrastRatio(colour(fg, theme), colour(bg, theme))).toBeGreaterThanOrEqual(3);
      });
    }
  }

  it('TC-R1-38-06 the inverse focus ring is used only in the utility bar and the footer', () => {
    const css = readText(join(repoDir, 'packages/ui/src/styles/recipes.css'));
    const rules = css.split('}').filter((rule) => rule.includes('--focus-ring-inverse'));
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      const selectors = rule
        .slice(0, rule.indexOf('{'))
        .split(',')
        .map((x) => x.trim());
      for (const selector of selectors) expect(selector).toMatch(/^\.rb-(utility|footer)\b/);
    }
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
