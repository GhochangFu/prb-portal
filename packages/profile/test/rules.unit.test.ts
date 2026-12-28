// The shared field rules (TC-R1-12-64). The API calls parse...Form and then check...; the portal
// form calls check.... Each row has the body, the form result and the field codes of the
// integration test case.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeName } from '@prb/accounts';
import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  GENDERS,
  MASTER_CODE_PATTERN,
  STATE_CODE_PATTERN,
  WEST_BENGAL_STATE_CODE,
  checkAadhaar,
  checkAddress,
  checkEducation,
  checkLanguages,
  checkPersonal,
  isMasterCode,
  isStateCode,
  istYearOf,
  parseAadhaarForm,
  parseAddressForm,
  parseEducationForm,
  parseLanguagesForm,
  parsePersonalForm,
} from '../src/rules/index.js';
import type { FieldError } from '../src/rules/index.js';
import { hasLoneSurrogate } from '../src/rules/text.js';

const PERS1 = {
  fatherName: 'SUBRATA MONDAL',
  motherName: 'MITA MONDAL',
  gender: 'female',
  category: 'OBC',
  maritalStatus: 'unmarried',
  husbandName: null,
  religion: null,
  religionOther: null,
  community: null,
  obcCommunity: 'kurmi',
};
const ADDR1 = {
  stateCode: 'IN-WB',
  line: '12/3 Station Road, Ushagram',
  districtCode: 'TD1',
  districtName: null,
  policeStationCode: 'TP111',
  policeStationName: null,
  postOffice: 'Ushagram',
  pinCode: '713303',
  railwayStation: 'Asansol Junction',
};
const ADDR2 = {
  stateCode: 'IN-WB',
  line: '১২ স্টেশন রোড, কৃষ্ণনগর',
  districtCode: 'TD2',
  districtName: null,
  policeStationCode: 'TP211',
  policeStationName: null,
  postOffice: 'Krishnanagar',
  pinCode: '741101',
  railwayStation: 'Krishnanagar City Junction',
};
const ADDR3 = {
  stateCode: 'IN-AS',
  line: '45 Lake View Road',
  districtCode: null,
  districtName: 'Sample District',
  policeStationCode: null,
  policeStationName: 'Sample Town',
  postOffice: 'Sample Town',
  pinCode: '560001',
  railwayStation: 'Sample Town Halt',
};
const MADHYAMIK = {
  level: 'madhyamik',
  board: 'West Bengal Board of Secondary Education',
  year: 2019,
  rollNumber: '0412 1190 0087',
  marks: 60,
  grade: null,
};
const EDU1 = [
  MADHYAMIK,
  {
    level: 'higher_secondary',
    board: 'West Bengal Council of Higher Secondary Education',
    year: 2021,
    rollNumber: null,
    marks: 60,
    grade: null,
  },
];
const LANG1 = [
  { language: 'bengali', ability: 'read_write_speak' },
  { language: 'nepali', ability: 'none' },
];
const OTHER = {
  level: 'other',
  board: 'Other Board',
  year: 2022,
  rollNumber: null,
  marks: 60,
  grade: null,
};
const FOUR_LEVELS = ['madhyamik', 'higher_secondary', 'graduation', 'post_graduation'].map(
  (level) => ({ ...MADHYAMIK, level }),
);

// শোভন বসু: in NFC with U+09CB, in NFD with U+09C7 U+09BE.
const SHOVAN = 'শোভন বসু'.normalize('NFC');
const SHOVAN_NFD = SHOVAN.normalize('NFD');
// সুস্মিতা with U+200C after স্.
const SUSMITA = 'সুস্‌মিতা';
// 100 code points of Bengali letters and vowel signs (কা is 2 code points).
const BENGALI_100 = 'কা'.repeat(50);
const LATIN_100 = 'A'.repeat(100);

interface Row {
  name: string;
  body: unknown;
  // false: the form refuses the body. Else the field codes of the check, or the value.
  form?: false;
  fields?: FieldError[];
  value?: unknown;
}

function field(path: string, code: FieldError['code']): FieldError[] {
  return [{ path, code }];
}

