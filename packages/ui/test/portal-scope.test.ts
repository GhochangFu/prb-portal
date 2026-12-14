// R1-58: the portal scope `rb-portal` and the density tokens of layout A (revamp §6.1, §6.3,
// §12). The first block is a guard test: it passes on the tree before R1-58 and stays green.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareTokensCss, generateTokensCss, type TokensJson } from '../src/testing/index.js';
import { packageDir, parseRules, readText, repoDir, rulesWith, valueOf } from './support/css.js';

const TOKENS_CSS = join(packageDir, 'src/styles/tokens.css');
const RECIPES_CSS = join(packageDir, 'src/styles/recipes.css');
const TOKENS_JSON = join(repoDir, 'docs/design-system/tokens.json');
const BUNDLE_CSS = join(repoDir, 'docs/design-system/components/bundle.css');

/** The SHA-256 of the 4 files on the tree before R1-58. */
const SHA256: Readonly<Record<string, string>> = {
  [TOKENS_CSS]: '5605155935a9186b5bbce98f64ec8a64029f1bc23b6ed18f7a594c477eaa9f29',
  [RECIPES_CSS]: 'b2298f6c7cbfe60a009aa53549a5fcaa4fd851082083b024ce926b7790ac8748',
  [TOKENS_JSON]: 'a7a9122a541b3af70a63d3e2158f82acfe4137080b54e19da3826cf4901141f0',
  [BUNDLE_CSS]: '8500a2d7aea458876945479b032a98987513983b0bf864a827806a4157bf106d',
};

const COMPACT_PREFIXES = [
  '--density-',
  '--page-pad',
  '--bar-',
  '--wave-',
  '--grid-col-',
  '--side-col',
];

describe('the shared tokens (guard)', () => {
  it('TC-R1-58-01 the generated tokens and the recipes do not change', () => {
    const tokens = JSON.parse(readText(TOKENS_JSON)) as TokensJson;
    const tokensCss = readText(TOKENS_CSS);
    expect(compareTokensCss(tokens, tokensCss)).toEqual([]);
    expect(generateTokensCss(tokens)).toBe(tokensCss);

    const rules = parseRules(tokensCss);
    const root = rulesWith(rules, ':root').filter((rule) => rule.media.length === 0);
    expect(valueOf(root, '--container-max')).toBe('1200px');
    expect(valueOf(root, '--control-h')).toBe('48px');
    expect(valueOf(root, '--control-h-sm')).toBe('40px');
    expect(valueOf(root, '--header-h')).toBe('72px');
    expect(valueOf(root, '--form-max')).toBe('760px');

    const properties = rules.flatMap((rule) => rule.declarations.map((d) => d.property));
    expect(properties.length).toBeGreaterThan(0);
    for (const property of properties) {
      for (const prefix of COMPACT_PREFIXES) {
        expect(property.startsWith(prefix), property).toBe(false);
      }
    }

    for (const [file, sha] of Object.entries(SHA256)) {
      expect(createHash('sha256').update(readFileSync(file)).digest('hex'), file).toBe(sha);
    }
  });
});
