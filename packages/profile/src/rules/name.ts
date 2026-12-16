// The rule of the names of the father and of the mother. It uses the name rule of the accounts
// (owner answer Q7 of R1-06), and it gives a more exact code for an empty, a long or a mixed name.
import { normalizeName } from '@prb/accounts/name';
import type { TextResult } from './text.js';
import { codePointCount, trimSpaces } from './text.js';

const NAME_MAX = 100;
const LATIN_LETTER = /[A-Za-z]/;
// The Bengali block, U+0980 to U+09FF.
const BENGALI = /[ঀ-৿]/;

// The same steps as normalizeName: the U+0020 spaces at the 2 ends are removed, each run of
// spaces becomes 1 space, and the text is made NFC. The value is the result of normalizeName.
// max is the maximum length in code points (the default is the length of a parent name).
export function checkName(input: string, max: number = NAME_MAX): TextResult {
  const text = trimSpaces(input).replace(/ {2,}/g, ' ').normalize('NFC');
  if (text === '') return { ok: false, code: 'required' };
  if (codePointCount(text) > max) return { ok: false, code: 'too_long' };
  if (LATIN_LETTER.test(text) && BENGALI.test(text)) {
    return { ok: false, code: 'name_mixed_script' };
  }
  try {
    return { ok: true, value: normalizeName(text) };
  } catch {
    return { ok: false, code: 'name_invalid' };
  }
}
