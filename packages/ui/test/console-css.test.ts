// R1-161: the look of the admin console is in 1 file, console.css. Each selector has the class of
// the console, so the candidate portal cannot change; the text and the edges have the contrast of
// WCAG 2.1 AA in Light and Dark; High contrast keeps the colours of tokens.css.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../src/testing/index.js';
import {
  packageDir,
  parseRules,
  readText,
  rulesWith,
  stripComments,
  valueOf,
  type CssRule,
} from './support/css.js';

const css = readText(join(packageDir, 'src/styles/console.css'));
const rules = parseRules(css);
const styled = rules.filter((rule) => rule.selector !== '@font-face');

const LIGHT = "html:not([data-theme='contrast']) .rb-console";
const DARK = "html[data-theme='dark'] .rb-console";
const CONTRAST = "html[data-theme='contrast'] .rb-console";

/** The tokens that a theme gets, in the order of the cascade. */
function tokens(...selectors: string[]): Map<string, string> {
  const found = selectors.flatMap((selector) => rulesWith(rules, selector));
  return new Map(
    found.flatMap((rule) =>
      rule.declarations
        .filter((d) => d.property.startsWith('--'))
        .map((d) => [d.property, d.value] as const),
    ),
  );
}

function colour(theme: Map<string, string>, name: string): string {
  const value = theme.get(name);
  if (value === undefined) throw new Error(`no token ${name}`);
  const alias = /^var\((--[a-z-]+)\)$/.exec(value)?.[1];
  return alias === undefined ? value : colour(theme, alias);
}

/** The text pairs (4.5:1): each colour of a text on each ground where the console shows it. */
const GROUNDS = ['--canvas', '--surface', '--surface-sunken', '--surface-hover', '--field'];
const TEXT_PAIRS: [string, string][] = [
  ...['--ink', '--ink-muted', '--primary-text', '--link-hover', '--danger-text'].flatMap((text) =>
    GROUNDS.map((ground): [string, string] => [text, ground]),
  ),
  ['--on-primary', '--primary'],
  ['--on-primary', '--primary-hover'],
  ['--on-primary', '--danger'],
  ['--on-primary', '--danger-text'],
  ['--primary-ink', '--primary-soft'],
  ['--primary-text', '--primary-soft'],
  ['--on-brand-deep', '--brand-deep'],
  ['--on-brand-deep', '--brand-deep-hover'],
  ['--on-brand-deep-muted', '--brand-deep'],
  ['--on-brand-deep', '--console-bar'],
  ...['success', 'warning', 'danger', 'info', 'neutral'].flatMap((state): [string, string][] => [
    [`--${state}-text`, `--${state}-soft`],
    ['--ink', `--${state}-soft`],
  ]),
];
/** The edges, the icons and the focus ring (3:1). */
const EDGE_PAIRS: [string, string][] = [
  ...['--line-strong', '--focus-ring', '--danger', '--success', '--warning', '--info'].flatMap(
    (edge) =>
      ['--canvas', '--surface', '--field'].map((ground): [string, string] => [edge, ground]),
  ),
  ['--brand-deep-line', '--brand-deep'],
  ['--focus-ring-inverse', '--brand-deep'],
  ['--focus-ring-inverse', '--console-bar'],
  ['--console-dot', '--brand-deep'],
];

