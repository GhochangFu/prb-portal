// The security strings of the legacy form (R1-76): the watermark, the barcode text, the checksum
// message and the checksum. The expected checksums H1 to H3 are literals made with openssl.
import { describe, expect, it } from 'vitest';
import { barcodeTextOf, checksumMessageOf, checksumOf, watermarkOf } from '../src/legacy/marks.js';
import { H1, H2, H3, K1, K2 } from '../src/test-support/legacy-seed.js';
import { expectLegacyError } from './support/legacy-error.js';

/** Vector L1 of the test cases (the brief example). */
const L1: Readonly<Parameters<typeof checksumMessageOf>[0]> = {
  applicationNo: '50000001',
  name: 'RAJ KUMAR',
  dateOfBirth: '2002-01-06',
  mobile: '9876500001',
  category: 'G',
  gender: 'M',
};

/** The parts of F1 for the barcode text. */
const F1_BARCODE = {
  applicationNo: 'TV26000001',
  gender: 'F',
  category: 'C',
  dateOfBirth: '1999-07-31',
  page: 1,
} as const;

const HEX64 = /^[0-9A-F]{64}$/;

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

/** The first and the last code point of a text. */
function ends(text: string): [string, string] {
  const points = Array.from(text);
  return [points[0] ?? '', points.at(-1) ?? ''];
}

describe('watermarkOf', () => {
  it('TC-R1-76-01 the watermark of the brief example', () => {
    expect(
      watermarkOf({
        name: 'RAJ KUMAR',
        category: 'G',
        dateOfBirth: '2002-01-06',
        serviceGroup: 'N',
      }),
    ).toBe('RG020106NR');
  });

  it('TC-R1-76-02 the watermark takes the first and the last letter, also Bengali', () => {
    const cases: [string, string, string, string, string][] = [
      ['PRIYA SEN', 'C', '1999-07-31', 'H', 'PC990731HN'],
      ['raj kumar', 'G', '2002-01-06', 'N', 'RG020106NR'],
      ['"<RAJ & KUMAR>."', 'G', '2002-01-06', 'N', 'RG020106NR'],
      ['A', 'T', '2001-05-09', 'V', 'AT010509VA'],
      ['SK. RAHAMAN', 'O', '1998-10-20', 'E', 'SO981020EN'],
      ['রাহুল মণ্ডল', 'G', '1995-06-15', 'N', 'রG950615Nল'],
      ['রমা', 'C', '1996-03-04', 'C', 'রC960304Cম'],
    ];
    for (const [name, category, dateOfBirth, serviceGroup, expected] of cases) {
      expect(watermarkOf({ name, category, dateOfBirth, serviceGroup }), name).toBe(expected);
    }

    // The Bengali letters are the bytes of the letters of the name (no normalization).
    const rahul = watermarkOf({
      name: 'রাহুল মণ্ডল',
      category: 'G',
      dateOfBirth: '1995-06-15',
      serviceGroup: 'N',
    });
    const [rahulFirst, rahulLast] = ends('রাহুল মণ্ডল');
    expect(
      Buffer.from(rahul, 'utf8').equals(
        Buffer.concat([
          Buffer.from(rahulFirst, 'utf8'),
          Buffer.from('G950615N', 'utf8'),
          Buffer.from(rahulLast, 'utf8'),
        ]),
      ),
    ).toBe(true);
    // The last code point of রমা is the vowel sign া (not of class \p{L}): the last letter is ম.
    const rama = watermarkOf({
      name: 'রমা',
      category: 'C',
      dateOfBirth: '1996-03-04',
      serviceGroup: 'C',
    });
    const [ramaFirst] = ends('রমা');
    expect(
      Buffer.from(rama, 'utf8').equals(
        Buffer.concat([
          Buffer.from(ramaFirst, 'utf8'),
          Buffer.from('C960304C', 'utf8'),
          Buffer.from(Array.from('রমা')[1] ?? '', 'utf8'),
        ]),
      ),
    ).toBe(true);
  });

  it('TC-R1-76-03 the date part has 6 digits and a bad date is refused with no value', () => {
    const of = (name: string, dateOfBirth: string): string =>
      watermarkOf({ name, category: 'G', dateOfBirth, serviceGroup: 'N' });
    expect(of('RAJ KUMAR', '2000-02-29')).toBe('RG000229NR');
    expect(of('RAJ KUMAR', '1999-12-31')).toBe('RG991231NR');
    expect(of('RAJ KUMAR', '2000-01-01')).toBe('RG000101NR');
    expect(of('RAJ KUMAR', '2009-10-01')).toBe('RG091001NR');
    expect(of('', '2002-01-06')).toBe('NG020106NA');
    expect(of('()', '2002-01-06')).toBe('NG020106NA');
    for (const date of ['06/01/2002', '']) {
      expectLegacyError(() => of('RAJ KUMAR', date), 'date_invalid', 'dateOfBirth', [
        '2002',
        '06/01',
      ]);
    }
  });
});

