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
});
