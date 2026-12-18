// The legacy codes of the legacy form (R1-76): gender, category, service group and the EWS text.
import { describe, expect, it } from 'vitest';
import { ewsTextOf, legacyCodeOf } from '../src/legacy/codes.js';
import { barcodeTextOf, checksumMessageOf, watermarkOf } from '../src/legacy/marks.js';
import { expectLegacyError } from './support/legacy-error.js';

describe('legacyCodeOf', () => {
  it('TC-R1-76-12 the gender code', () => {
    for (const code of ['M', 'F', 'T']) expect(legacyCodeOf('gender', code)).toBe(code);
    for (const value of ['X', '', 'm', null]) {
      expectLegacyError(() => legacyCodeOf('gender', value), 'legacy_code_missing', 'gender');
    }
  });

  it('TC-R1-76-13 the category code and the EWS text', () => {
    for (const code of ['G', 'C', 'T', 'A', 'B', 'O', 'E']) {
      expect(legacyCodeOf('category', code)).toBe(code);
    }
    for (const value of ['Z', '']) {
      expectLegacyError(() => legacyCodeOf('category', value), 'legacy_code_missing', 'category');
    }
    expect(ewsTextOf(true)).toBe('Yes');
    expect(ewsTextOf(false)).toBe('Not Applicable');
    expect(ewsTextOf(undefined)).toBe('Not Applicable');

    // The flag ews does not change the category code of the 3 marks.
    const marks = [true, false].map((ews) => {
      const input = {
        applicationNo: '50000001',
        name: 'RAJ KUMAR',
        dateOfBirth: '2002-01-06',
        mobile: '9876500001',
        gender: 'M',
        category: legacyCodeOf('category', 'G'),
        serviceGroup: 'N',
        page: 1,
        ews,
      };
      return [watermarkOf(input), barcodeTextOf(input), checksumMessageOf(input)];
    });
    expect(marks[0]).toEqual([
      'RG020106NR',
      '50000001MG020106A',
      '50000001|RAJ KUMAR|06012002|9876500001|G|M',
    ]);
    expect(marks[1]).toEqual(marks[0]);
  });

  it('TC-R1-76-14 the service group code', () => {
    for (const code of ['N', 'E', 'H', 'C', 'V']) {
      expect(legacyCodeOf('serviceGroup', code)).toBe(code);
    }
    expect(legacyCodeOf('serviceGroup', undefined)).toBe('N');
    expect(legacyCodeOf('serviceGroup', null)).toBe('N');
    expectLegacyError(
      () => legacyCodeOf('serviceGroup', 'Q'),
      'legacy_code_missing',
      'serviceGroup',
    );
  });
});
