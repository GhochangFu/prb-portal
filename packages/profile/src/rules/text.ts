// The rules of a free text and of a value of a list. A loop, not a regular expression with
// alternatives at the 2 ends: the time stays linear for each value.
import type { FieldCode } from './codes.js';

export type TextResult = { ok: true; value: string } | { ok: false; code: FieldCode };

const FORMAT = /^\p{Cf}$/u;
// The zero width non-joiner and joiner: a Bengali text needs them.
const JOINERS = new Set([0x200c, 0x200d]);

// A lone UTF-16 surrogate: an item of the string iterator that is 1 surrogate, U+D800 to U+DFFF.
function isSurrogate(codePoint: number): boolean {
  return codePoint >= 0xd800 && codePoint <= 0xdfff;
}

// True when the text has a UTF-16 surrogate (U+D800 to U+DFFF) that is not part of a valid pair.
export function hasLoneSurrogate(value: string): boolean {
  for (const char of value) {
    if (isSurrogate(char.codePointAt(0) ?? 0)) return true;
  }
  return false;
}

// A control character, a line or paragraph separator, a bidirectional control, a lone surrogate,
// or another character of the category Cf (format) except the 2 joiners.
function isForbidden(char: string): boolean {
  const codePoint = char.codePointAt(0) ?? 0;
  if (isSurrogate(codePoint)) return true;
  if (codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f)) return true;
  if (codePoint === 0x2028 || codePoint === 0x2029) return true;
  if (codePoint >= 0x202a && codePoint <= 0x202e) return true;
  if (codePoint >= 0x2066 && codePoint <= 0x2069) return true;
  return FORMAT.test(char) && !JOINERS.has(codePoint);
}

// Remove the U+0020 spaces at the 2 ends.
export function trimSpaces(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charAt(start) === ' ') start += 1;
  while (end > start && value.charAt(end - 1) === ' ') end -= 1;
  return value.slice(start, end);
}

export function codePointCount(value: string): number {
  return Array.from(value).length;
}

// A free text: the control check runs on the input. Then each run of white space becomes 1 space,
// the spaces at the 2 ends are removed, and the text is made NFC. Empty: required. More code
// points than max: too_long.
export function checkText(input: string, max: number): TextResult {
  for (const char of input) {
    if (isForbidden(char)) return { ok: false, code: 'invalid_character' };
  }
  const value = trimSpaces(input.replace(/\s+/gu, ' ')).normalize('NFC');
  if (value === '') return { ok: false, code: 'required' };
  if (codePointCount(value) > max) return { ok: false, code: 'too_long' };
  return { ok: true, value };
}

// A value of a fixed list. The value is not changed: a value with other letter case or with
// spaces is not in the list.
export function checkChoice<T extends string>(
  input: string,
  list: readonly T[],
): { ok: true; value: T } | { ok: false; code: FieldCode } {
  if (input === '') return { ok: false, code: 'required' };
  const value = list.find((item) => item === input);
  return value === undefined ? { ok: false, code: 'value_not_allowed' } : { ok: true, value };
}