describe('console.css', () => {
  it('TC-R1-161-01 each selector has the class of the console', () => {
    expect(styled.length).toBeGreaterThan(100);
    const open = styled.flatMap((rule) => rule.selectors).filter((s) => !s.includes('.rb-console'));
    expect(open).toEqual([]);
    expect(css).not.toContain('.rb-portal');
    expect(stripComments(css)).not.toContain('!important');
  });

  it.each([
    ['Light', tokens('.rb-console', LIGHT)],
    ['Dark', tokens('.rb-console', LIGHT, DARK)],
  ])('TC-R1-161-02 the colours of %s have the contrast of WCAG 2.1 AA', (_name, theme) => {
    const weak = (pairs: [string, string][], least: number): string[] =>
      pairs
        .map(([a, b]) => ({
          pair: `${a} on ${b}`,
          ratio: contrastRatio(colour(theme, a), colour(theme, b)),
        }))
        .filter(({ ratio }) => ratio < least)
        .map(({ pair, ratio }) => `${pair}: ${ratio.toFixed(2)}`);
    expect(weak(TEXT_PAIRS, 4.5)).toEqual([]);
    expect(weak(EDGE_PAIRS, 3)).toEqual([]);
  });

  it('TC-R1-161-02 High contrast keeps the colours of tokens.css', () => {
    expect([...tokens(CONTRAST).keys()]).toEqual(['--console-bar', '--console-dot']);
    const shared = tokens('.rb-console');
    for (const [name, value] of shared) expect(value, name).not.toMatch(/#|rgb/);
  });

  it('TC-R1-161-05 the smallest text is 12 px and all other type is in rem', () => {
    const sizes = styled.flatMap((rule) =>
      rule.declarations.filter((d) => ['font-size', 'line-height', 'font'].includes(d.property)),
    );
    expect(sizes.length).toBeGreaterThan(20);
    for (const { value } of sizes) expect(value).not.toMatch(/\dpx\b/);
    expect(tokens('.rb-console').get('--console-text-xs')).toBe('max(0.75rem, 12px)');
    for (const { property, value } of sizes) {
      const rem = property === 'font-size' ? /^([\d.]+)rem$/.exec(value)?.[1] : undefined;
      if (rem !== undefined) expect(Number(rem), value).toBeGreaterThanOrEqual(0.875);
    }
  });

  it('TC-R1-161-06 fields and buttons are 36 px on a desktop and 44 px on a phone (answer Q4)', () => {
    const root = rulesWith(rules, '.rb-console');
    const wide = root.filter((rule) => rule.media.length === 0);
    const phone = root.filter((rule) => rule.media.join() === '(width < 48rem)');
    expect(valueOf(wide, '--control-h')).toBe('2.25rem');
    expect(valueOf(phone, '--control-h')).toBe('max(2.75rem, 44px)');
    expect(valueOf(phone, '--console-touch')).toBe('max(2.75rem, 44px)');
  });

  it('TC-R1-161-07 the width of the screen sets the menu only when there is no choice (answer Q3)', () => {
    const widthIn = (selector: string): CssRule[] =>
      rulesWith(rules, selector).filter((rule) =>
        rule.declarations.some((d) => d.property === 'width'),
      );
    const chosen = widthIn(".rb-root.rb-console[data-menu='small'] .rb-console-side");
    expect(chosen.map((rule) => rule.media)).toEqual([['(width >= 48rem)']]);
    const auto = widthIn('.rb-root.rb-console:not([data-menu]) .rb-console-side');
    expect(auto.map((rule) => rule.media)).toEqual([['(48rem <= width < 75rem)']]);
  });

  it('TC-R1-161-07 and -10 a rule on the state of the shell does not match the body', () => {
    // The body also has the class rb-console, but never a data attribute of the shell.
    const state = rules
      .flatMap((rule) => rule.selectors)
      .filter((selector) => /data-(menu|tips)/.test(selector));
    expect(state.length).toBeGreaterThan(5);
    for (const selector of state) {
      expect(selector).toMatch(/\.rb-root\.rb-console(\[data-|:not\(\[data-)/);
    }
  });

  it('TC-R1-38-05 hides the side menu of a phone only when it is closed', () => {
    const phone = rules.filter((rule) => rule.media.join() === '(width < 48rem)');
    // With no data-open (no JavaScript) the menu shows.
    expect(valueOf(rulesWith(phone, '.rb-console-side'), 'display')).toBeUndefined();
    expect(valueOf(rulesWith(phone, ".rb-console-side[data-open='false']"), 'display')).toBe(
      'none',
    );
  });
});
