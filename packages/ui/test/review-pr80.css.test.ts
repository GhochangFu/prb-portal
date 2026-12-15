// R1-59, review of PR #80 by the owner (2026-12-15), fix 2 (CSS): in the compact scope the 3 boxes
// of a date field stay on 1 line in a cell of the field grid. The date field outside the compact
// scope (the profile screen) keeps the rules of recipes.css.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, type CssRule } from './support/css.js';

const PORTAL_CSS = join(packageDir, 'src/styles/portal.css');
const FIELD = '.rb-portal .rb-compact .rb-dob > .rb-field';

function rules(): CssRule[] {
  return parseRules(readText(PORTAL_CSS));
}

function valueFor(all: CssRule[], selector: string, property: string): string | undefined {
  let value: string | undefined;
  for (const rule of all) {
    if (rule.media.length > 0 || !rule.selectors.includes(selector)) continue;
    for (const declaration of rule.declarations) {
      if (declaration.property === property) value = declaration.value;
    }
  }
  return value;
}

describe('fix 2: the date field on 1 line in the compact scope (review of #80)', () => {
  it('TC-R1-59-58 (unit) each box of a date field shrinks, never below a touch target', () => {
    const all = rules();
    // A line break of a flex row comes before the shrink: the row does not wrap.
    expect(valueFor(all, '.rb-portal .rb-compact .rb-dob', 'flex-wrap')).toBe('nowrap');
    // Day and month from 88 px, the year from 160 px (the widths of recipes.css), each can shrink.
    expect(valueFor(all, FIELD, 'flex')).toBe('0 1 var(--field-w-xs)');
    expect(valueFor(all, `${FIELD}:last-child`, 'flex-basis')).toBe('var(--field-w-sm)');
    expect(valueFor(all, FIELD, 'min-width')).toBe('max(2.75rem, 44px)');
    expect(valueFor(all, '.rb-portal .rb-compact .rb-dob .rb-input', 'max-width')).toBe('none');
  });

  it('TC-R1-59-58 (unit) each rule of portal.css on the date field is in the compact scope', () => {
    const selectors = rules()
      .flatMap((rule) => rule.selectors)
      .filter((selector) => selector.includes('.rb-dob'));
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      expect(selector, selector).toMatch(/^\.rb-portal \.rb-compact \.rb-dob\b/);
    }
  });
});