describe('barcodeTextOf', () => {
  it('TC-R1-76-04 the barcode text of the brief example', () => {
    const input = {
      applicationNo: L1.applicationNo,
      gender: L1.gender,
      category: L1.category,
      dateOfBirth: L1.dateOfBirth,
    };
    expect(barcodeTextOf({ ...input, page: 1 })).toBe('50000001MG020106A');
    expect(barcodeTextOf({ ...input, page: 2 })).toBe('50000001MG020106B');
    expectLegacyError(() => barcodeTextOf({ ...input, page: 0 }), 'page_invalid', 'page');
    expectLegacyError(() => barcodeTextOf({ ...input, page: 3 }), 'page_invalid', 'page');
  });

  it('TC-R1-76-05 the barcode text of a new application number', () => {
    const texts = [
      barcodeTextOf(F1_BARCODE),
      barcodeTextOf({ ...F1_BARCODE, page: 2 }),
      barcodeTextOf({
        applicationNo: 'ABCDEFG241000000',
        gender: 'T',
        category: 'E',
        dateOfBirth: '2000-02-29',
        page: 1,
      }),
      barcodeTextOf({
        applicationNo: 'A00000001',
        gender: 'M',
        category: 'G',
        dateOfBirth: '2002-01-06',
        page: 2,
      }),
    ];
    expect(texts).toEqual([
      'TV26000001FC990731A',
      'TV26000001FC990731B',
      'ABCDEFG241000000TE000229A',
      'A00000001MG020106B',
    ]);
    for (const text of texts) expect(text).toMatch(/^[0-9A-Z]+$/);
    // No check character (mod 43) is added.
    expect(texts[2]).toHaveLength(25);
  });

  it('TC-R1-76-06 a character outside Code 39 is refused, not cleaned', () => {
    const absent = ['tv26', 'TV26'];
    for (const applicationNo of [
      'tv26000001',
      'TV26_000001',
      'TV26 000001',
      'TV26-000001',
      'TV26*000001',
      'TV২৬000001',
      '',
    ]) {
      expectLegacyError(
        () => barcodeTextOf({ ...F1_BARCODE, applicationNo }),
        'barcode_text_invalid',
        'applicationNo',
        absent,
      );
    }
    expectLegacyError(
      () => barcodeTextOf({ ...F1_BARCODE, gender: 'm' }),
      'barcode_text_invalid',
      'gender',
      absent,
    );
    expectLegacyError(
      () => barcodeTextOf({ ...F1_BARCODE, category: '' }),
      'barcode_text_invalid',
      'category',
      absent,
    );
    expectLegacyError(
      () => barcodeTextOf({ ...F1_BARCODE, dateOfBirth: '1999/07/31' }),
      'date_invalid',
      'dateOfBirth',
      [...absent, '1999'],
    );
  });
});

