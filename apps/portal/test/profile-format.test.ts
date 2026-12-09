import type { AddressView } from '@prb/profile';
import { describe, expect, it } from 'vitest';
import {
  aadhaarMask,
  addressLine,
  formatMobile,
  initialsOf,
} from '../components/profile/format.js';
import { logInHref } from '../lib/profile-paths.js';

const WEST_BENGAL = { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true };

// The view of ADDR1 with the masters of M0 (the test-case file, section "In all sections").
const ADDR1: AddressView = {
  state: WEST_BENGAL,
  line: '12/3 Station Road, Ushagram',
  district: { code: 'TD1', nameEn: 'Paschim Bardhaman', nameBn: 'পশ্চিম বর্ধমান', active: true },
  districtName: null,
  subdivision: { code: 'TS11', nameEn: 'Asansol Sadar', nameBn: 'আসানসোল সদর', active: true },
  policeStation: {
    code: 'TP111',
    nameEn: 'Asansol (North)',
    nameBn: 'আসানসোল (উত্তর)',
    active: true,
  },
  policeStationName: null,
  postOffice: 'Ushagram',
  pinCode: '713303',
  railwayStation: 'Asansol Junction',
};

// The view of ADDR3: an address in another state, with the 2 free-text names.
const ADDR3: AddressView = {
  state: { code: 'IN-AS', nameEn: 'Assam', nameBn: 'আসাম', active: true },
  line: '45 Lake View Road',
  district: null,
  districtName: 'Sample District',
  subdivision: null,
  policeStation: null,
  policeStationName: 'Sample Town',
  postOffice: 'Sample Town',
  pinCode: '560001',
  railwayStation: 'Sample Town Halt',
};

describe('the formats of the profile read view', () => {
  it('TC-R1-12-65 (format) the initials, the mobile number, the mask and the address line', () => {
    expect(initialsOf('ANANYA MONDAL')).toBe('AM');
    expect(initialsOf('অনন্যা মণ্ডল')).toBe('অম');
    expect(initialsOf('SK. RAHAMAN')).toBe('SR');
    expect(initialsOf('  RAHAMAN ')).toBe('R');
    // Each white space between the words: a tab, 2 spaces, a no-break space, a new line.
    expect(initialsOf('ANANYA\tMONDAL')).toBe('AM');
    expect(initialsOf('ANANYA  KUMARI\u00a0MONDAL')).toBe('AM');
    expect(initialsOf('অনন্যা\nমণ্ডল')).toBe('অম');
    expect(initialsOf(' \t ')).toBe('');
    expect(formatMobile('9876500001')).toBe('+91 98765 00001');
    expect(aadhaarMask('2346')).toBe('XXXX XXXX 2346');
    expect(addressLine(ADDR1, 'en')).toBe(
      '12/3 Station Road, Ushagram, Asansol (North), Paschim Bardhaman, West Bengal 713303',
    );
    expect(addressLine(ADDR1, 'bn')).toBe(
      '12/3 Station Road, Ushagram, আসানসোল (উত্তর), পশ্চিম বর্ধমান, পশ্চিমবঙ্গ 713303',
    );
    expect(addressLine(ADDR3, 'en')).toBe(
      '45 Lake View Road, Sample Town, Sample District, Assam 560001',
    );
    expect(addressLine(ADDR3, 'bn')).toBe(
      '45 Lake View Road, Sample Town, Sample District, আসাম 560001',
    );
  });
});

describe('the log-in page of the profile page', () => {
  it('TC-R1-12-72 (paths) the log-in URL has the return path of the profile page in the same language', () => {
    expect(logInHref('en')).toBe('/log-in?returnTo=%2Fprofile');
    expect(logInHref('bn')).toBe('/bn/log-in?returnTo=%2Fbn%2Fprofile');
  });
});
