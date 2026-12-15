// The place of the declaration (R1-16, legacy field 27). In the entry `./form`: no import.

/** The largest number of code points of the place. */
export const PLACE_MAX = 50;

export type PlaceResult =
  | { ok: true; place: string }
  | { ok: false; code: 'place_required' | 'place_too_long' | 'place_invalid' };

// A control character, a bidi embedding, override or isolate (U+202A to U+202E, U+2066 to
// U+2069), a bidi mark (LRM U+200E, RLM U+200F, ALM U+061C), the line separator or the paragraph
// separator. ZWNJ and ZWJ (U+200C, U+200D) stay: Bengali needs them.
const CONTROL = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u2028\u2029]/u;

/**
 * The place of the declaration: NFC, then trim. Not a text, or empty: place_required. A control
 * character (\p{Cc}), a bidi control (U+202A to U+202E, U+2066 to U+2069), a bidi mark (U+200E,
 * U+200F, U+061C), U+2028 or U+2029: place_invalid. More than 50 code points: place_too_long.
 */
export function parsePlace(value: unknown): PlaceResult {
  if (typeof value !== 'string') {
    return { ok: false, code: 'place_required' };
  }
  const place = value.normalize('NFC').trim();
  if (place === '') {
    return { ok: false, code: 'place_required' };
  }
  if (CONTROL.test(place)) {
    return { ok: false, code: 'place_invalid' };
  }
  if (Array.from(place).length > PLACE_MAX) {
    return { ok: false, code: 'place_too_long' };
  }
  return { ok: true, place };
}
