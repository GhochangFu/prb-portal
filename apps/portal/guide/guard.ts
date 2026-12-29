// The guard of the pictures (R1-144): the script reads the text of a page before each picture. A
// picture never shows a one-time code or a password, an Aadhaar number, or the old name of the
// category Unreserved (UR).

export type Problem = 'secret' | 'aadhaar' | 'general';

// 12 digits, also in groups of 4. A mobile number with +91 has 12 digits too: it has the sign `+`.
const AADHAAR = /(?<![\d+])\d{4}([ -]?)\d{4}\1\d{4}(?!\d)/;
// A line that is the name of a category. "General instructions" is not one.
const GENERAL = /^(?:category\s*:?\s*)?general(?:\s*\(.*\)|\s+category)?$/i;
const DIGITS_ONLY = /^\d+$/;

const isDigit = (char: string | undefined): boolean => char !== undefined && /^\d$/.test(char);

/** true when the code starts at this place. White space between its digits does not count. */
function codeStartsAt(text: string, start: number, code: string): boolean {
  if (isDigit(text[start - 1])) return false;
  let at = start;
  for (const digit of code) {
    while (at > start && /^\s$/.test(text[at] ?? '')) at += 1;
    if (text[at] !== digit) return false;
    at += 1;
  }
  return !isDigit(text[at]);
}

function hasSecret(text: string, secret: string): boolean {
  if (secret === '') return false;
  if (!DIGITS_ONLY.test(secret)) return text.includes(secret);
  // A code can be in boxes of 1 digit, also with other digits before it: "2018 4 8 2 9 1 5".
  for (let at = 0; at < text.length; at += 1) if (codeStartsAt(text, at, secret)) return true;
  return false;
}

/** Why the page of the text must not be in a picture, or `null`. */
export function problemOf(text: string, secrets: readonly string[]): Problem | null {
  if (secrets.some((secret) => hasSecret(text, secret))) return 'secret';
  if (AADHAAR.test(text)) return 'aadhaar';
  return text.split('\n').some((line) => GENERAL.test(line.trim())) ? 'general' : null;
}

/** The text with no secret: a message of the browser can have a typed value. */
export function redact(text: string, secrets: readonly string[]): string {
  return secrets
    .filter((secret) => secret !== '')
    .reduce((result, secret) => result.replaceAll(secret, '***'), text);
}
