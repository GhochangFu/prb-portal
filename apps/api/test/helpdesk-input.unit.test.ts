// The input rules of the helpdesk search (R1-25): the normal form of each search kind, the checks of
// the name with the date of birth, and the check of the request body.
import { describe, expect, it } from 'vitest';
import {
  HELPDESK_BODY_MAX_BYTES,
  HELPDESK_MAX_RESULTS,
  SEARCH_KINDS,
  checkNameDob,
  flatStringObject,
  normalizeApplicationNo,
  normalizeEmail,
  normalizeMobile,
  normalizeRegistrationNo,
  parseSearchBody,
} from '../src/helpdesk/search-input.js';

describe('the limits of the search', () => {
  it('TC-R1-25-33 (unit) the limits and the kinds', () => {
    expect(HELPDESK_MAX_RESULTS).toBe(20);
    expect(HELPDESK_BODY_MAX_BYTES).toBe(1024);
    expect(SEARCH_KINDS).toEqual([
      'application_no',
      'registration_no',
      'mobile',
      'email',
      'name_dob',
    ]);
  });
});

describe('TC-R1-25-04 normalizeMobile', () => {
  it.each([
    ['9876543210', '9876543210'],
    ['98765 43210', '9876543210'],
    ['+91 98765 43210', '9876543210'],
    ['+919876543210', '9876543210'],
    ['09876543210', '9876543210'],
    ['98765-43210', '9876543210'],
    ['6000000000', '6000000000'],
    ['9999999999', '9999999999'],
  ])('TC-R1-25-04 %j gives %s', (text, expected) => {
    expect(normalizeMobile(text)).toBe(expected);
  });

  it.each([
    '5999999999',
    '987654321',
    '98765432100',
    '+9198765432100',
    '+91+919876543210',
    '98765X3210',
    '٩٨٧٦٥٤٣٢١٠',
    '৯৮৭৬৫৪৩২১০',
    '',
    ' ',
  ])('TC-R1-25-04 %j gives null', (text) => {
    expect(normalizeMobile(text)).toBeNull();
  });
});

describe('TC-R1-25-05 normalizeApplicationNo and normalizeRegistrationNo', () => {
  it.each([
    ['KS26000001', 'KS26000001'],
    ['ks26000001', 'KS26000001'],
    [' KS26000001 ', 'KS26000001'],
    // TC-R1-155-02: the number of 7 digits (and the older one of 6 digits above).
    ['KS260000001', 'KS260000001'],
    ['KS2600000001', 'KS2600000001'],
  ])('TC-R1-25-05 application_no %j gives %s', (text, expected) => {
    expect(normalizeApplicationNo(text)).toBe(expected);
  });

  it.each([
    'KS2600000',
    'KS26000000001',
    'K26000001',
    'KS 26000001',
    'KS26%',
    'KS2600000_',
    'ｋｓ26000001',
    '',
  ])('TC-R1-25-05 application_no %j gives null', (text) => {
    expect(normalizeApplicationNo(text)).toBeNull();
  });

  it.each([
    ['WBPRB26R0000001', 'WBPRB26R0000001'],
    ['wbprb26r0000001', 'WBPRB26R0000001'],
  ])('TC-R1-25-05 registration_no %j gives %s', (text, expected) => {
    expect(normalizeRegistrationNo(text)).toBe(expected);
  });

  it.each(['WBPRB26R000000', 'WBPRB26R00000011', 'WBPRB26-R0000001', ''])(
    'TC-R1-25-05 registration_no %j gives null',
    (text) => {
      expect(normalizeRegistrationNo(text)).toBeNull();
    },
  );
});

describe('TC-R1-25-06 normalizeEmail', () => {
  const at254 = `${'a'.repeat(64)}@${'b'.repeat(189)}`;

  it.each([
    ['ananya.mondal@example.com', 'ananya.mondal@example.com'],
    ['ANANYA.MONDAL@EXAMPLE.COM', 'ananya.mondal@example.com'],
    [' ananya.mondal@example.com ', 'ananya.mondal@example.com'],
    ['a@b', 'a@b'],
    [at254, at254],
    ['%@example.com', '%@example.com'],
  ])('TC-R1-25-06 %j is valid', (text, expected) => {
    expect(normalizeEmail(text)).toBe(expected);
  });

  it('TC-R1-25-06 the text of 254 code points is valid and 255 is not', () => {
    expect(Array.from(at254)).toHaveLength(254);
    expect(normalizeEmail(`${at254}c`)).toBeNull();
  });

  it.each(['@b', 'a@', 'ab', 'a b@example.com', 'a@@example.com', 'a\n@example.com', ''])(
    'TC-R1-25-06 %j gives null',
    (text) => {
      expect(normalizeEmail(text)).toBeNull();
    },
  );
});

