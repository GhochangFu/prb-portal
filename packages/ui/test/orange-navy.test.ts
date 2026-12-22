// R1-96: the tokens of the orange and navy look (colour set 1 of the approved sample,
// docs/design-system/samples/orange-navy/sample.css) and the contrast of each pair that the styles
// use. The browser part of the item is apps/ui-gallery/e2e/orange-navy.spec.ts.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio, generateTokensCss, type TokensJson } from '../src/testing/index.js';
import { packageDir, parseRules, readText, repoDir, rulesWith, valueOf } from './support/css.js';

type Theme = 'light' | 'dark' | 'contrast';

const tokens = JSON.parse(readText(join(repoDir, 'docs/design-system/tokens.json'))) as TokensJson;
const tokensCss = readText(join(packageDir, 'src/styles/tokens.css'));
const sampleCss = readText(join(repoDir, 'docs/design-system/samples/orange-navy/sample.css'));
const themed = [...tokens.color.tokens, ...tokens.shadow.tokens];

/** The value of a themed token, with each alias resolved. */
function value(name: string, theme: Theme): string {
  const token = themed.find((t) => t.name === name);
  if (token === undefined) throw new Error(`tokens.json has no themed token ${name}`);
  const raw = token.value[theme];
  return raw.startsWith('{') ? value(raw.slice(1, -1), theme) : raw;
}

/** The custom properties of a block of the sample (the first `:root`, or the plain Dark block). */
function sampleValue(property: string, theme: 'light' | 'dark'): string {
  const own = (selector: string): string | undefined =>
    valueOf(
      rulesWith(parseRules(sampleCss), selector).filter((rule) => rule.media.length === 0),
      property,
    );
  // Dark takes the Light value of each property that its block does not name.
  const found = theme === 'dark' ? (own('[data-theme=dark]') ?? own(':root')) : own(':root');
  if (found === undefined) throw new Error(`the sample has no ${property}`);
  return found;
}

/** Sample property -> token (the map of the test-case file). */
const MAP: readonly (readonly [property: string, token: string])[] = [
  ['--canvas', 'canvas'],
  ['--surface', 'surface'],
  ['--band', 'surface-sunken'],
  ['--field', 'field'],
  ['--line-soft', 'line-soft'],
  ['--line', 'line'],
  ['--line-strong', 'line-strong'],
  ['--ink', 'ink'],
  ['--muted', 'ink-muted'],
  ['--brand', 'primary'],
  ['--brand-hi', 'primary-hi'],
  ['--brand-lo', 'primary-lo'],
  ['--brand-deep', 'primary-hover'],
  ['--link', 'primary-text'],
  ['--tint', 'primary-soft'],
  ['--tint-line', 'primary-line'],
  ['--tint-ink', 'primary-ink'],
  ['--navy', 'brand-deep'],
  ['--on-navy-2', 'on-brand-deep-muted'],
  ['--navy-2', 'brand-deep-raised'],
  ['--hd-line', 'brand-deep-line'],
  ['--hd-hover', 'brand-deep-hover'],
  ['--bright', 'bright'],
  ['--bright-hi', 'bright-hi'],
  ['--bright-lo', 'bright-lo'],
  ['--ok', 'success-text'],
  ['--ok-bg', 'success-soft'],
  ['--ok-line', 'success-line'],
  ['--warn', 'warning-text'],
  ['--warn-bg', 'warning-soft'],
  ['--warn-line', 'warning-line'],
  ['--bad', 'danger-text'],
  ['--bad-bg', 'danger-soft'],
  ['--bad-line', 'danger-line'],
  ['--info', 'info-text'],
  ['--info-bg', 'info-soft'],
  ['--info-line', 'info-line'],
  ['--focus', 'focus-ring'],
  ['--inset', 'shadow-inset'],
  ['--card', 'shadow-sm'],
];

