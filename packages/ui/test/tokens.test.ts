// TC-R1-38-01 to TC-R1-38-04: the tokens CSS of the package comes from tokens.json.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareTokensCss, generateTokensCss, type TokensJson } from '../src/testing/index.js';
import {
  packageDir,
  parseRules,
  readText,
  repoDir,
  rulesWith,
  stripComments,
  valueOf,
} from './support/css.js';

const THEMES = ['light', 'dark', 'contrast'] as const;
const BLOCKS = { light: ':root', dark: "[data-theme='dark']", contrast: "[data-theme='contrast']" };

const tokensJsonText = readText(join(repoDir, 'docs/design-system/tokens.json'));
const loadTokens = (): TokensJson => JSON.parse(tokensJsonText) as TokensJson;
const tokensCssPath = join(packageDir, 'src/styles/tokens.css');
const committedCss = readText(tokensCssPath);
const rules = parseRules(committedCss);

function block(theme: (typeof THEMES)[number]) {
  return rulesWith(rules, BLOCKS[theme]);
}

function plainTokens(tokens: TokensJson) {
  return [
    ...tokens.spacing.tokens,
    ...tokens.radius.tokens,
    ...tokens.size.tokens,
    ...tokens.zIndex.tokens,
  ];
}

/** CSS keeps the meaning of a value with other spaces after commas. */
function sameValue(value: string | undefined): string | undefined {
  return value?.replace(/\s*,\s*/g, ',');
}

/** A CSS string can use ' or ": both have the same meaning. */
function sameQuotes(value: string | undefined): string | undefined {
  return value?.replace(/'/g, '"');
}

describe('tokens.css', () => {
  it('TC-R1-38-01 has each token of tokens.json in each theme block', () => {
    const tokens = loadTokens();
    expect(tokens.color.tokens).toHaveLength(62);
    expect(plainTokens(tokens)).toHaveLength(37);
    expect(tokens.shadow.tokens).toHaveLength(7);

    for (const theme of THEMES) {
      expect(block(theme), BLOCKS[theme]).not.toHaveLength(0);
      for (const token of tokens.color.tokens) {
        const raw = token.value[theme];
        const expected = raw.startsWith('{') ? `var(--${raw.slice(1, -1)})` : raw;
        expect(sameValue(valueOf(block(theme), `--${token.name}`)), `${token.name} ${theme}`).toBe(
          sameValue(expected),
        );
      }
      for (const shadow of tokens.shadow.tokens) {
        expect(sameValue(valueOf(block(theme), `--${shadow.name}`)), shadow.name).toBe(
          sameValue(shadow.value[theme]),
        );
      }
    }
    for (const token of plainTokens(tokens)) {
      expect(valueOf(block('light'), `--${token.name}`), token.name).toBe(token.value);
    }

    expect(valueOf(block('light'), '--primary')).toBe('#b5440c');
    expect(valueOf(block('dark'), '--primary')).toBe('#b5440c');
    expect(valueOf(block('contrast'), '--primary')).toBe('#ffd23f');
    expect(valueOf(block('light'), '--stitch')).toBe('var(--primary)');
    expect(valueOf(block('light'), '--required-mark')).toBe('var(--danger-text)');
    expect(valueOf(block('light'), '--control-h')).toBe('48px');
    expect(valueOf(block('light'), '--form-max')).toBe('760px');
    expect(valueOf(block('light'), '--z-modal')).toBe('1000');
    expect(valueOf(block('contrast'), '--shadow-sm')).toBe('none');
    expect(valueOf(block('contrast'), '--shadow-lg')).toBe('none');

    expect(compareTokensCss(tokens, committedCss)).toEqual([]);
  });

  it('TC-R1-38-02 (a) the generator gives the committed file byte for byte', () => {
    expect(generateTokensCss(loadTokens())).toBe(committedCss);
  });

  it('TC-R1-38-02 (b) a changed tokens.json gives one line with the token name', () => {
    const json2 = loadTokens();
    const primary = json2.color.tokens.find((token) => token.name === 'primary');
    if (primary === undefined) throw new Error('tokens.json has no primary token');
    primary.value.light = '#b5440d';

    expect(compareTokensCss(json2, committedCss)).toEqual([
      '--primary (light): CSS #b5440c, tokens.json #b5440d',
    ]);
  });

  it('TC-R1-38-03 (a) an empty CSS names each token in each place and does not throw', () => {
    const tokens = loadTokens();
    let result: string[] = [];
    expect(() => {
      result = compareTokensCss(tokens, '');
    }).not.toThrow();

    expect(result).toHaveLength(62 * 3 + 37 + 7 * 3);
    for (const theme of THEMES) {
      for (const token of [...tokens.color.tokens, ...tokens.shadow.tokens]) {
        expect(result).toContain(`--${token.name} (${theme}) missing`);
      }
    }
    for (const token of plainTokens(tokens)) {
      expect(result).toContain(`--${token.name} missing`);
    }
  });

  it('TC-R1-38-03 (b) a CSS without the 3 lines of --line-soft gives exactly 3 lines', () => {
    const withoutLineSoft = committedCss
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--line-soft:'))
      .join('\n');
    expect(committedCss.split('\n').length - withoutLineSoft.split('\n').length).toBe(3);

    expect(compareTokensCss(loadTokens(), withoutLineSoft)).toEqual([
      '--line-soft (light) missing',
      '--line-soft (dark) missing',
      '--line-soft (contrast) missing',
    ]);
  });

  it('TC-R1-38-04 has the 3 font families without Hindi, and no CSS file names Devanagari', () => {
    const root = block('light');
    expect(sameQuotes(valueOf(root, '--font-sans'))).toBe(
      '"Public Sans", "Noto Sans Bengali", system-ui, sans-serif',
    );
    expect(sameQuotes(valueOf(root, '--font-bn'))).toBe(
      '"Noto Sans Bengali", "Public Sans", system-ui, sans-serif',
    );
    expect(sameQuotes(valueOf(root, '--font-mono'))).toBe(
      '"JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, monospace',
    );
    expect(committedCss).not.toContain('--font-hi');

    const styleDir = join(packageDir, 'src/styles');
    const cssFiles = readdirSync(styleDir).filter((name) => name.endsWith('.css'));
    expect(cssFiles.sort()).toEqual([
      'additions.css',
      'console.css',
      'fonts.css',
      'index.css',
      'portal.css',
      'recipes.css',
      'tokens.css',
    ]);
    for (const name of cssFiles) {
      const text = readText(join(styleDir, name));
      expect(stripComments(text).trim(), `${name} has rules`).not.toBe('');
      for (const word of ['Devanagari', 'body-hi', ':lang(hi)']) {
        expect(text.includes(word), `${word} in ${name}`).toBe(false);
      }
    }
  });
});
