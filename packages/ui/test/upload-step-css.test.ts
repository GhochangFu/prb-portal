// R1-60: the rules of the upload step in the portal scope (revamp §6.3, §8; Global Constraints of
// the plan: each new portal rule has `.rb-portal` in each selector, no `!important`, no px value of
// `font-size`).
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, rulesWith, valueOf } from './support/css.js';

const PORTAL_CSS = join(packageDir, 'src/styles/portal.css');
const PARTS = ['rb-upload-card', 'rb-chip', 'rb-ruleswin', 'rb-doctable', 'rb-crop-'];

describe('the upload step rules of portal.css', () => {
  it('TC-R1-60-03 (CSS) the upload step rules are in the portal scope', () => {
    const rules = parseRules(readText(PORTAL_CSS));
    const mine = rules.filter((rule) => PARTS.some((part) => rule.selector.includes(part)));
    expect(mine.length).toBeGreaterThan(0);
    for (const rule of mine) {
      for (const selector of rule.selectors) {
        expect(selector, rule.selector).toContain('.rb-portal');
      }
      for (const { property, value } of rule.declarations) {
        expect(value, `${rule.selector} ${property}`).not.toContain('!important');
        if (property === 'font-size') {
          expect(value, `${rule.selector} font-size`).not.toMatch(/\d(\.\d+)?px/);
        }
      }
    }
    const chips = rulesWith(rules, '.rb-portal .rb-chips');
    expect(valueOf(chips, 'flex-wrap')).toBe('wrap');
  });

  it('TC-R1-60-33 (CSS) the print boxes have the real size', () => {
    const rules = parseRules(readText(PORTAL_CSS));
    // 96 CSS px for each inch, 2.54 cm for each inch.
    const px = (cm: number): string => ((cm / 2.54) * 96).toFixed(2);
    expect([px(3.5), px(4.5), px(9.2), px(2.4)]).toEqual(['132.28', '170.08', '347.72', '90.71']);
    const photo = rulesWith(rules, '.rb-portal .rb-crop-print-photo');
    expect(valueOf(photo, 'width')).toContain(`${px(3.5)}px`);
    expect(valueOf(photo, 'aspect-ratio')).toBe(`${px(3.5)} / ${px(4.5)}`);
    const sign = rulesWith(rules, '.rb-portal .rb-crop-print-sign');
    expect(valueOf(sign, 'width')).toContain(`${px(9.2)}px`);
    expect(valueOf(sign, 'aspect-ratio')).toBe(`${px(9.2)} / ${px(2.4)}`);
  });

  it('TC-R1-15-67 (CSS) the buttons of the read-only upload panel are a touch target on a phone', () => {
    const css = readText(PORTAL_CSS);
    // The read-only panel of a closed drive is outside `rb-compact`, so its small buttons need
    // their own phone rule (revamp §6.3: 44 px on a phone).
    expect(css).toMatch(
      /@media \(width < 768px\) \{\s*\.rb-portal \.rb-upload-readonly \.rb-btn \{\s*min-height: max\(2\.75rem, var\(--target-min\)\);/,
    );
  });
});
