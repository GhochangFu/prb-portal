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
});
