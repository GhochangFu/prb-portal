// R1-97 (Task C5): the rules of the condensed preview step in portal.css.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, valueOf, type CssRule } from './support/css.js';

const rules = parseRules(readText(join(packageDir, 'src/styles/portal.css')));

function rulesOf(selector: string, ...media: string[]): CssRule[] {
  return rules.filter(
    (rule) => rule.selectors.includes(selector) && rule.media.join() === media.join(),
  );
}

describe('the styles of the condensed preview step', () => {
  it('TC-R1-97-71 (rules) the answers and the confirmation follow the width of the card', () => {
    expect(valueOf(rulesOf('.rb-portal .rb-preview'), 'container-type')).toBe('inline-size');
    expect(valueOf(rulesOf('.rb-portal .rb-preview-cols'), 'grid-template-columns')).toBe(
      'minmax(0, 1fr)',
    );
  });

  it('TC-R1-97-71 (rules) a value is below its label, at the start of the line', () => {
    const base = '.rb-portal .rb-preview-group > .rb-preview-list';
    expect(valueOf(rulesOf(`${base} > div`), 'display')).toBe('block');
    expect(valueOf(rulesOf(`${base} dd`), 'text-align')).toBe('start');
    expect(valueOf(rulesOf(`${base} dd`), 'overflow-wrap')).toBe('anywhere');
  });

  it('TC-R1-97-71 (rules) a date of the lock text stays on 1 line', () => {
    expect(valueOf(rulesOf('.rb-portal .rb-preview-lock time'), 'white-space')).toBe('nowrap');
  });
});
