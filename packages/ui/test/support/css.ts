// A small CSS reader for the style tests (Task 2 of R1-38). It is enough for the style sheets of
// this package: rules, @media and @font-face blocks, comments. It is not a full CSS parser.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface CssRule {
  /** The selector text with the white space made into one space, or the at-rule (`@font-face`). */
  selector: string;
  /** The selectors of a selector list, each with one space for white space. */
  selectors: string[];
  /** The declarations in their order. A value keeps its text, with one space for white space. */
  declarations: { property: string; value: string }[];
  /** The conditions of the @media blocks around the rule, from the outside in. */
  media: string[];
}

export const packageDir = fileURLToPath(new URL('../../', import.meta.url));
export const repoDir = fileURLToPath(new URL('../../../../', import.meta.url));

export function readText(path: string): string {
  return readFileSync(path, 'utf8');
}

export function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function oneSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Splits a selector list at the commas that are not inside brackets. */
export function splitSelectors(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of selector) {
    if (char === '(' || char === '[') depth += 1;
    if (char === ')' || char === ']') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(oneSpace(current));
      current = '';
    } else {
      current += char;
    }
  }
  parts.push(oneSpace(current));
  return parts.filter((part) => part !== '');
}

function parseDeclarations(body: string): { property: string; value: string }[] {
  return body
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => {
      const colon = part.indexOf(':');
      return {
        property: part.slice(0, colon).trim(),
        value: oneSpace(part.slice(colon + 1)),
      };
    });
}

/** Reads all rules of a style sheet, also the rules inside @media blocks. */
export function parseRules(css: string): CssRule[] {
  const text = stripComments(css);
  const rules: CssRule[] = [];
  const media: string[] = [];
  let start = 0;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '{') {
      const prelude = oneSpace(text.slice(start, index));
      if (prelude.startsWith('@media') || prelude.startsWith('@container')) {
        // A @container block is kept with its at-rule name, so that it differs from a @media block.
        media.push(
          prelude.startsWith('@media') ? oneSpace(prelude.slice('@media'.length)) : prelude,
        );
        index += 1;
        start = index;
        continue;
      }
      const end = text.indexOf('}', index);
      rules.push({
        selector: prelude,
        selectors: prelude.startsWith('@') ? [prelude] : splitSelectors(prelude),
        declarations: parseDeclarations(text.slice(index + 1, end)),
        media: [...media],
      });
      index = end + 1;
      start = index;
      continue;
    }
    if (char === '}') {
      media.pop();
      index += 1;
      start = index;
      continue;
    }
    if (char === ';' && text.slice(start, index).trim().startsWith('@')) {
      // An at-rule without a block, for example @import.
      index += 1;
      start = index;
      continue;
    }
    index += 1;
  }
  return rules;
}

/** The rules that have the selector in their selector list. */
export function rulesWith(rules: CssRule[], selector: string): CssRule[] {
  const wanted = oneSpace(selector);
  return rules.filter((rule) => rule.selectors.includes(wanted));
}

/** The value of the property in the rules, the last one wins. */
export function valueOf(rules: CssRule[], property: string): string | undefined {
  let value: string | undefined;
  for (const rule of rules) {
    for (const declaration of rule.declarations) {
      if (declaration.property === property) value = declaration.value;
    }
  }
  return value;
}

/** All class names with the prefix (`.rb-x` for `rb-`) of a style sheet, without comments. */
export function classNames(css: string, prefix: string): Set<string> {
  // A fixed pattern and a prefix filter: semgrep (CI job sast) refuses a RegExp from an argument.
  const names = stripComments(css).match(/\.[a-z][a-z0-9-]*/g) ?? [];
  return new Set(names.filter((name) => name.startsWith(`.${prefix}`)));
}
