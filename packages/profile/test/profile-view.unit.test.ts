// The profile view (PV of the test-case notes) of the address section (R1-12, Part 2): the state,
// the 2 names of an address in another state and the subdivision of the police station. Also the
// Aadhaar value of the view: the last 4 digits, the unreadable flag or null.
import { describe, expect, it } from 'vitest';
import {
  buildProfileView,
  type AadhaarView,
  type AddressMasters,
  type AddressValues,
  type ProfileRow,
} from '../src/index.js';

const ACCOUNT = {
  name: 'ANANYA MONDAL',
  dateOfBirth: '2003-08-14',
  mobile: '9876500001',
  email: 'ananya@example.test',
};

// The addresses of the test-case notes (Part 2b): ADDR1 in West Bengal, ADDR3 in Assam.
const ADDR1: AddressValues = {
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
const ADDR3: AddressValues = {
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

const ADDR1_MASTERS: AddressMasters = {
  state: { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true },
  district: { code: 'TD1', nameEn: 'Paschim Bardhaman', nameBn: 'পশ্চিম বর্ধমান', active: true },
  subdivision: { code: 'TS11', nameEn: 'Asansol Sadar', nameBn: 'আসানসোল সদর', active: true },
  policeStation: {
    code: 'TP111',
    nameEn: 'Asansol (North)',
    nameBn: 'আসানসোল (উত্তর)',
    active: true,
  },
};
const ADDR3_MASTERS: AddressMasters = {
  state: { code: 'IN-AS', nameEn: 'Assam', nameBn: 'আসাম', active: true },
  district: null,
  subdivision: null,
  policeStation: null,
};

// The key order of AddressView.
const KEYS = [
  'state',
  'line',
  'district',
  'districtName',
  'subdivision',
  'policeStation',
  'policeStationName',
  'postOffice',
  'pinCode',
  'railwayStation',
];

function row(permanent: AddressValues): ProfileRow {
  return {
    accountId: '00000000-0000-4000-8000-000000000001',
    version: 2,
    fatherName: null,
    motherName: null,
    gender: null,
    category: null,
    maritalStatus: null,
    husbandName: null,
    religion: null,
    religionOther: null,
    community: null,
    obcCommunity: null,
    residenceStateCode: null,
    aadhaar: null,
    permanent,
    communicationSameAsPermanent: true,
    communication: null,
    education: [],
    languages: [],
  };
}

function view(
  permanent: AddressValues,
  masters: AddressMasters,
  aadhaar: AadhaarView | null = null,
) {
  return buildProfileView({
    account: ACCOUNT,
    row: row(permanent),
    permanentMasters: masters,
    communicationMasters: null,
    aadhaar,
  });
}

describe('the address view', () => {
  it('TC-R1-12-25 (view) the address view has the state, the names and the subdivision', () => {
    const wb = view(ADDR1, ADDR1_MASTERS);
    expect(wb.address?.permanent).toStrictEqual({
      state: { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true },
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
    });
    expect(Object.keys(wb.address?.permanent ?? {})).toStrictEqual(KEYS);
    expect(wb.address?.communication).toBeNull();
    expect(wb.completeSections).toContain('address');

    // TC-R1-12-84 (a): the JSON text of the view of ADDR3.
    const other = view(ADDR3, ADDR3_MASTERS);
    expect(JSON.stringify(other.address?.permanent)).toBe(
      '{"state":{"code":"IN-AS","nameEn":"Assam","nameBn":"আসাম","active":true},"line":"45 Lake View Road","district":null,"districtName":"Sample District","subdivision":null,"policeStation":null,"policeStationName":"Sample Town","postOffice":"Sample Town","pinCode":"560001","railwayStation":"Sample Town Halt"}',
    );
    expect(other.completeSections).toContain('address');

    // A state that is not active, or (West Bengal) a subdivision that is not active: the address
    // section is not complete.
    const closedState = view(ADDR3, {
      ...ADDR3_MASTERS,
      state: { ...ADDR3_MASTERS.state, active: false },
    });
    expect(closedState.completeSections).not.toContain('address');
    expect(closedState.address?.permanent.state.active).toBe(false);
    const closedSubdivision = view(ADDR1, {
      ...ADDR1_MASTERS,
      subdivision: { code: 'TS11', nameEn: 'Asansol Sadar', nameBn: 'আসানসোল সদর', active: false },
    });
    expect(closedSubdivision.completeSections).not.toContain('address');
  });
});

describe('the Aadhaar value of the view', () => {
  it('TC-R1-12-60 (view) the view has last4, the unreadable flag or null', () => {
    const unreadable = view(ADDR1, ADDR1_MASTERS, { unreadable: true });
    expect(unreadable.aadhaar).toStrictEqual({ unreadable: true });
    const readable = view(ADDR1, ADDR1_MASTERS, { last4: '2346' });
    expect(readable.aadhaar).toStrictEqual({ last4: '2346' });
    const none = view(ADDR1, ADDR1_MASTERS, null);
    expect(none.aadhaar).toBeNull();
    // The Aadhaar value does not change the complete sections.
    expect(unreadable.completeSections).toStrictEqual(none.completeSections);
    expect(readable.completeSections).toStrictEqual(none.completeSections);
  });
});
