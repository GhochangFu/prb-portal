// The frame of the crop canvas (R1-15 item gate D4, WCAG 1.4.11): the canvas is filled white. Its
// border needs 3:1 or more on the white canvas or on the surface around it, in each theme.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio, type TokensJson } from '../src/testing/index.js';
import { packageDir, parseRules, readText, repoDir, rulesWith, valueOf } from './support/css.js';

const THEMES = ['light', 'dark', 'contrast'] as const;
const tokens = JSON.parse(readText(join(repoDir, 'docs/design-system/tokens.json'))) as TokensJson;

function colour(name: string, theme: (typeof THEMES)[number]): string {
  const token = tokens.color.tokens.find((t) => t.name === name);
  if (token === undefined) throw new Error(`tokens.json has no colour ${name}`);
  const value = token.value[theme];
  return value.startsWith('{') ? colour(value.slice(1, -1), theme) : value;
}

describe('the crop frame', () => {
  it('TC-R1-15-67 gate D4: the border of the crop canvas has 3:1 or more on white or on the surface', () => {
    const rules = parseRules(readText(join(packageDir, 'src/styles/additions.css')));
    const border = valueOf(rulesWith(rules, '.rb-crop-canvas'), 'border') ?? '';
    const token = /var\(--([a-z-]+)\)$/.exec(border)?.[1] ?? '';
    for (const theme of THEMES) {
      const onWhite = contrastRatio(colour(token, theme), '#ffffff');
      const onSurface = contrastRatio(colour(token, theme), colour('surface', theme));
      expect(Math.max(onWhite, onSurface), `${theme}: --${token}`).toBeGreaterThanOrEqual(3);
    }
  });
});
