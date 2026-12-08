// The difference of a section (planner decision P12): only the keys that change, with the old and
// the new value, or null when the values are the stored values.
import { describe, expect, it } from 'vitest';
import { sectionDiff, type AddressValues, type ProfileRow } from '../src/index.js';

const ADDR1: AddressValues = {
  line: '12/3 Station Road, Ushagram',
  districtCode: 'TD1',
  subdivisionCode: 'TS11',
  policeStationCode: 'TP111',
  postOffice: 'Ushagram',
  pinCode: '713303',
  railwayStation: 'Asansol Junction',
};
const ADDR2: AddressValues = {
  line: '১২ স্টেশন রোড, কৃষ্ণনগর',
  districtCode: 'TD2',
  subdivisionCode: 'TS21',
  policeStationCode: 'TP211',
  postOffice: 'Krishnanagar',
  pinCode: '741101',
  railwayStation: 'Krishnanagar City Junction',
};
const PERS1 = {
  fatherName: 'SUBRATA MONDAL',
  motherName: 'MITA MONDAL',
  gender: 'female',
  category: 'OBC-A',
} as const;

function row(changes: Partial<ProfileRow> = {}): ProfileRow {
  return {
    accountId: '00000000-0000-4000-8000-000000000001',
    version: 1,
    fatherName: null,
    motherName: null,
    gender: null,
    category: null,
    aadhaar: null,
    permanent: null,
    communicationSameAsPermanent: null,
    communication: null,
    education: [],
    languages: [],
    ...changes,
  };
}

describe('sectionDiff', () => {
  it('TC-R1-12-30 a new row gives the 4 personal keys with the old value null', () => {
    expect(sectionDiff(undefined, { section: 'personal', values: PERS1 })).toStrictEqual({
      oldValue: { fatherName: null, motherName: null, gender: null, category: null },
      newValue: PERS1,
    });
  });

  it('TC-R1-12-41 the same personal values give null; a change gives only its keys', () => {
    const stored = row({ ...PERS1 });
    expect(sectionDiff(stored, { section: 'personal', values: PERS1 })).toBeNull();
    expect(
      sectionDiff(stored, {
        section: 'personal',
        values: { ...PERS1, fatherName: 'SUBRATA KUMAR MONDAL' },
      }),
    ).toStrictEqual({
      oldValue: { fatherName: 'SUBRATA MONDAL' },
      newValue: { fatherName: 'SUBRATA KUMAR MONDAL' },
    });
  });

  it('TC-R1-12-42 the address gives only the keys that change', () => {
    const same = { permanent: ADDR1, communicationSameAsPermanent: true, communication: null };
    // No address: the address for communication stays null, so it is not in the values.
    expect(sectionDiff(row(), { section: 'address', values: same })).toStrictEqual({
      oldValue: { permanent: null, communicationSameAsPermanent: null },
      newValue: { permanent: ADDR1, communicationSameAsPermanent: true },
    });
    const stored = row({ permanent: { ...ADDR1 }, communicationSameAsPermanent: true });
    expect(sectionDiff(stored, { section: 'address', values: same })).toBeNull();
    expect(
      sectionDiff(stored, {
        section: 'address',
        values: { permanent: ADDR1, communicationSameAsPermanent: false, communication: ADDR2 },
      }),
    ).toStrictEqual({
      oldValue: { communicationSameAsPermanent: true, communication: null },
      newValue: { communicationSameAsPermanent: false, communication: ADDR2 },
    });
    expect(
      sectionDiff(stored, {
        section: 'address',
        values: { ...same, permanent: { ...ADDR1, postOffice: 'Ushagram Bazar' } },
      }),
    ).toStrictEqual({
      oldValue: { permanent: ADDR1 },
      newValue: { permanent: { ...ADDR1, postOffice: 'Ushagram Bazar' } },
    });
  });
});
