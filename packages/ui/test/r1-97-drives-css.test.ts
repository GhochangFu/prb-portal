// R1-97 (Task C2): the rules of the condensed advertisements in portal.css: the strip of facts above
// the rules, the result word at the right side, and no gradient or shadow in High contrast.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, valueOf } from './support/css.js';

const rules = parseRules(readText(join(packageDir, 'src/styles/portal.css')));

describe('the styles of the condensed advertisements', () => {
  it('TC-R1-97-63 (rules) the facts are above the rules and keep the order of the page', () => {
    const of = (selector: string) =>
      rules.filter((rule) => rule.selectors.includes(selector) && rule.media.length === 0);
    const card = '.rb-portal .rb-drive-card';
    expect(valueOf(of(card), 'flex-flow')).toBe('row wrap');
    // The last date comes after the rules in the page (the order of before): `order` puts it first
    // in the strip. The rules and the foot follow the strip.
    expect(valueOf(of(`${card} .rb-deadline`), 'order')).toBe('1');
    expect(valueOf(of(`${card} .rb-drive-fact`), 'order')).toBe('2');
    expect(valueOf(of(`${card} > .rb-card-body`), 'order')).toBe('3');
    expect(valueOf(of(`${card} > .rb-card-foot`), 'order')).toBe('4');
  });

  it('TC-R1-97-63 (rules) a result has the colours and the border of its state', () => {
    for (const [name, tone] of [
      ['ok', 'success'],
      ['no', 'danger'],
      ['unknown', 'info'],
    ] as const) {
      const own = rules.filter((rule) =>
        rule.selectors.includes(`.rb-portal .rb-drive-card .rb-rule-${name}`),
      );
      expect(valueOf(own, 'border-color'), name).toBe(`var(--${tone}-line)`);
      expect(valueOf(own, 'background'), name).toBe(`var(--${tone}-soft)`);
      expect(valueOf(own, 'color'), name).toBe(`var(--${tone}-text)`);
    }
  });
});
