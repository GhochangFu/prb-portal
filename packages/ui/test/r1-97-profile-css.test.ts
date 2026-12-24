// R1-97 (Task C1): the rules of the condensed page head of the inner pages (.rb-inner-head) and of
// the profile in portal.css: 3 columns of values from 1200 px (owner answer Q12 a), the current
// section with a flat orange fill, and its raised look only in Light and Dark.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, valueOf, type CssRule } from './support/css.js';

const LOOK = ":where(html:not([data-theme='contrast']))";
const CURRENT = ".rb-portal .rb-profile-layout .rb-secnav a[aria-current='true']";
const rules = parseRules(readText(join(packageDir, 'src/styles/portal.css')));

function rulesOf(selector: string, ...media: string[]): CssRule[] {
  return rules.filter(
    (rule) => rule.selectors.includes(selector) && rule.media.join() === media.join(),
  );
}

function valuesOf(list: readonly CssRule[]): string {
  return list.flatMap((r) => r.declarations.map((d) => `${d.property}: ${d.value}`)).join('; ');
}

describe('the styles of the condensed profile', () => {
  it('TC-R1-97-60 (rules) the values are in 1, 2 and 3 columns', () => {
    const values = '.rb-portal .rb-profile-values';
    const columns = 'grid-template-columns';
    expect(valueOf(rulesOf(values), columns)).toBe('minmax(0, 1fr)');
    expect(valueOf(rulesOf(values, '(width >= 768px)'), columns)).toBe('repeat(2, minmax(0, 1fr))');
    expect(valueOf(rulesOf(values, '(width >= 1200px)'), columns)).toBe(
      'repeat(3, minmax(0, 1fr))',
    );
  });

  it('TC-R1-97-60 (rules) the current section is orange, with the raised look only in Light and Dark', () => {
    const base = rulesOf(CURRENT);
    expect(valueOf(base, 'background')).toBe('var(--primary)');
    expect(valueOf(base, 'color')).toBe('var(--on-primary)');
    expect(valueOf(rulesOf(`${CURRENT} svg`), 'color')).toBe('var(--on-primary)');
    expect(valueOf(rulesOf(`${CURRENT}:focus-visible`), 'outline-color')).toBe(
      'var(--focus-ring-inverse)',
    );
    expect(valuesOf(rulesOf(`${LOOK} ${CURRENT}`))).toContain(
      'linear-gradient(var(--primary-hi), var(--primary-lo)) var(--primary)',
    );
    // The colours of the user: no gradient behind the text.
    expect(
      valueOf(rulesOf(`${LOOK} ${CURRENT}`, '(forced-colors: active)'), 'background-image'),
    ).toBe('none');
  });

  it('TC-R1-97-60 (rules) the head and the current section obey the guards', () => {
    const own = rules.filter((rule) =>
      ['.rb-inner-head', '.rb-secnav a[aria-current'].some((part) => rule.selector.includes(part)),
    );
    expect(own.length).toBeGreaterThan(3);
    for (const rule of own) {
      const values = valuesOf([rule]);
      const look = ['--shadow-', '--radius-c', '--primary-hi', 'gradient('].some((part) =>
        values.includes(part),
      );
      for (const selector of rule.selectors) {
        expect(selector).toContain('.rb-portal');
        if (look) expect(selector.startsWith(LOOK), selector).toBe(true);
      }
      expect(values, rule.selector).not.toMatch(/font-size: [^;]*px|#[0-9a-f]{3}|!important/i);
    }
  });
});
