// The tokens CSS of the package comes from docs/design-system/tokens.json (R1-38, TC-R1-38-01 to
// TC-R1-38-04). scripts/generate-tokens.mjs writes src/styles/tokens.css with generateTokensCss.
// compareTokensCss lets a test find a token of the JSON that the CSS does not have.

export type Theme = 'light' | 'dark' | 'contrast';

export interface ThemedToken {
  name: string;
  /** A colour, `rgba(...)`, a shadow, or an alias `{other-token}`. */
  value: Record<Theme, string>;
  usage?: string;
}

export interface PlainToken {
  name: string;
  value: string;
  usage?: string;
}

/** The parts of docs/design-system/tokens.json that the tokens CSS uses. */
export interface TokensJson {
  color: { tokens: ThemedToken[] };
  shadow: { tokens: ThemedToken[] };
  type: { families: { sans: string; bn: string; mono: string } };
  spacing: { tokens: PlainToken[] };
  radius: { tokens: PlainToken[] };
  size: { tokens: PlainToken[] };
  zIndex: { tokens: PlainToken[] };
}

const THEMES: readonly Theme[] = ['light', 'dark', 'contrast'];

const SELECTORS: Record<Theme, string> = {
  light: ':root',
  dark: "[data-theme='dark']",
  contrast: "[data-theme='contrast']",
};

/**
 * Owner decision 2 (English and Bengali only): the sans stack has no Devanagari font, so the
 * family of tokens.json is not used for `--font-sans`.
 */
const FONT_SANS = '"Public Sans", "Noto Sans Bengali", system-ui, sans-serif';

function plainTokens(tokens: TokensJson): PlainToken[] {
  return [
    ...tokens.spacing.tokens,
    ...tokens.radius.tokens,
    ...tokens.size.tokens,
    ...tokens.zIndex.tokens,
  ];
}

/** The CSS value of a themed token: an alias `{name}` becomes `var(--name)`. */
function cssValue(value: string): string {
  return value.startsWith('{') && value.endsWith('}') ? `var(--${value.slice(1, -1)})` : value;
}

/** The text that Prettier keeps: single quotes and one space after each comma. */
function prettierValue(value: string): string {
  return value.replace(/"/g, "'").replace(/\s*,\s*/g, ', ');
}

/** The line width of Prettier (.prettierrc). */
const LINE_WIDTH = 100;

/**
 * A declaration. A list of shadows that is longer than a line starts on the next line, and each line
 * takes as many shadows as fit, as Prettier does (R1-96).
 */
function declaration(name: string, value: string): string {
  const text = prettierValue(value);
  const line = `  --${name}: ${text};`;
  if (line.length <= LINE_WIDTH) return line;
  // The commas between the shadows, and not those inside rgba(...).
  const parts = text.split(/, (?![^(]*\))/);
  const lines: string[] = [];
  let current = '';
  for (const [index, part] of parts.entries()) {
    const item = part + (index === parts.length - 1 ? ';' : ',');
    if (current !== '' && `    ${current} ${item}`.length > LINE_WIDTH) {
      lines.push(current);
      current = item;
    } else {
      current = current === '' ? item : `${current} ${item}`;
    }
  }
  return [`  --${name}:`, ...[...lines, current].map((entry) => `    ${entry}`)].join('\n');
}

function themeLines(tokens: TokensJson, theme: Theme): string[] {
  return [...tokens.color.tokens, ...tokens.shadow.tokens].map((token) =>
    declaration(token.name, cssValue(token.value[theme])),
  );
}

/** The text of src/styles/tokens.css, in the format that Prettier keeps. */
export function generateTokensCss(tokens: TokensJson): string {
  const root = [
    declaration('font-sans', FONT_SANS),
    declaration('font-bn', tokens.type.families.bn),
    declaration('font-mono', tokens.type.families.mono),
    ...plainTokens(tokens).map((token) => declaration(token.name, token.value)),
    ...themeLines(tokens, 'light'),
  ];
  return [
    '/* Generated from docs/design-system/tokens.json by scripts/generate-tokens.mjs. Do not edit. */',
    `${SELECTORS.light} {`,
    ...root,
    '}',
    `${SELECTORS.dark} {`,
    ...themeLines(tokens, 'dark'),
    '}',
    `${SELECTORS.contrast} {`,
    ...themeLines(tokens, 'contrast'),
    '}',
    '',
  ].join('\n');
}

/** The custom properties of each block of a style sheet, by selector. The last value wins. */
function readBlocks(cssText: string): Map<string, Map<string, string>> {
  const blocks = new Map<string, Map<string, string>>();
  const text = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = (match[1] ?? '').trim().replace(/"/g, "'");
    const properties = blocks.get(selector) ?? new Map<string, string>();
    for (const part of (match[2] ?? '').split(';')) {
      const colon = part.indexOf(':');
      const name = part.slice(0, colon).trim();
      if (colon > 0 && name.startsWith('--')) {
        properties.set(name, part.slice(colon + 1).trim());
      }
    }
    blocks.set(selector, properties);
  }
  return blocks;
}

/** Two values are the same when they differ only in spaces, quotes or letter case. */
function normalize(value: string): string {
  return value
    .replace(/"/g, "'")
    .replace(/\s*([,()])\s*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** One line for each difference. Empty array: the CSS agrees with the JSON. Never throws. */
export function compareTokensCss(tokens: TokensJson, cssText: string): string[] {
  const blocks = readBlocks(cssText);
  const differences: string[] = [];
  const check = (label: string, actual: string | undefined, expected: string): void => {
    if (actual === undefined) {
      differences.push(`${label} missing`);
    } else if (normalize(actual) !== normalize(expected)) {
      differences.push(`${label}: CSS ${actual}, tokens.json ${expected}`);
    }
  };

  const root = blocks.get(SELECTORS.light);
  for (const token of plainTokens(tokens)) {
    check(`--${token.name}`, root?.get(`--${token.name}`), token.value);
  }
  for (const theme of THEMES) {
    const block = blocks.get(SELECTORS[theme]);
    for (const token of [...tokens.color.tokens, ...tokens.shadow.tokens]) {
      const name = `--${token.name}`;
      check(`${name} (${theme})`, block?.get(name), cssValue(token.value[theme]));
    }
  }
  return differences;
}
