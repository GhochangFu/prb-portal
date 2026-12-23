// R1-97 (Task C3): the rules of the condensed application steps and of the start page in portal.css.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, valueOf, type CssRule } from './support/css.js';

const rules = parseRules(readText(join(packageDir, 'src/styles/portal.css')));
const LOOK = ":where(html:not([data-theme='contrast']))";
const WIDE = '(width >= 768px)';

function rulesOf(selector: string, ...media: string[]): CssRule[] {
  return rules.filter(
    (rule) => rule.selectors.includes(selector) && rule.media.join() === media.join(),
  );
}

describe('the styles of the condensed application steps', () => {
  it('TC-R1-97-65 (rules) a step is as wide as its name; the steps never cut a word', () => {
    expect(valueOf(rulesOf('.rb-portal .rb-hstepper-list', WIDE), 'flex-wrap')).toBe('wrap');
    expect(valueOf(rulesOf('.rb-portal .rb-hstepper-list > li', WIDE), 'flex')).toBe('1 1 auto');
  });

  it('TC-R1-97-66 (rules) the button is at the right side of the foot from 768 px', () => {
    const foot = '.rb-portal .rb-hstepper ~ .rb-workspace .rb-stepcard-foot';
    expect(valueOf(rulesOf(foot, WIDE), 'flex-direction')).toBe('row-reverse');
    expect(rulesOf(foot)).toEqual([]);
  });

  it('TC-R1-97-66 (rules) the read card has a flat base with a border', () => {
    const base = rulesOf('.rb-portal .rb-readcard');
    expect(valueOf(base, 'border')).toBe('var(--border-card) solid var(--line)');
    expect(valueOf(base, 'border-radius')).toBe('var(--radius-base)');
    expect(valueOf(rulesOf(`${LOOK} .rb-portal .rb-readcard`), 'border-radius')).toBe(
      'var(--radius-control)',
    );
  });

  it('TC-R1-97-68 (rules) the start card has a head and a foot of the full width', () => {
    expect(valueOf(rulesOf('.rb-portal .rb-la-card.rb-start'), 'padding')).toBe('0');
    expect(valueOf(rulesOf('.rb-portal .rb-start-foot'), 'justify-content')).toBe('flex-end');
    expect(valueOf(rulesOf('.rb-portal .rb-start-foot'), 'background')).toBe(
      'var(--surface-sunken)',
    );
  });
});

describe('R1-97: repairs of the look check', () => {
  it('TC-R1-97-77 (css) the steps button keeps its width and its text on 1 line', () => {
    expect(valueOf(rulesOf('.rb-portal .rb-hstepper-toggle'), 'flex')).toBe('none');
  });
});
