// R1-151 point 1: the style that hides the digits of an OTP, and the size of its button.
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, rulesWith } from '../support/css.js';

const rules = parseRules(readText(`${packageDir}src/styles/additions.css`));

describe('the style of the OTP as stars', () => {
  it('TC-R1-151-01 (style) the digits of a row that is not shown are hidden', () => {
    const hiding = rules.filter(({ declarations }) =>
      declarations.some(({ property }) => property === '-webkit-text-security'),
    );
    expect(hiding.map(({ selector }) => selector)).toEqual(['.rb-otp:not([data-shown]) input']);
    // No @media block: the digits are hidden on each screen.
    expect(hiding[0]?.media).toEqual([]);
    expect(hiding[0]?.declarations).toContainEqual({
      property: '-webkit-text-security',
      value: 'disc',
    });
  });

  it('TC-R1-151-11 (style) the button is 44 px high on a phone and is not there before hydration', () => {
    const button = rulesWith(rules, '.rb-otp-show');
    const phone = button.filter(({ media }) => media.includes('(width < 768px)'));
    expect(phone.flatMap(({ declarations }) => declarations)).toContainEqual({
      property: 'min-height',
      value: 'max(2.75rem, 44px)',
    });
    expect(rulesWith(rules, '.rb-otp-show[hidden]')[0]?.declarations).toEqual([
      { property: 'display', value: 'none' },
    ]);
  });
});