/** One text for one value: no spaces, lower case, `0.13` and `.13` and `.130` are equal. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/#([0-9a-f])([0-9a-f])([0-9a-f])(?![0-9a-f])/g, '#$1$1$2$2$3$3')
    .replace(/(?<![\d])0\.(\d)/g, '.$1')
    .replace(/(\.\d*?[1-9])0+(?=\D|$)/g, '$1');
}

/** The Harbor Fog colours that this look replaces. */
const OLD = ['#1f2d3a', '#3f6c8c', '#9db7c4', '#e0a458', '#f3f1ec', '#b35c00'];
const OLD_DARK = ['#8fbcd8', '#a9cce2', '#ffb547'];

/** The High contrast block of tokens.css on the tree before R1-96 (main 01810dee). */
const CONTRAST_BEFORE = `
--canvas: #000000;
--surface: #000000;
--surface-sunken: #000000;
--surface-hover: #1a1a1a;
--line-soft: #ffffff;
--line: #ffffff;
--line-strong: #ffffff;
--ink: #ffffff;
--ink-muted: #e6e6e6;
--ink-disabled: #bdbdbd;
--primary: #ffd23f;
--primary-hover: #ffe27a;
--on-primary: #000000;
--primary-soft: #000000;
--primary-text: #ffd23f;
--brand-deep: #000000;
--on-brand-deep: #ffffff;
--on-brand-deep-muted: #e6e6e6;
--logo-plate: #ffffff;
--marigold: #ffd23f;
--marigold-soft: #000000;
--marigold-text: #ffd23f;
--stitch: var(--primary);
--stitch-pending: var(--line-strong);
--focus-ring: #00e5ff;
--focus-ring-inverse: #00e5ff;
--overlay: rgba(0, 0, 0, 0.85);
--success: #7cf0a6;
--success-soft: #000000;
--success-line: #7cf0a6;
--success-text: #7cf0a6;
--warning: #ffb86b;
--warning-soft: #000000;
--warning-line: #ffb86b;
--warning-text: #ffb86b;
--danger: #ff8a80;
--danger-soft: #000000;
--danger-line: #ff8a80;
--danger-text: #ff8a80;
--info: #8cc8ff;
--info-soft: #000000;
--info-line: #8cc8ff;
--info-text: #8cc8ff;
--neutral: #ffffff;
--neutral-soft: #000000;
--neutral-line: #ffffff;
--neutral-text: #ffffff;
--required-mark: var(--danger-text);
--shadow-sm: none;
--shadow-lg: none;
`;

const NEW_COLOURS = [
  'field',
  'primary-hi',
  'primary-lo',
  'primary-edge',
  'primary-line',
  'primary-ink',
  'link-hover',
  'brand-deep-raised',
  'brand-deep-hover',
  'brand-deep-line',
  'bright',
  'bright-hi',
  'bright-lo',
  'on-bright',
];
const NEW_SHADOWS = [
  'shadow-raised',
  'shadow-button',
  'shadow-button-primary',
  'shadow-inset',
  'shadow-pressed',
];

