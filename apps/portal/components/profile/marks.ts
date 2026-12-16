// The percentage of marks of the education form (R1-61 P18). The input is a text with
// inputMode="decimal": the browser does not turn it into a number itself.

// Up to 3 digits, then an optional decimal part. No sign, no exponent.
const MARKS_TEXT = /^[0-9]{1,3}(\.[0-9]+)?$/;

/** '' gives null; a text of the form 78.25 gives its number; else 'invalid' (P18). */
export function marksOf(text: string): number | null | 'invalid' {
  const value = text.trim();
  if (value === '') return null;
  return MARKS_TEXT.test(value) ? Number(value) : 'invalid';
}
