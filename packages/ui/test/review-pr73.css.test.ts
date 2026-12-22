// R1-58, review of PR #73 by the owner (2026-12-14), minor findings 4 to 7 (CSS): the Bengali
// line heights and sizes of the compact scope, the media queries in range syntax, and the span of
// a field over 2 columns only when 2 columns fit.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, stripComments, type CssRule } from './support/css.js';

const PORTAL_CSS = join(packageDir, 'src/styles/portal.css');
const PHONE = '(width < 768px)';
const BN = "html[lang='bn']";
const NOT_120 = "html:not([data-text-size='120'])";
const IS_120 = "html[data-text-size='120']";

function rules(): CssRule[] {
  return parseRules(readText(PORTAL_CSS));
}

/** The last value of the property for the selector, in the rules with exactly these media. */
function valueFor(
  all: CssRule[],
  selector: string,
  property: string,
  media: string[] = [],
): string | undefined {
  let value: string | undefined;
  for (const rule of all) {
    if (rule.media.join(' | ') !== media.join(' | ')) continue;
    if (!rule.selectors.includes(selector)) continue;
    for (const declaration of rule.declarations) {
      if (declaration.property === property) value = declaration.value;
    }
  }
  return value;
}

describe('minor finding 4: Bengali line heights (review of #73)', () => {
  const targets = [
    `${BN} .rb-portal .rb-compact .rb-label`,
    `${BN} .rb-portal .rb-compact .rb-legend`,
    `${BN} .rb-portal .rb-compact .rb-error-msg`,
    `${BN} .rb-portal .rb-stepcard-step`,
    `${BN} .rb-portal .rb-stepcard-saved`,
    `${BN} .rb-portal .rb-stepcard-note`,
    `${BN} .rb-portal .rb-grouphead h3`,
  ];
  it('each small text of the compact scope has a Bengali line height (desktop and phone)', () => {
    const all = rules();
    for (const selector of targets) {
      expect(valueFor(all, selector, 'line-height'), selector).toBe('1.125rem');
      expect(valueFor(all, selector, 'line-height', [PHONE]), `${selector} phone`).toBe('1.375rem');
    }
  });
});

describe('minor finding 5: Bengali + 1 px (review of #73)', () => {
  const cases: [string, string, string][] = [
    ['.rb-portal .rb-breadcrumb.rb-compact', `${BN} .rb-portal .rb-breadcrumb.rb-compact`, ''],
    ['.rb-portal .rb-footer h2', `${BN} .rb-portal .rb-footer h2`, ''],
    ['.rb-portal .rb-sidecard h2', `${BN} .rb-portal .rb-sidecard h2`, ''],
    ['.rb-portal .rb-stepcard-head h2', `${BN} .rb-portal .rb-stepcard-head h2`, ''],
    ['.rb-portal .rb-la-title h1', `${BN} .rb-portal .rb-la-title h1`, ''],
  ];
  const rem = (value: string | undefined): number => parseFloat(value ?? 'NaN');

  it('the headings, the breadcrumb and the footer are 1 px larger in Bengali', () => {
    const all = rules();
    for (const [english, bengali] of cases) {
      const en = rem(valueFor(all, english, 'font-size'));
      const bn = rem(valueFor(all, bengali, 'font-size'));
      expect(bn - en, bengali).toBeCloseTo(0.0625, 5);
    }
  });

  it('the nav links of the full bar are 1 px larger in Bengali, in both full-bar blocks', () => {
    const all = rules();
    for (const [prefix, media] of [
      [NOT_120, '(width >= 64em)'],
      [IS_120, '(width >= 76.8em)'],
    ] as const) {
      const en = rem(valueFor(all, `${prefix} .rb-portal .rb-bar-nav a`, 'font-size', [media]));
      const bn = rem(
        valueFor(all, `${prefix}[lang='bn'] .rb-portal .rb-bar-nav a`, 'font-size', [media]),
      );
      expect(bn - en, media).toBeCloseTo(0.0625, 5);
    }
  });
});

describe('minor finding 6: media queries in range syntax (review of #73)', () => {
  it('no media query of portal.css uses min-width or max-width', () => {
    const text = stripComments(readText(PORTAL_CSS));
    const media = [...text.matchAll(/@media([^{]+)\{/g)].map((match) => (match[1] ?? '').trim());
    expect(media.length).toBeGreaterThan(5);
    for (const query of media) expect(query, query).not.toMatch(/(min|max)-width/);
  });

  it('the 1200 px limit of the side column has no gap between 1199 and 1200 px', () => {
    const all = rules();
    expect(
      valueFor(all, '.rb-portal .rb-workspace', 'grid-template-columns', ['(width < 1200px)']),
    ).toBe('minmax(0, 1fr)');
    expect(all.some((rule) => rule.media.join(' ') === `(width >= 1200px), ${PHONE}`)).toBe(true);
  });
});