describe('checksumMessageOf and checksumOf', () => {
  it('TC-R1-76-08 the checksum message', () => {
    expect(checksumMessageOf(L1)).toBe('50000001|RAJ KUMAR|06012002|9876500001|G|M');
    expect(
      checksumMessageOf({
        applicationNo: 'TV26000001',
        name: 'PRIYA SEN',
        dateOfBirth: '1999-07-31',
        mobile: '9876500002',
        category: 'C',
        gender: 'F',
      }),
    ).toBe('TV26000001|PRIYA SEN|31071999|9876500002|C|F');
  });

  it('TC-R1-76-08 an empty part or a part with | is refused with its field name', () => {
    for (const field of ['applicationNo', 'category', 'gender'] as const) {
      for (const value of ['', 'G|M']) {
        expectLegacyError(
          () => checksumMessageOf({ ...L1, [field]: value }),
          'checksum_input_invalid',
          field,
          value === '' ? [] : ['G|M'],
        );
      }
    }
    expectLegacyError(
      () => checksumMessageOf({ ...L1, dateOfBirth: '06-01-2002' }),
      'date_invalid',
      'dateOfBirth',
      ['2002', '06-01'],
    );
  });

  it('TC-R1-76-09 the name part of the checksum message', () => {
    const cases: [string, string][] = [
      ['A;\\/:*?"<>|&\'%`~^_()B', 'AB'],
      ["O'BRIEN (JR) & SON", 'OBRIEN JR  SON'],
      ['SK. RAHAMAN-ROY', 'SK. RAHAMAN-ROY'],
      ['রাহুল মণ্ডল', 'রাহুল মণ্ডল'],
      // র, ZERO WIDTH JOINER, ্, য, া, ব.
      ['\u09B0\u200D\u09CD\u09AF\u09BE\u09AC', '\u09B0\u200D\u09CD\u09AF\u09BE\u09AC'],
      ['()', 'NA'],
      ['', 'NA'],
    ];
    for (const [name, part] of cases) {
      const message = checksumMessageOf({ ...L1, name });
      expect(count(message, '|'), name).toBe(5);
      const namePart = message.split('|')[1] ?? '';
      expect(namePart, name).toBe(part);
      expect(Buffer.from(namePart, 'utf8').equals(Buffer.from(part, 'utf8')), name).toBe(true);
    }
  });

  it('TC-R1-76-10 the date and the mobile of the checksum message', () => {
    const part = (input: Partial<typeof L1>, index: number): string =>
      checksumMessageOf({ ...L1, ...input }).split('|')[index] ?? '';
    expect(part({ dateOfBirth: '2000-02-29' }, 2)).toBe('29022000');
    expect(part({ dateOfBirth: '1999-12-31' }, 2)).toBe('31121999');
    expect(part({ dateOfBirth: '2000-01-01' }, 2)).toBe('01012000');
    expect(part({ mobile: '' }, 3)).toBe('0000000000');
    expect(part({ mobile: '9876500001' }, 3)).toBe('9876500001');
    for (const mobile of ['98765', '98765000012', '+919876500001', '98765O0001']) {
      expectLegacyError(
        () => checksumMessageOf({ ...L1, mobile }),
        'checksum_input_invalid',
        'mobile',
        [mobile, mobile.slice(0, 5)],
      );
    }
  });

  it('TC-R1-76-11 the checksum is HMAC-SHA256 in upper-case hex', () => {
    const l1 = '50000001|RAJ KUMAR|06012002|9876500001|G|M';
    const values = [
      checksumOf(K1, l1),
      checksumOf(K1, l1),
      checksumOf(K1, 'TV26000001|PRIYA SEN|31071999|9876500002|C|F'),
      checksumOf(K1, 'WC24000002|রাহুল মণ্ডল|15061995|9876610010|G|M'),
    ];
    expect(values).toEqual([H1, H1, H2, H3]);
    const other = checksumOf(K2, l1);
    expect(other).not.toBe(H1);
    values.push(other);
    const changes: Partial<typeof L1>[] = [
      { applicationNo: '50000002' },
      { name: 'RAJ KUMARI' },
      { dateOfBirth: '2002-01-07' },
      { mobile: '9876500003' },
      { category: 'C' },
      { gender: 'F' },
    ];
    for (const change of changes) {
      const value = checksumOf(K1, checksumMessageOf({ ...L1, ...change }));
      expect(value, Object.keys(change)[0]).not.toBe(H1);
      values.push(value);
    }
    for (const value of values) expect(value).toMatch(HEX64);
  });
});
