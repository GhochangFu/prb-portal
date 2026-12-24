// R1-97 (Tasks C6 and C7): the rules of the band of the submitted page and of the condensed cards of
// "My applications" in portal.css.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, valueOf, type CssRule } from './support/css.js';

const rules = parseRules(readText(join(packageDir, 'src/styles/portal.css')));
const LOOK = ":where(html:not([data-theme='contrast']))";

function rulesOf(selector: string, ...media: string[]): CssRule[] {
  return rules.filter(
    (rule) => rule.selectors.includes(selector) && rule.media.join() === media.join(),
  );
}

describe('the styles of the submitted page', () => {
  it('TC-R1-97-73 (rules) the band has a flat navy base with a border, then the raised look', () => {
    const base = rulesOf('.rb-portal .rb-submitted');
    expect(valueOf(base, 'background')).toBe('var(--brand-deep)');
    expect(valueOf(base, 'color')).toBe('var(--on-brand-deep)');
    expect(valueOf(base, 'border')).toBe('var(--border-card) solid var(--brand-deep-line)');
    expect(valueOf(rulesOf(`${LOOK} .rb-portal .rb-submitted`), 'background')).toContain(
      'linear-gradient',
    );
    expect(valueOf(rulesOf('.rb-portal .rb-submitted :focus-visible'), 'outline-color')).toBe(
      'var(--focus-ring-inverse)',
    );
  });

  it('TC-R1-97-73 (rules) a date line ends only between the date and the time', () => {
    expect(valueOf(rulesOf('.rb-portal .rb-dateline'), 'white-space')).toBe('nowrap');
    expect(valueOf(rulesOf('.rb-portal .rb-dateline wbr'), 'white-space')).toBe('normal');
  });

  it('TC-R1-97-73 (rules) a rule of the band does not name a class of another screen', () => {
    const band = rules.filter((rule) => rule.selector.includes('rb-submitted'));
    expect(band.length).toBeGreaterThan(5);
    for (const rule of band) expect(rule.selector).not.toMatch(/rb-dash|rb-drive-|rb-account/);
  });
});

describe('the styles of My applications', () => {
  it('TC-R1-97-74 (rules) the head has the sunken ground; the bar has the date and the actions', () => {
    const head = rulesOf('.rb-portal .rb-appcard-head');
    expect(valueOf(head, 'background')).toBe('var(--surface-sunken)');
    expect(valueOf(head, 'border-bottom')).toBe('var(--border-card) solid var(--line)');
    const bar = rulesOf('.rb-portal .rb-appcard-bar');
    expect(valueOf(bar, 'display')).toBe('flex');
    expect(valueOf(bar, 'flex-wrap')).toBe('wrap');
  });

  it('TC-R1-97-74 (rules) the empty status line of a download stays in the accessibility tree', () => {
    // With display: none, a screen reader can miss the text that comes later.
    const empty = rulesOf('.rb-portal .rb-appcard-bar .rb-small:empty');
    expect(valueOf(empty, 'display')).toBeUndefined();
    expect(valueOf(empty, 'visibility')).toBeUndefined();
    expect(valueOf(empty, 'position')).toBe('absolute');
  });
});
