import { describe, expect, it } from 'vitest';
import { PLACE_MAX, parsePlace } from '../src/place.js';

describe('parsePlace', () => {
  it('TC-R1-16-28 the place rules', () => {
    expect(PLACE_MAX).toBe(50);
    for (const value of ['', '   ', undefined, 7, null, ['Kolkata']]) {
      expect(parsePlace(value)).toStrictEqual({ ok: false, code: 'place_required' });
    }
    expect(parsePlace('A'.repeat(50))).toStrictEqual({ ok: true, place: 'A'.repeat(50) });
    expect(parsePlace('A'.repeat(51))).toStrictEqual({ ok: false, code: 'place_too_long' });
    expect(parsePlace('  কলকাতা  ')).toStrictEqual({ ok: true, place: 'কলকাতা' });

    // 'ো' (U+09CB) is 2 code points in NFD and 1 in NFC.
    const nfd50 = ('ক'.repeat(47) + 'কো').normalize('NFD');
    expect(Array.from(nfd50)).toHaveLength(50);
    expect(Array.from(nfd50.normalize('NFC'))).toHaveLength(49);
    const result = parsePlace(nfd50);
    expect(result).toStrictEqual({ ok: true, place: nfd50.normalize('NFC') });
    // The length is counted after NFC: 51 code points in NFD are 50 in NFC.
    const nfd51 = ('ক'.repeat(48) + 'কো').normalize('NFD');
    expect(Array.from(nfd51)).toHaveLength(51);
    expect(parsePlace(nfd51)).toStrictEqual({ ok: true, place: nfd51.normalize('NFC') });

    expect(parsePlace('Kol\u0000kata')).toStrictEqual({ ok: false, code: 'place_invalid' });
    expect(parsePlace('a\u007fb')).toStrictEqual({ ok: false, code: 'place_invalid' });
    expect(parsePlace('a\nb')).toStrictEqual({ ok: false, code: 'place_invalid' });

    const emoji = '\u{1F600}'.repeat(50);
    expect(emoji).toHaveLength(100);
    expect(parsePlace(emoji)).toStrictEqual({ ok: true, place: emoji });
    expect(parsePlace('\u{1F600}'.repeat(51))).toStrictEqual({ ok: false, code: 'place_too_long' });
  });

  it('TC-R1-16-67 the place refuses the bidi controls, the bidi marks and the line and paragraph separators', () => {
    const bad = [
      '\u202A',
      '\u202B',
      '\u202C',
      '\u202D',
      '\u202E',
      '\u2066',
      '\u2067',
      '\u2068',
      '\u2069',
      // The left-to-right mark, the right-to-left mark and the Arabic letter mark (review round 2
      // fix 9).
      '\u200E',
      '\u200F',
      '\u061C',
      '\u2028',
      '\u2029',
    ];
    for (const mark of bad) {
      expect(parsePlace(`Kol${mark}kata`), mark.codePointAt(0)?.toString(16)).toStrictEqual({
        ok: false,
        code: 'place_invalid',
      });
    }
    // At the end: trim does not remove a bidi control; it removes U+2028 and U+2029 as it
    // removes a line feed.
    for (const mark of bad.slice(0, 12)) {
      expect(parsePlace(`Kolkata${mark}`)).toStrictEqual({ ok: false, code: 'place_invalid' });
    }
    expect(parsePlace('Kolkata\u2028')).toStrictEqual({ ok: true, place: 'Kolkata' });
    expect(parsePlace('Kolkata\u2029')).toStrictEqual({ ok: true, place: 'Kolkata' });
    // ZWNJ and ZWJ stay: Bengali needs them.
    for (const joiner of ['\u200C', '\u200D']) {
      const place = `র${joiner}্যাব`;
      expect(parsePlace(place)).toStrictEqual({ ok: true, place: place.normalize('NFC') });
    }
  });
});