describe('the tokens of the orange and navy look', () => {
  for (const theme of ['light', 'dark'] as const) {
    const id = theme === 'light' ? 'TC-R1-96-01' : 'TC-R1-96-02';
    it(`${id} the ${theme} values are colour set 1 of the sample`, () => {
      for (const [property, token] of MAP) {
        expect(plain(value(token, theme)), `${property} -> ${token}`).toBe(
          plain(sampleValue(property, theme)),
        );
      }
      // The raised shadow is the shadow of the sample after a light inner line at the top.
      const raised = plain(value('shadow-raised', theme));
      const lift = plain(sampleValue('--lift', theme));
      expect(raised.endsWith(`,${lift}`), `--lift -> ${raised}`).toBe(true);
      expect(raised.startsWith('inset01px0rgba(255,255,255,')).toBe(true);
      expect(value('primary', theme)).toBe('#b5440c');
      for (const white of ['on-primary', 'on-brand-deep', 'focus-ring-inverse']) {
        expect(value(white, theme), white).toBe('#ffffff');
      }
      const all = themed.map((token) => value(token.name, theme).toLowerCase());
      for (const old of theme === 'light' ? OLD : [...OLD, ...OLD_DARK]) {
        expect(all, old).not.toContain(old);
      }
    });
  }

  it('TC-R1-96-01 the main colours are those of owner decisions 1 and 5', () => {
    expect(value('brand-deep', 'light')).toBe('#13203b');
    expect(value('focus-ring', 'light')).toBe('#1d4fd7');
    expect(value('focus-ring', 'dark')).toBe('#9dbcff');
  });

  it('TC-R1-96-03 the High contrast values do not change and the new ones show no gradient', () => {
    const block = tokensCss.slice(tokensCss.indexOf("[data-theme='contrast'] {"));
    const added = new Set([...NEW_COLOURS, ...NEW_SHADOWS].map((name) => `--${name}:`));
    const kept = block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('--') && !added.has(line.slice(0, line.indexOf(':') + 1)));
    expect(kept).toEqual(CONTRAST_BEFORE.trim().split('\n'));

    for (const name of NEW_SHADOWS) expect(value(name, 'contrast'), name).toBe('none');
    for (const name of ['primary-hi', 'primary-lo', 'primary-edge']) {
      expect(value(name, 'contrast'), name).toBe(value('primary', 'contrast'));
    }
    for (const name of ['bright-hi', 'bright-lo']) {
      expect(value(name, 'contrast'), name).toBe(value('bright', 'contrast'));
    }
  });

  it('TC-R1-96-04 the generated file is correct and each new token has its own role', () => {
    expect(generateTokensCss(tokens)).toBe(tokensCss);
    // The format of Prettier: a long list of shadows is on more than 1 line.
    for (const line of tokensCss.split('\n').slice(1)) {
      expect(line.length, line).toBeLessThanOrEqual(100);
    }
    for (const token of themed) {
      for (const theme of ['light', 'dark', 'contrast'] as const) {
        expect(token.value[theme], `${token.name} ${theme}`).not.toBe('');
      }
      expect(token.usage ?? '', token.name).not.toBe('');
    }
    const key = (name: string): string =>
      (['light', 'dark', 'contrast'] as const).map((theme) => value(name, theme)).join(' ');
    for (const name of NEW_COLOURS) {
      const same = tokens.color.tokens.filter((t) => t.name !== name && key(t.name) === key(name));
      expect(
        same.map((t) => t.name),
        name,
      ).toEqual([]);
    }
    // Only colour set 1 of the sample is built, and not the review bar of the sample.
    for (const file of ['tokens', 'recipes', 'additions', 'portal']) {
      const css = readText(join(packageDir, `src/styles/${file}.css`));
      for (const word of ['data-pal', 'charcoal', '.review']) {
        expect(css.includes(word), `${word} in ${file}.css`).toBe(false);
      }
    }
  });
});

/** Text on its ground: 4.5:1 or more (7:1 or more in High contrast). */
const TEXT: readonly (readonly [string, readonly string[]])[] = [
  ['ink', ['canvas', 'surface', 'surface-sunken', 'surface-hover', 'field', 'primary-soft']],
  ['ink-muted', ['canvas', 'surface', 'surface-sunken', 'surface-hover', 'field', 'primary-soft']],
  ['primary-text', ['canvas', 'surface', 'surface-sunken', 'surface-hover', 'primary-soft']],
  ['link-hover', ['canvas', 'surface', 'surface-sunken', 'primary-soft']],
  ['primary-ink', ['primary-soft', 'surface']],
  ['on-primary', ['primary', 'primary-hi', 'primary-lo', 'primary-hover']],
  ['on-bright', ['bright', 'bright-hi', 'bright-lo']],
  ['success-text', ['success-soft', 'surface']],
  ['warning-text', ['warning-soft', 'surface']],
  ['danger-text', ['danger-soft', 'surface', 'surface-sunken']],
  ['info-text', ['info-soft', 'surface']],
  ['marigold-text', ['marigold-soft', 'surface']],
  ['neutral-text', ['neutral-soft', 'surface']],
  ['on-brand-deep', ['brand-deep', 'brand-deep-raised', 'brand-deep-hover']],
  ['on-brand-deep-muted', ['brand-deep']],
];

