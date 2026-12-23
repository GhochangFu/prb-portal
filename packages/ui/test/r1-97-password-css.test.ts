// R1-97 (Task D0): the rules of the live password rule at sign-up in portal.css. The colour is not
// the only sign: the line also has an icon and a word.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio, type TokensJson } from '../src/testing/index.js';
import { packageDir, parseRules, readText, repoDir, valueOf } from './support/css.js';

const rules = parseRules(readText(join(packageDir, 'src/styles/portal.css'))).filter((rule) =>
  rule.selector.includes('.rb-pwrule'),
);
const at = (selector: string) =>
  rules.filter((rule) => rule.selectors.includes(selector) && rule.media.length === 0);

describe('the styles of the password rule', () => {
  it('TC-R1-97-86 (css) the rule line is muted, and has the success colour when it is met', () => {
    expect(valueOf(at('.rb-portal .rb-pwrule'), 'color')).toBe('var(--ink-muted)');
    expect(valueOf(at('.rb-portal .rb-pwrule-met'), 'color')).toBe('var(--success-text)');
    for (const rule of rules) {
      for (const selector of rule.selectors) {
        expect(selector).toContain('.rb-portal');
        expect(selector).not.toContain('.rb-console');
      }
      for (const { property, value } of rule.declarations) {
        if (property === 'font-size') expect(value, rule.selector).toMatch(/rem$/);
        // Flat in the 3 themes: the line is a text, not a box.
        expect(['box-shadow', 'background'], rule.selector).not.toContain(property);
      }
    }
  });

  it('TC-R1-97-86 (css) the icon is at the middle of the first line in the 2 languages', () => {
    for (const lang of ['', "html[lang='bn'] "]) {
      const rem = (part: string, property: string): number =>
        Number.parseFloat(valueOf(at(`${lang}.rb-portal .rb-pwrule${part}`), property) ?? '');
      // The icon is 1rem high.
      expect(rem(' > .rb-icon', 'margin-top'), lang).toBe((rem('', 'line-height') - 1) / 2);
    }
  });

  it('TC-R1-97-86 (css) the 2 colours of the line are readable on the card in each theme', () => {
    const { color } = JSON.parse(
      readText(join(repoDir, 'docs/design-system/tokens.json')),
    ) as TokensJson;
    for (const theme of ['light', 'dark', 'contrast'] as const) {
      const colour = (name: string): string => {
        const value = color.tokens.find((token) => token.name === name)?.value[theme] ?? '';
        return value.startsWith('{') ? colour(value.slice(1, -1)) : value;
      };
      for (const name of ['ink-muted', 'success-text']) {
        expect(
          contrastRatio(colour(name), colour('surface')),
          `${theme} ${name}`,
        ).toBeGreaterThanOrEqual(theme === 'contrast' ? 7 : 4.5);
      }
    }
  });
});
