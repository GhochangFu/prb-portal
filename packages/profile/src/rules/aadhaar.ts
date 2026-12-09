// The Aadhaar check (owner decision 2): the format of 12 digits and the Verhoeff check digit. This
// file has no import: the portal form and the API use the same check.

export type AadhaarCheck = { ok: true; value: string } | { ok: false; error: 'aadhaar_invalid' };

// 12 ASCII digits, or 3 groups of 4 digits with 1 space between the groups. The first digit is 2
// to 9. The back reference makes the 2 separators the same.
const AADHAAR_FORM = /^[2-9][0-9]{3}( ?)[0-9]{4}\1[0-9]{4}$/;
// Only these characters are removed at the 2 ends: space, tab, line feed and carriage return. A
// fixed set, not \s, so no other Unicode space is removed.
const END_SPACE = new Set([' ', '\t', '\n', '\r']);

// The Verhoeff tables: d is the multiplication of the dihedral group D5, p is the permutation of
// each place.
const D = [
  '0123456789',
  '1234067895',
  '2340178956',
  '3401289567',
  '4012395678',
  '5987604321',
  '6598710432',
  '7659821043',
  '8765932104',
  '9876543210',
].map(digitsOf);
const P = [
  '0123456789',
  '1576283094',
  '5803796142',
  '8916043527',
  '9453126870',
  '4286573901',
  '2793806415',
  '7046913258',
].map(digitsOf);

// Remove the END_SPACE characters at the 2 ends. A loop, not a regular expression: the time stays
// linear for each value.
function trimEnds(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && END_SPACE.has(value.charAt(start))) start += 1;
  while (end > start && END_SPACE.has(value.charAt(end - 1))) end -= 1;
  return value.slice(start, end);
}

function digitsOf(text: string): number[] {
  return Array.from(text, Number);
}

// The digits from the right. The number is valid when the result is 0.
function verhoeffValid(digits: string): boolean {
  let c = 0;
  const count = digits.length;
  for (let i = 0; i < count; i += 1) {
    const digit = Number(digits.charAt(count - 1 - i));
    c = D[c]?.[P[i % 8]?.[digit] ?? 0] ?? 0;
  }
  return c === 0;
}

const INVALID: AadhaarCheck = { ok: false, error: 'aadhaar_invalid' };

// The white space at the 2 ends is removed. value is the 12 digits. The failure has no other
// detail: it never holds a part of the input.
export function checkAadhaar(input: string): AadhaarCheck {
  const text = trimEnds(input);
  if (!AADHAAR_FORM.test(text)) return { ...INVALID };
  const value = text.replaceAll(' ', '');
  return verhoeffValid(value) ? { ok: true, value } : { ...INVALID };
}