// Each row: the form, then the check. A row without fields and value expects only success.
function runRows<B>(
  rows: readonly Row[],
  parse: (body: unknown) => { ok: true; value: B } | { ok: false },
  check: (value: B) => { ok: true; value: unknown } | { ok: false; fields: FieldError[] },
): void {
  for (const row of rows) {
    const form = parse(row.body);
    if (row.form === false) {
      expect(form, row.name).toStrictEqual({ ok: false });
      continue;
    }
    expect(form.ok, row.name).toBe(true);
    if (!form.ok) continue;
    const result = check(form.value);
    if (row.fields !== undefined) {
      expect(result, row.name).toStrictEqual({ ok: false, fields: row.fields });
    } else {
      expect(result.ok, row.name).toBe(true);
      if (row.value !== undefined && result.ok) expect(result.value, row.name).toEqual(row.value);
    }
  }
}

describe('the shared field rules', () => {
  it('TC-R1-12-64 personal: the inputs of TC-R1-12-31, -33 and -34 give the codes of the integration tests', () => {
    // R1-142: a valid category that is not OBC has no OBC community.
    const body = (change: Record<string, unknown>) => ({
      version: 1,
      ...PERS1,
      ...(change.category === 'SC' || change.category === 'EWS' ? { obcCommunity: null } : {}),
      ...change,
    });
    const rows: Row[] = [
      {
        name: '31 (a)',
        body: body({ fatherName: SHOVAN_NFD, motherName: 'মিতা মণ্ডল' }),
        value: { ...PERS1, fatherName: SHOVAN, motherName: 'মিতা মণ্ডল' },
      },
      {
        name: '31 (b)',
        body: body({ fatherName: 'SUBRATA মণ্ডল' }),
        fields: field('fatherName', 'name_mixed_script'),
      },
      {
        name: '31 (c)',
        body: body({ fatherName: 'SUBRATA 2' }),
        fields: field('fatherName', 'name_invalid'),
      },
      {
        name: '31 (d)',
        body: body({ motherName: SUSMITA }),
        value: { ...PERS1, motherName: SUSMITA },
      },
      { name: '33 (a)', body: body({ fatherName: 'A' }), value: { ...PERS1, fatherName: 'A' } },
      {
        name: '33 (b)',
        body: body({ fatherName: LATIN_100 }),
        value: { ...PERS1, fatherName: LATIN_100 },
      },
      {
        name: '33 (c)',
        body: body({ fatherName: `${LATIN_100}A` }),
        fields: field('fatherName', 'too_long'),
      },
      { name: '33 (d)', body: body({ fatherName: '' }), fields: field('fatherName', 'required') },
      {
        name: '33 (e)',
        body: body({ fatherName: '   ' }),
        fields: field('fatherName', 'required'),
      },
      {
        name: '33 (f)',
        body: body({ fatherName: BENGALI_100 }),
        value: { ...PERS1, fatherName: BENGALI_100 },
      },
      {
        name: '33 (g)',
        body: body({ fatherName: `${BENGALI_100}ক` }),
        fields: field('fatherName', 'too_long'),
      },
      { name: '33 (h)', body: body({ fatherName: null }), form: false },
      {
        name: '34 (a)',
        body: body({ gender: 'other' }),
        fields: field('gender', 'value_not_allowed'),
      },
      {
        name: '34 (b)',
        body: body({ category: 'OBC-C' }),
        fields: field('category', 'value_not_allowed'),
      },
      {
        name: '34 (c)',
        body: body({ category: 'obc' }),
        fields: field('category', 'value_not_allowed'),
      },
      { name: '34 (d)', body: body({ category: '' }), fields: field('category', 'required') },
      {
        name: '34 (e)',
        body: body({ gender: 'transgender', category: 'SC', obcCommunity: null }),
        value: { ...PERS1, gender: 'transgender', category: 'SC', obcCommunity: null },
      },
      {
        name: '34 (f)',
        body: body({ category: 'OBC-A' }),
        fields: field('category', 'value_not_allowed'),
      },
      {
        name: '34 (g)',
        body: body({ category: 'OBC-B' }),
        fields: field('category', 'value_not_allowed'),
      },
      {
        name: '34 (h)',
        body: body({ category: 'EWS' }),
        value: { ...PERS1, category: 'EWS', obcCommunity: null },
      },
      { name: 'OBC', body: body({ category: 'OBC' }), value: { ...PERS1, category: 'OBC' } },
      {
        name: 'spaces',
        body: body({ fatherName: 'Subrata  Mondal' }),
        value: { ...PERS1, fatherName: 'SUBRATA MONDAL' },
      },
      {
        name: 'the order of the keys',
        body: body({ fatherName: '', motherName: 'MITA 2', gender: '', category: 'x' }),
        fields: [
          { path: 'fatherName', code: 'required' },
          { path: 'motherName', code: 'name_invalid' },
          { path: 'gender', code: 'required' },
          { path: 'category', code: 'value_not_allowed' },
        ],
      },
      { name: 'an unknown key', body: body({ marks: 1 }), form: false },
      { name: 'a missing key', body: { version: 1, fatherName: 'A' }, form: false },
      { name: 'a version that is not an integer', body: body({ version: 1.5 }), form: false },
      { name: 'a negative version', body: body({ version: -1 }), form: false },
      { name: 'a version too large', body: body({ version: 2147483648 }), form: false },
      { name: 'not an object', body: [PERS1], form: false },
    ];
    runRows(rows, parsePersonalForm, checkPersonal);
    // The last code point of the NFC text is U+09CB.
    const result = checkPersonal({ ...PERS1, fatherName: SHOVAN_NFD });
    expect(result.ok && result.value.fatherName.includes('ো')).toBe(true);
  });

  it('TC-R1-12-64 lone surrogates: the inputs of TC-R1-12-89 give the codes', () => {
    const results: unknown[] = [];
    const personal = (change: Record<string, string>) => {
      const result = checkPersonal({ ...PERS1, ...change });
      results.push(result);
      return result;
    };
    expect(personal({ fatherName: 'SUBRATA \ud800' })).toStrictEqual({
      ok: false,
      fields: field('fatherName', 'name_invalid'),
    });
    expect(personal({ motherName: '\udc00' })).toStrictEqual({
      ok: false,
      fields: field('motherName', 'name_invalid'),
    });
    const education = (change: Record<string, string>) => {
      const result = checkEducation([{ ...MADHYAMIK, ...change }], 2026);
      results.push(result);
      return result;
    };
    expect(education({ board: 'WB \ud800 Board' })).toStrictEqual({
      ok: false,
      fields: field('items.0.board', 'invalid_character'),
    });
    expect(education({ rollNumber: '0412\udbff' })).toStrictEqual({
      ok: false,
      fields: field('items.0.rollNumber', 'invalid_character'),
    });
    expect(education({ board: 'WB 😀 Board' })).toStrictEqual({
      ok: true,
      value: [{ ...MADHYAMIK, board: 'WB 😀 Board' }],
    });
    const aadhaar = checkAadhaar('2341 2341 234\ud800');
    results.push(aadhaar);
    expect(aadhaar).toStrictEqual({ ok: false, error: 'aadhaar_invalid' });
    for (const value of ['\ud800', '\ude00\ud83d', 'a\ud83d']) {
      expect(hasLoneSurrogate(value), JSON.stringify(value)).toBe(true);
    }
    for (const value of ['', 'abc', '😀']) {
      expect(hasLoneSurrogate(value), value).toBe(false);
    }
    for (const result of results) expect(JSON.stringify(result)).not.toContain('\ufffd');
  });

  it('TC-R1-12-82 (rules) the category list and the gender list', () => {
    expect(CATEGORIES).toStrictEqual(['UR', 'SC', 'ST', 'OBC', 'EWS']);
    expect(GENDERS).toStrictEqual(['male', 'female', 'transgender']);
  });

  it('TC-R1-12-104 the state code rule and the master code rule', () => {
    // (a) the state code.
    for (const code of ['IN-WB', 'IN-AS', 'IN-DL', 'IN-LD', 'IN-TR']) {
      expect(isStateCode(code), code).toBe(true);
    }
    for (const code of [
      'WB',
      'in-wb',
      'IN-wb',
      'IN_WB',
      'IN-W',
      'IN-WBX',
      'IN-',
      '',
      ' IN-WB',
      'IN-WB ',
      'US-CA',
      'IN-W\ud800',
    ]) {
      expect(isStateCode(code), JSON.stringify(code)).toBe(false);
    }
    // (b) the master code.
    for (const code of ['17', '0', '017', 'TD1', '1234567890123456']) {
      expect(isMasterCode(code), code).toBe(true);
    }
    for (const code of ['', '12345678901234567', 'td1', '1.7', '-17', '17 ', '১৭', 'IN-WB']) {
      expect(isMasterCode(code), JSON.stringify(code)).toBe(false);
    }
    // (c) the 2 patterns and the code of West Bengal.
    expect(STATE_CODE_PATTERN.source).toBe('^IN-[A-Z0-9]{2}$');
    expect(MASTER_CODE_PATTERN.source).toBe('^[A-Z0-9]{1,16}$');
    expect(WEST_BENGAL_STATE_CODE).toBe('IN-WB');
    expect(isStateCode(WEST_BENGAL_STATE_CODE)).toBe(true);
    expect(STATE_CODE_PATTERN.flags).toBe('');
    expect(MASTER_CODE_PATTERN.flags).toBe('');
  });

  it('TC-R1-12-64 address: the inputs of TC-R1-12-43, -47, -48, -84 and -89 give the codes', () => {
    const body = (
      change: Record<string, unknown>,
      top: Record<string, unknown> = {},
      base: Record<string, unknown> = ADDR1,
    ) => ({
      version: 2,
      permanent: { ...base, ...change },
      confirmPermanentStateCode: change.stateCode === undefined ? base.stateCode : change.stateCode,
      communicationSameAsPermanent: true,
      communication: null,
      ...top,
    });
    const body3 = (change: Record<string, unknown>) => body(change, {}, ADDR3);
    const same = (permanent: Record<string, unknown>, base: Record<string, unknown> = ADDR1) => ({
      permanent: { ...base, ...permanent },
      communicationSameAsPermanent: true,
      communication: null,
    });
    const same3 = (permanent: Record<string, unknown>) => same(permanent, ADDR3);
    const NAME_100 = 'n'.repeat(100);
    const DISTRICT_BN = 'নমুনা জেলা'.normalize('NFC');
    const STATION_BN = 'নমুনা থানা'.normalize('NFC');
    const rows: Row[] = [
      { name: '47 (a)', body: body({ pinCode: '100000' }), value: same({ pinCode: '100000' }) },
      { name: '47 (b)', body: body({ pinCode: '999999' }), value: same({ pinCode: '999999' }) },
      ...['71330', '7133030', '013303', '৭১৩৩০৩'].map((pinCode, index) => ({
        name: `47 (${'cdef'.charAt(index)})`,
        body: body({ pinCode }),
        fields: field('permanent.pinCode', 'pin_invalid'),
      })),
      {
        name: '47 (g)',
        body: body({ pinCode: '' }),
        fields: field('permanent.pinCode', 'required'),
      },
      {
        name: '47 (h)',
        body: body({ line: 'ক'.repeat(200) }),
        value: same({ line: 'ক'.repeat(200) }),
      },
      {
        name: '47 (i)',
        body: body({ line: 'ক'.repeat(201) }),
        fields: field('permanent.line', 'too_long'),
      },
      { name: '47 (j)', body: body({ line: '' }), fields: field('permanent.line', 'required') },
      {
        name: '47 (k) 100',
        body: body({ postOffice: 'p'.repeat(100) }),
        value: same({ postOffice: 'p'.repeat(100) }),
      },
      {
        name: '47 (k) 101',
        body: body({ postOffice: 'p'.repeat(101) }),
        fields: field('permanent.postOffice', 'too_long'),
      },
      {
        name: '47 (l) 100',
        body: body({ railwayStation: 'r'.repeat(100) }),
        value: same({ railwayStation: 'r'.repeat(100) }),
      },
      {
        name: '47 (l) 101',
        body: body({ railwayStation: 'r'.repeat(101) }),
        fields: field('permanent.railwayStation', 'too_long'),
      },
      {
        name: '47 (m)',
        body: body({ postOffice: 'উষাগ্রাম' }),
        value: same({ postOffice: 'উষাগ্রাম' }),
      },
      {
        name: '47 (n)',
        body: body({ line: '  12/3   Station Road ' }),
        value: same({ line: '12/3 Station Road' }),
      },
      {
        name: '43 (a)',
        body: body({}, { communicationSameAsPermanent: false, communication: ADDR2 }),
        value: { permanent: ADDR1, communicationSameAsPermanent: false, communication: ADDR2 },
      },
      {
        name: '43 (b)',
        body: body({}, { communication: ADDR2 }),
        fields: field('communication', 'not_allowed'),
      },
      {
        name: '43 (c)',
        body: body({}, { communicationSameAsPermanent: false }),
        fields: field('communication', 'required'),
      },
      {
        name: '48 (a)',
        body: body({ line: "12'; DROP TABLE candidate_profile;--" }),
        value: same({ line: "12'; DROP TABLE candidate_profile;--" }),
      },
      ...['\u0000', '\u0007', '\u202e'].map((char, index) => ({
        name: `48 (${'bcd'.charAt(index)})`,
        body: body({ line: `12/3 Road${char}` }),
        fields: field('permanent.line', 'invalid_character'),
      })),
      {
        name: '48 (e)',
        body: body({ line: '<img src=x onerror=alert(1)>' }),
        value: same({ line: '<img src=x onerror=alert(1)>' }),
      },
      { name: '48 (f)', body: body({ policeStationCode: "TP111' OR '1'='1" }), form: false },
      { name: '44 (b)', body: body({ subdivisionCode: 'TS11' }), form: false },
      { name: '84 (a)', body: body3({}), value: same3({}) },
      {
        name: '84 (b)',
        body: body3({ districtCode: 'TD1' }),
        fields: field('permanent.districtCode', 'not_allowed'),
      },
      {
        name: '84 (c)',
        body: body3({ policeStationCode: 'TP111' }),
        fields: field('permanent.policeStationCode', 'not_allowed'),
      },
      {
        name: '84 (d)',
        body: body3({ districtName: null }),
        fields: field('permanent.districtName', 'required'),
      },
      {
        name: '84 (e)',
        body: body3({ districtName: ' ' }),
        fields: field('permanent.districtName', 'required'),
      },
      {
        name: '84 (f)',
        body: body3({ districtName: NAME_100, policeStationName: NAME_100 }),
        value: same3({ districtName: NAME_100, policeStationName: NAME_100 }),
      },
      {
        name: '84 (g)',
        body: body3({ districtName: `${NAME_100}n`, policeStationName: `${NAME_100}n` }),
        fields: [
          { path: 'permanent.districtName', code: 'too_long' },
          { path: 'permanent.policeStationName', code: 'too_long' },
        ],
      },
      {
        name: '84 (h)',
        body: body3({
          districtName: DISTRICT_BN.normalize('NFD'),
          policeStationName: STATION_BN.normalize('NFD'),
        }),
        value: same3({ districtName: DISTRICT_BN, policeStationName: STATION_BN }),
      },
      {
        name: '84 (i)',
        body: body3({ policeStationName: null }),
        fields: field('permanent.policeStationName', 'required'),
      },
      {
        name: '84 (j)',
        body: body({ districtName: 'Paschim Bardhaman' }),
        fields: field('permanent.districtName', 'not_allowed'),
      },
      {
        name: '84 (k)',
        body: body({ policeStationName: 'Asansol (North)' }),
        fields: field('permanent.policeStationName', 'not_allowed'),
      },
      {
        name: '84 (l)',
        body: body({ districtCode: null }),
        fields: field('permanent.districtCode', 'required'),
      },
      {
        name: '84 (m)',
        body: body({ policeStationCode: null }),
        fields: field('permanent.policeStationCode', 'required'),
      },
      {
        name: '84 (p)',
        body: body3({ stateCode: null }),
        fields: field('permanent.stateCode', 'required'),
      },
      { name: '84 (q) in-as', body: body3({ stateCode: 'in-as' }), form: false },
      { name: '84 (q) WB', body: body3({ stateCode: 'WB' }), form: false },
      {
        name: '84 (r)',
        body: body3({ pinCode: '056001' }),
        fields: field('permanent.pinCode', 'pin_invalid'),
      },
      {
        name: '84 (s)',
        body: {
          version: 2,
          permanent: Object.fromEntries(
            Object.entries(ADDR3).filter(([key]) => key !== 'districtName'),
          ),
          communicationSameAsPermanent: true,
          communication: null,
        },
        form: false,
      },
      {
        name: '84 (u)',
        body: body({ stateCode: 'IN-AS' }),
        fields: [
          { path: 'permanent.districtCode', code: 'not_allowed' },
          { path: 'permanent.districtName', code: 'required' },
          { path: 'permanent.policeStationCode', code: 'not_allowed' },
          { path: 'permanent.policeStationName', code: 'required' },
        ],
      },
      {
        name: '89 (c)',
        body: body({ line: '12/3 Road \ud800' }),
        fields: field('permanent.line', 'invalid_character'),
      },
      {
        name: '89 (d)',
        body: body({ postOffice: 'Usha\udfffgram' }),
        fields: field('permanent.postOffice', 'invalid_character'),
      },
      {
        name: '89 (e)',
        body: body({ railwayStation: '\ude00\ud83d' }),
        fields: field('permanent.railwayStation', 'invalid_character'),
      },
      {
        name: '89 (f)',
        body: body3({ districtName: 'Sample \ud800' }),
        fields: field('permanent.districtName', 'invalid_character'),
      },
      { name: '89 (j)', body: body({ districtCode: 'TD1\ud800' }), form: false },
      {
        name: '89 (k)',
        body: body({ line: '12/3 Road 😀' }),
        value: same({ line: '12/3 Road 😀' }),
      },
      {
        name: 'the order of the keys',
        body: body(
          { line: '', postOffice: '\u0001', pinCode: 'x', railwayStation: '' },
          {
            communicationSameAsPermanent: false,
            communication: { ...ADDR2, line: '\u2066', pinCode: '' },
          },
        ),
        fields: [
          { path: 'permanent.line', code: 'required' },
          { path: 'permanent.postOffice', code: 'invalid_character' },
          { path: 'permanent.pinCode', code: 'pin_invalid' },
          { path: 'permanent.railwayStation', code: 'required' },
          { path: 'communication.line', code: 'invalid_character' },
          { path: 'communication.pinCode', code: 'required' },
        ],
      },
      {
        name: 'the order of the 9 keys with another state',
        body: body3({
          stateCode: 'IN-DL',
          line: '',
          districtCode: 'TD1',
          districtName: '\u0007',
          policeStationCode: 'TP111',
          policeStationName: null,
          postOffice: '',
          pinCode: '1',
          railwayStation: '',
        }),
        fields: [
          { path: 'permanent.line', code: 'required' },
          { path: 'permanent.districtCode', code: 'not_allowed' },
          { path: 'permanent.districtName', code: 'invalid_character' },
          { path: 'permanent.policeStationCode', code: 'not_allowed' },
          { path: 'permanent.policeStationName', code: 'required' },
          { path: 'permanent.postOffice', code: 'required' },
          { path: 'permanent.pinCode', code: 'pin_invalid' },
          { path: 'permanent.railwayStation', code: 'required' },
        ],
      },
      {
        name: 'a joiner is allowed, another format character is not',
        body: body({ line: 'স্‌মিতা‍', postOffice: 'a­b' }),
        fields: field('permanent.postOffice', 'invalid_character'),
      },
      { name: 'an unknown key', body: body({ marks: 1 }), form: false },
      {
        name: 'the key commissionerateCode',
        body: body({ commissionerateCode: '17' }),
        form: false,
      },
      { name: 'a lower case master code', body: body({ districtCode: 'td1' }), form: false },
      { name: 'an empty master code', body: body({ policeStationCode: '' }), form: false },
      {
        name: 'a master code of 17 characters',
        body: body({ districtCode: 'D'.repeat(17) }),
        form: false,
      },
      { name: 'a name that is not a string', body: body3({ districtName: 1 }), form: false },
      { name: 'a missing key', body: { version: 2, permanent: ADDR1 }, form: false },
      {
        name: 'same is not a boolean',
        body: body({}, { communicationSameAsPermanent: 'true' }),
        form: false,
      },
    ];
    runRows(rows, parseAddressForm, checkAddress);
  });

  it('TC-R1-12-104 (body form) the code rules of the address form', () => {
    const body = (change: Record<string, unknown>) => ({
      version: 1,
      permanent: { ...ADDR1, ...change },
      confirmPermanentStateCode:
        change.stateCode === undefined ? ADDR1.stateCode : change.stateCode,
      communicationSameAsPermanent: true,
      communication: null,
    });
    expect(parseAddressForm(body({})).ok).toBe(true);
    expect(parseAddressForm(body({ stateCode: 'WB' }))).toStrictEqual({ ok: false });
    expect(parseAddressForm(body({ districtCode: 'IN-WB' }))).toStrictEqual({ ok: false });
    expect(parseAddressForm(body({ districtCode: '17', policeStationCode: '170101' })).ok).toBe(
      true,
    );
    expect(parseAddressForm(body({ districtCode: 17 }))).toStrictEqual({ ok: false });
  });

  it('TC-R1-12-64 education and languages: the inputs of TC-R1-12-51 and TC-R1-12-52 give the codes ...', () => {
    const education = (items: unknown, istYear = 2026, version = 3) =>
      ({ body: { version, items }, istYear }) as const;
    const educationRows: (Row & { istYear?: number })[] = [
      { name: '51 (a)', ...education([]), value: [] },
      { name: '51 (b)', ...education([...FOUR_LEVELS, ...Array.from({ length: 6 }, () => OTHER)]) },
      {
        name: '51 (c)',
        ...education([...FOUR_LEVELS, ...Array.from({ length: 7 }, () => OTHER)]),
        fields: field('items', 'too_many'),
      },
      { name: '51 (d)', ...education([{ ...MADHYAMIK, board: 'b'.repeat(200) }]) },
      {
        name: '51 (e)',
        ...education([{ ...MADHYAMIK, board: 'b'.repeat(201) }]),
        fields: field('items.0.board', 'too_long'),
      },
      {
        name: '51 (f)',
        ...education([{ ...MADHYAMIK, board: 'পশ্চিমবঙ্গ মধ্যশিক্ষা পর্ষদ' }]),
        value: [{ ...MADHYAMIK, board: 'পশ্চিমবঙ্গ মধ্যশিক্ষা পর্ষদ' }],
      },
      { name: '51 (g)', ...education([{ ...MADHYAMIK, year: 1950 }]) },
      {
        name: '51 (h)',
        ...education([{ ...MADHYAMIK, year: 1949 }]),
        fields: field('items.0.year', 'year_out_of_range'),
      },
      { name: '51 (i)', ...education([{ ...MADHYAMIK, year: 2026 }]) },
      {
        name: '51 (j)',
        ...education([{ ...MADHYAMIK, year: 2027 }], istYearOf(new Date('2026-12-31T18:29:59Z'))),
        fields: field('items.0.year', 'year_out_of_range'),
      },
      {
        name: '51 (k)',
        ...education([{ ...MADHYAMIK, year: 2027 }], istYearOf(new Date('2026-12-31T18:30:00Z'))),
      },
      {
        name: '51 (l)',
        ...education([{ ...MADHYAMIK, level: 'phd' }]),
        fields: field('items.0.level', 'value_not_allowed'),
      },
      {
        name: '51 (m)',
        ...education([MADHYAMIK, MADHYAMIK]),
        fields: field('items.1.level', 'duplicate'),
      },
      { name: '51 (n)', ...education([{ ...MADHYAMIK, percent: 90 }]), form: false },
      {
        name: '51 (o)',
        ...education([{ ...MADHYAMIK, rollNumber: 'r'.repeat(31) }]),
        fields: field('items.0.rollNumber', 'too_long'),
      },
      { name: 'EDU1', ...education(EDU1), value: EDU1 },
      { name: '2 items other', ...education([OTHER, OTHER]), value: [OTHER, OTHER] },
      {
        name: 'an empty roll number',
        ...education([{ ...MADHYAMIK, rollNumber: ' ' }]),
        fields: field('items.0.rollNumber', 'required'),
      },
      {
        name: 'the order of the items and of the keys',
        ...education([
          { level: '', board: '', year: 2027, rollNumber: '\u0000', marks: 60, grade: null },
          MADHYAMIK,
          { ...MADHYAMIK, level: 'graduation', board: ' ' },
          { ...MADHYAMIK, rollNumber: null },
        ]),
        fields: [
          { path: 'items.0.level', code: 'required' },
          { path: 'items.0.board', code: 'required' },
          { path: 'items.0.year', code: 'year_out_of_range' },
          { path: 'items.0.rollNumber', code: 'invalid_character' },
          { path: 'items.2.board', code: 'invalid_character' },
          { path: 'items.3.level', code: 'duplicate' },
        ],
      },
      {
        name: 'a year that is not an integer',
        ...education([{ ...MADHYAMIK, year: 2019.5 }]),
        form: false,
      },
      { name: 'a year as text', ...education([{ ...MADHYAMIK, year: '2019' }]), form: false },
      { name: 'items is not an array', ...education({}), form: false },
    ];
    for (const row of educationRows) {
      const istYear = row.istYear ?? 2026;
      runRows([row], parseEducationForm, (value) => checkEducation(value.items, istYear));
    }
    expect(istYearOf(new Date('2026-12-08T10:00:00.000Z'))).toBe(2026);

    const languages = (items: unknown) => ({ body: { version: 3, items } });
    const languageRows: Row[] = [
      { name: '52 (a)', ...languages(LANG1), value: LANG1 },
      {
        name: '52 (b)',
        ...languages([{ language: 'hindi', ability: 'none' }]),
        fields: field('items.0.language', 'value_not_allowed'),
      },
      {
        name: '52 (c)',
        ...languages([{ language: 'bengali', ability: 'speak_only' }]),
        fields: field('items.0.ability', 'value_not_allowed'),
      },
      {
        name: '52 (d)',
        ...languages([LANG1[0], LANG1[0]]),
        fields: field('items.1.language', 'duplicate'),
      },
      { name: '52 (e)', ...languages([]), value: [] },
      {
        name: 'empty values',
        ...languages([{ language: '', ability: '' }]),
        fields: [
          { path: 'items.0.language', code: 'required' },
          { path: 'items.0.ability', code: 'required' },
        ],
      },
      {
        name: '11 items',
        ...languages(Array.from({ length: 11 }, () => ({ language: 'hindi', ability: 'x' }))),
        fields: field('items', 'too_many'),
      },
      { name: 'an unknown key', ...languages([{ ...LANG1[0], level: 1 }]), form: false },
    ];
    runRows(languageRows, parseLanguagesForm, (value) => checkLanguages(value.items));
  });

  it('TC-R1-12-64 Aadhaar: the inputs of TC-R1-12-54 ...', () => {
    // (a) to (j): the form takes the text, the check refuses it.
    for (const aadhaar of [
      '234123412347',
      '123412341234',
      '23412341234',
      '2341234123460',
      '',
      '   ',
      '2341234I2346',
      '২৩৪১২৩৪১২৩৪৬',
      '2341-2341-2346',
      '2341  2341 2346',
    ]) {
      const form = parseAadhaarForm({ version: 1, aadhaar });
      expect(form, aadhaar).toStrictEqual({ ok: true, value: { version: 1, aadhaar } });
      expect(checkAadhaar(aadhaar), aadhaar).toStrictEqual({ ok: false, error: 'aadhaar_invalid' });
    }
    // (k) a JSON number.
    expect(parseAadhaarForm({ version: 1, aadhaar: 234123412346 })).toStrictEqual({ ok: false });
    // null removes the number. An unknown or a missing key is refused.
    expect(parseAadhaarForm({ version: 1, aadhaar: null })).toStrictEqual({
      ok: true,
      value: { version: 1, aadhaar: null },
    });
    expect(parseAadhaarForm({ version: 1 })).toStrictEqual({ ok: false });
    expect(parseAadhaarForm({ version: 1, aadhaar: null, x: 1 })).toStrictEqual({ ok: false });
  });

  it('TC-R1-12-64 the name check agrees with normalizeName', () => {
    const names = [
      'ANANYA MONDAL',
      'sk. rahaman',
      "d'souza",
      'MARY-ANN',
      '  ananya   mondal ',
      'A',
      'A'.repeat(100),
      'A'.repeat(101),
      'অনন্যা মণ্ডল',
      'অনন্যা মণ্ডল'.normalize('NFD'),
      SUSMITA,
      'অ‍ব',
      'কা'.repeat(50),
      `${'কা'.repeat(50)}ক`,
      'SUBRATA মণ্ডল',
      'ANANYA‌',
      'SUBRATA 2',
      'ANANYA ২',
      '২০২৬',
      '',
      '   ',
      '.',
      "'-.",
      '‌',
      'ANANYA_MONDAL',
      'ANANYA\tMONDAL',
      'ANANYA MONDAL',
      'Ñandu',
      'ॐ',
      'ANANYA.',
    ];
    expect(names).toHaveLength(30);
    for (const name of names) {
      let expected: string | null;
      try {
        expected = normalizeName(name);
      } catch {
        expected = null;
      }
      const result = checkPersonal({ ...PERS1, fatherName: name });
      expect(result.ok, name).toBe(expected !== null);
      if (result.ok) expect(result.value.fatherName, name).toBe(expected);
    }
  });

  it('TC-R1-12-64 the rules entry has no node import', () => {
    const folder = join(import.meta.dirname, '../src/rules');
    const files = readdirSync(folder).filter((file) => file.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(5);
    const forbidden = /^(node:|kysely$|pg$|@prb\/audit|@prb\/db)/;
    for (const file of files) {
      const text = readFileSync(join(folder, file), 'utf8');
      const sources = [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(
        (match) => match[1] ?? '',
      );
      for (const source of sources)
        expect(forbidden.test(source), `${file}: ${source}`).toBe(false);
    }
  });
});
