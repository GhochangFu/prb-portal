import type { AddressView } from '@prb/profile';
import { describe, expect, it } from 'vitest';
import {
  aadhaarMask,
  addressLine,
  formatMobile,
  initialsOf,
} from '../components/profile/format.js';

// ADDR1 with the masters of M0 (the test-case file, section "In all sections").
const ADDR1: AddressView = {
  line: '12/3 Station Road, Ushagram',
  district: { code: 'TD1', nameEn: 'Paschim Bardhaman', nameBn: 'পশ্চিম বর্ধমান', active: true },
  subdivision: { code: 'TS11', nameEn: 'Asansol Sadar', nameBn: 'আসানসোল সদর', active: true },
  policeStation: {
    code: 'TP111',
    nameEn: 'Asansol (North)',
    nameBn: 'আসানসোল (উত্তর)',
    active: true,
  },
  postOffice: 'Ushagram',
  pinCode: '713303',
  railwayStation: 'Asansol Junction',
};

describe('the formats of the profile read view', () => {
  it('TC-R1-12-65 (format) the initials, the mobile number, the mask and the address line', () => {
    expect(initialsOf('ANANYA MONDAL')).toBe('AM');
    expect(initialsOf('অনন্যা মণ্ডল')).toBe('অম');
    expect(initialsOf('SK. RAHAMAN')).toBe('SR');
    expect(initialsOf('  RAHAMAN ')).toBe('R');
    expect(formatMobile('9876500001')).toBe('+91 98765 00001');
    expect(aadhaarMask('2346')).toBe('XXXX XXXX 2346');
    expect(addressLine(ADDR1, 'en')).toBe(
      '12/3 Station Road, Ushagram, Asansol (North), Paschim Bardhaman 713303',
    );
    expect(addressLine(ADDR1, 'bn')).toBe(
      '12/3 Station Road, Ushagram, আসানসোল (উত্তর), পশ্চিম বর্ধমান 713303',
    );
  });
});
