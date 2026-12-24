// R1-97: the repairs of the screen check of the inner pages in portal.css.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, valueOf } from './support/css.js';

const rules = parseRules(readText(join(packageDir, 'src/styles/portal.css')));
const of = (selector: string) =>
  rules.filter((rule) => rule.selectors.includes(selector) && rule.media.length === 0);

describe('R1-97: repairs of the screen check', () => {
  it('TC-R1-97-77 (css) an inactive button has a dashed border in each theme', () => {
    expect(
      valueOf(of(".rb-portal .rb-btn:is([disabled], [aria-disabled='true'])"), 'border-style'),
    ).toBe('dashed');
  });

  it('TC-R1-97-77 (css) the slash of the breadcrumb is at the end of its part', () => {
    const list = '.rb-portal .rb-breadcrumb.rb-compact';
    expect(valueOf(of(`${list} li + li::before`), 'content')).toBe('none');
    expect(valueOf(of(`${list} li:not(:last-child)::after`), 'content')).toBe("'/'");
  });
});
