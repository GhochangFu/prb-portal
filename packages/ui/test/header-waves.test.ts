// The Harbor Fog wave band of the portal header (owner decision of 10 December 2026, PR #55):
// 4 layered waves under the logo row in light and dark, a plain header in high contrast (GIGW),
// and a marigold underline for the current nav link.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, repoDir, rulesWith, valueOf } from './support/css.js';

/** The wave colours from top to bottom: Accent, Secondary, Primary, Ink of Harbor Fog. */
const WAVE_FILLS = ['%23E0A458', '%239DB7C4', '%233F6C8C', '%231F2D3A'];

const sheets = {
  'packages/ui recipes.css': readText(join(packageDir, 'src/styles/recipes.css')),
  'design-system bundle.css': readText(join(repoDir, 'docs/design-system/components/bundle.css')),
};

describe('the wave band of the header', () => {
  for (const [name, css] of Object.entries(sheets)) {
    const rules = parseRules(css);
    const header = rulesWith(rules, '.rb-header');

    it(`${name}: the header has the 4 waves under the logo row and no bottom border`, () => {
      const waves = valueOf(header, '--hf-waves-big') ?? '';
      expect(waves).toMatch(/^url\("data:image\/svg\+xml,/);
      expect(waves).toContain("preserveAspectRatio='none'");
      const fills = [...waves.matchAll(/fill='(%23[0-9A-F]{6})'/g)].map((match) => match[1]);
      expect(fills).toEqual(WAVE_FILLS);
      expect(valueOf(header, 'background')).toBe(
        'var(--hf-waves-big) left bottom / 100% 46px no-repeat, var(--surface)',
      );
      expect(valueOf(header, 'padding-bottom')).toBe('46px');
      expect(valueOf(header, 'border-bottom')).toBe('0');
    });

    it(`${name}: dark keeps the waves and high contrast has a plain header`, () => {
      expect(rulesWith(rules, "[data-theme='dark'] .rb-header")).toHaveLength(0);
      const contrast = rulesWith(rules, "[data-theme='contrast'] .rb-header");
      expect(valueOf(contrast, 'background')).toBe('var(--surface)');
      expect(valueOf(contrast, 'padding-bottom')).toBe('0');
      expect(valueOf(contrast, 'border-bottom')).toBe('var(--border-card) solid var(--line)');
    });

    it(`${name}: the current nav link has a marigold underline and primary-text`, () => {
      const current = rulesWith(rules, ".rb-nav a[aria-current='page']");
      expect(valueOf(current, 'border-bottom-color')).toBe('var(--marigold)');
      expect(valueOf(current, 'color')).toBe('var(--primary-text)');
    });
  }
});