/** Edges of controls, marks and the focus ring: 3:1 or more. */
const EDGES: readonly (readonly [string, readonly string[]])[] = [
  ['line-strong', ['canvas', 'surface', 'surface-sunken', 'field', 'primary-soft']],
  ['primary-edge', ['canvas', 'surface', 'surface-sunken', 'primary-soft']],
  ['primary-text', ['canvas', 'surface', 'primary-soft', 'field']],
  ['danger', ['canvas', 'surface', 'danger-soft', 'field']],
  ['marigold', ['canvas', 'surface', 'marigold-soft']],
  ['stitch', ['surface', 'canvas']],
  ['warning', ['surface', 'surface-sunken']],
  ['brand-deep-line', ['brand-deep']],
  ['focus-ring', ['canvas', 'surface', 'surface-sunken', 'field', 'primary-soft']],
  ['focus-ring-inverse', ['brand-deep']],
];

/** On the orange menu bar, which High contrast does not have. */
const INVERSE_ON_ORANGE = ['primary', 'primary-hi', 'primary-lo', 'primary-hover'];

describe('the contrast of the orange and navy look', () => {
  for (const theme of ['light', 'dark', 'contrast'] as const) {
    const text = theme === 'contrast' ? 7 : 4.5;
    for (const [fg, grounds] of TEXT) {
      it(`TC-R1-96-05 ${theme}: ${fg} is ${String(text)}:1 or more on each ground`, () => {
        for (const bg of grounds) {
          const ratio = contrastRatio(value(fg, theme), value(bg, theme));
          expect(ratio, `${fg} on ${bg}`).toBeGreaterThanOrEqual(text);
        }
      });
    }
    for (const [fg, grounds] of EDGES) {
      it(`TC-R1-96-05 ${theme}: the edge ${fg} is 3:1 or more on each ground`, () => {
        for (const bg of grounds) {
          const ratio = contrastRatio(value(fg, theme), value(bg, theme));
          expect(ratio, `${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
        }
      });
    }
    it(`TC-R1-96-05 ${theme}: a disabled text is 4.5:1 or more on its ground`, () => {
      expect(
        contrastRatio(value('ink-disabled', theme), value('surface-sunken', theme)),
      ).toBeGreaterThanOrEqual(4.5);
    });
  }
  for (const theme of ['light', 'dark'] as const) {
    it(`TC-R1-96-05 ${theme}: the white focus ring is 3:1 or more on the orange menu bar`, () => {
      for (const bg of INVERSE_ON_ORANGE) {
        const ratio = contrastRatio(value('focus-ring-inverse', theme), value(bg, theme));
        expect(ratio, bg).toBeGreaterThanOrEqual(3);
      }
    });
  }
});

describe('the rules of the orange and navy look', () => {
  const recipes = parseRules(readText(join(packageDir, 'src/styles/recipes.css')));
  const portal = parseRules(readText(join(packageDir, 'src/styles/portal.css')));

  it('TC-R1-96-47 the browser shows no second button in a password box', () => {
    const own = rulesWith(recipes, '.rb-ctl-button > .rb-input::-ms-reveal');
    expect(valueOf(own, 'display')).toBe('none');
  });

  it('TC-R1-96-52 the tab of the menu shows for each value of aria-current', () => {
    const tabs = portal.flatMap((rule) =>
      rule.selectors.filter((selector) => /\.rb-bar-nav.* a\[aria-current/.test(selector)),
    );
    expect(tabs.length).toBeGreaterThan(5);
    expect(tabs.filter((selector) => !selector.includes('a[aria-current]'))).toEqual([]);
  });

  it('TC-R1-96-19 a needed document with no file has the dashed orange box in the table', () => {
    const row = portal.filter((rule) =>
      rule.selector.includes(".rb-doctable tr[data-state='missing']"),
    );
    expect(row.length).toBeGreaterThan(0);
    expect(valueOf(row, 'border')).toBe('var(--border-control) dashed var(--primary-text)');
    expect(valueOf(row, 'background')).toBe('var(--primary-soft)');
    // The button of the last cell does not touch the edge on a desktop.
    const last = portal.filter((rule) =>
      rule.selector.endsWith('.rb-portal .rb-doctable tbody td:last-child'),
    );
    expect(valueOf(last, 'padding-right')).toBe('0.625rem');
    expect(last.map((rule) => rule.media)).toEqual([['(width >= 768px)']]);
  });
});
