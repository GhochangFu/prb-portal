// R1-97 (Task C4): the rules of the condensed documents step in portal.css.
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

describe('the styles of the condensed documents step', () => {
  it('TC-R1-97-69 (rules) the document table is a card with a flat base and a head', () => {
    const base = rulesOf('.rb-portal .rb-doctable-wrap');
    expect(valueOf(base, 'border')).toBe('var(--border-card) solid var(--line)');
    expect(valueOf(base, 'border-radius')).toBe('var(--radius-base)');
    expect(valueOf(rulesOf(`${LOOK} .rb-portal .rb-doctable-wrap`), 'border-radius')).toBe(
      'var(--radius-control)',
    );
    expect(valueOf(rulesOf('.rb-portal .rb-doctable caption'), 'background')).toBe(
      'var(--surface-sunken)',
    );
  });

  it('TC-R1-97-69 (rules) a number and its unit stay on 1 line', () => {
    expect(valueOf(rulesOf('.rb-portal .rb-keep'), 'white-space')).toBe('nowrap');
  });

  it('TC-R1-97-69 (rules) the rules of a picture are in 1 column in the 2-column card', () => {
    const list = rules.filter((rule) =>
      rule.selectors.includes('.rb-portal .rb-upload-side summary + .rb-upload-rules'),
    );
    expect(valueOf(list, 'columns')).toBe('auto');
  });
});
