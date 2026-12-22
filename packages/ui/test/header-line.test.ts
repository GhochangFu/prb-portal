// The header of recipes.css (the console and the unused portal header of bundle.css). R1-96: owner
// decision 5 of 2026-12-22 removes the wave band of 10 December 2026. Light and Dark have an
// orange line inside the height of the header; High contrast keeps its plain header (GIGW).
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, repoDir, rulesWith, valueOf } from './support/css.js';

const sheets = {
  'packages/ui recipes.css': readText(join(packageDir, 'src/styles/recipes.css')),
  'design-system bundle.css': readText(join(repoDir, 'docs/design-system/components/bundle.css')),
};

/** Each rule of the new look: Light and Dark only, with no added specificity. */
const LOOK = ":where(html:not([data-theme='contrast']))";

describe('the header with the orange line', () => {
  for (const [name, css] of Object.entries(sheets)) {
    const sheet = css.replaceAll('"', "'");
    const rules = parseRules(sheet);
    const header = rulesWith(rules, '.rb-header');

    it(`TC-R1-96-39 ${name}: no wave band, no picture in the CSS, no space under the logo row`, () => {
      expect(sheet).not.toContain('waves');
      expect(sheet).not.toContain('url(');
      expect(valueOf(header, 'background')).toBe('var(--surface)');
      expect(valueOf(header, 'padding-bottom')).toBeUndefined();
      expect(valueOf(rulesWith(rules, `${LOOK} .rb-header`), 'box-shadow')).toBe(
        'inset 0 -4px 0 var(--primary)',
      );
    });

    it(`TC-R1-96-39 ${name}: High contrast has the plain header with its line`, () => {
      const contrast = rulesWith(rules, "[data-theme='contrast'] .rb-header");
      expect(valueOf(contrast, 'border-bottom')).toBe('var(--border-card) solid var(--line)');
    });

    it(`${name}: the current nav link has a marigold underline and primary-text`, () => {
      const current = rulesWith(rules, ".rb-nav a[aria-current='page']");
      expect(valueOf(current, 'border-bottom-color')).toBe('var(--marigold)');
      expect(valueOf(current, 'color')).toBe('var(--primary-text)');
    });
  }
});

describe('the scope of the new look', () => {
  it('TC-R1-96-28 (CSS) no rule outside the scope uses a new token of the look', () => {
    const only = [
      '--shadow-raised',
      '--shadow-button',
      '--shadow-inset',
      '--shadow-pressed',
      '--radius-control',
      '--radius-card',
      '--primary-hi',
      '--primary-lo',
      '--bright',
      '--field)',
    ];
    for (const file of ['recipes', 'additions', 'portal']) {
      const rules = parseRules(readText(join(packageDir, `src/styles/${file}.css`)));
      let scoped = 0;
      for (const rule of rules) {
        const uses = rule.declarations.some((d) => only.some((token) => d.value.includes(token)));
        if (!uses) continue;
        for (const selector of rule.selectors) {
          expect(selector.startsWith(':where(html:not([data-theme='), `${file}: ${selector}`).toBe(
            true,
          );
        }
        scoped += 1;
      }
      expect(scoped, file).toBeGreaterThan(0);
    }
  });
});
