// The place of the declaration (R1-16, legacy field 27). In the entry `./form`: no import.

/** The largest number of code points of the place. */
export const PLACE_MAX = 50;

export type PlaceResult =
  | { ok: true; place: string }
  | { ok: false; code: 'place_required' | 'place_too_long' | 'place_invalid' };

const CONTROL = /\p{Cc}/u;

/**
 * The place of the declaration: NFC, then trim. Not a text, or empty: place_required. A control
 * character (\p{Cc}): place_invalid. More than 50 code points: place_too_long.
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