describe('TC-R1-25-07 checkNameDob', () => {
  const DOB = '2003-08-14';

  it.each([
    ['ANANYA MONDAL', DOB, 'ANANYA MONDAL'],
    [' ananya mondal ', DOB, 'ananya mondal'],
    ['AB', DOB, 'AB'],
    ['আ'.repeat(100), DOB, 'আ'.repeat(100)],
    ['ANANYA MONDAL', '2004-02-29', 'ANANYA MONDAL'],
  ])('TC-R1-25-07 (%j, %s) is valid', (value, dateOfBirth, expected) => {
    expect(checkNameDob(value, dateOfBirth)).toEqual({ ok: true, value: expected, dateOfBirth });
  });

  it('TC-R1-25-07 the NFD text gives the NFC text', () => {
    const nfd = 'রহিম শেখ'.normalize('NFD');
    const result = checkNameDob(nfd, '1998-05-02');
    expect(result).toEqual({
      ok: true,
      value: 'রহিম শেখ'.normalize('NFC'),
      dateOfBirth: '1998-05-02',
    });
  });

  it.each([
    ['A', DOB, 'value', 'too_short'],
    ['A.', DOB, 'value', 'too_short'],
    ['. -', DOB, 'value', 'too_short'],
    ['আ'.repeat(101), DOB, 'value', 'too_long'],
    ['', DOB, 'value', 'required'],
    ['ANA\nNYA', DOB, 'value', 'invalid'],
    ['ANANYA MONDAL', undefined, 'dateOfBirth', 'required'],
    ['ANANYA MONDAL', '2003-02-29', 'dateOfBirth', 'invalid'],
    ['ANANYA MONDAL', '14-08-2003', 'dateOfBirth', 'invalid'],
    ['ANANYA MONDAL', '2003-8-14', 'dateOfBirth', 'invalid'],
  ] as const)('TC-R1-25-07 (%j, %s) gives %s/%s', (value, dateOfBirth, field, reason) => {
    expect(checkNameDob(value, dateOfBirth)).toEqual({ ok: false, problem: { field, reason } });
  });
});

describe('flatStringObject', () => {
  it('TC-R1-25-33 (unit) a flat object of strings gives its members', () => {
    expect(flatStringObject('{"a":"1","b":"x y"}')).toEqual({ a: '1', b: 'x y' });
    expect(flatStringObject('{}')).toEqual({});
  });

  it.each([
    '["mobile"]',
    'null',
    '"text"',
    '12',
    '{"a":1}',
    '{"a":{"b":"c"}}',
    '{"a":null}',
    '{"a":"1","a":"2"}',
    '{"kind":"mobile","k\\u0069nd":"email"}',
    'not json',
    '',
  ])('TC-R1-25-33 (unit) %j gives null', (text) => {
    expect(flatStringObject(text)).toBeNull();
  });
});

describe('TC-R1-25-33 (unit) parseSearchBody', () => {
  const body = (text: string): Buffer => Buffer.from(text, 'utf8');

  it.each([
    '{"kind":"aadhaar","value":"234567890124"}',
    '{"kind":"MOBILE","value":"9876543210"}',
    '{"kind":"mobile","value":"9876543210","dateOfBirth":"2003-08-14"}',
    '{"kind":"mobile","value":"9876543210","sort":"name"}',
    '{"kind":"mobile","value":"9876543210","table":"candidate_account"}',
    '{"kind":"mobile","value":9876543210}',
    '["mobile"]',
    '{"kind":"mobile","value":"9876543210","limit":1000}',
    '{"kind":"mobile","kind":"email","value":"9876543210"}',
    '{"kind":"mobile","value":"98765"}',
    '{"kind":"mobile"}',
    '{"value":"9876543210"}',
    '{"kind":"name_dob","value":"ANANYA MONDAL"}',
    'not json',
    '',
  ])('%j gives null', (text) => {
    expect(parseSearchBody(body(text))).toBeNull();
  });

  it('no body, a body that is not UTF-8 and a body of more than 1024 bytes give null', () => {
    expect(parseSearchBody(undefined)).toBeNull();
    expect(parseSearchBody(Buffer.from([0x7b, 0xff, 0x7d]))).toBeNull();
    const long = `{"kind":"email","value":"${'a'.repeat(HELPDESK_BODY_MAX_BYTES)}@example.com"}`;
    expect(parseSearchBody(body(long))).toBeNull();
  });

  it('a valid body gives the kind and the normal form of the value', () => {
    expect(parseSearchBody(body('{"kind":"mobile","value":" +91 98765-43210 "}'))).toEqual({
      kind: 'mobile',
      value: '9876543210',
    });
    expect(parseSearchBody(body('{"kind":"application_no","value":"ks26000001"}'))).toEqual({
      kind: 'application_no',
      value: 'KS26000001',
    });
    expect(
      parseSearchBody(
        body('{"kind":"name_dob","value":" ananya mondal ","dateOfBirth":"2003-08-14"}'),
      ),
    ).toEqual({ kind: 'name_dob', value: 'ananya mondal', dateOfBirth: '2003-08-14' });
  });
});
