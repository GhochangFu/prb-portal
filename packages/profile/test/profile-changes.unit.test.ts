// The difference of a section (planner decision P12): only the keys that change, with the old and
// the new value, or null when the values are the stored values.
import { describe, expect, it } from 'vitest';
import { sectionDiff, type AddressValues, type ProfileRow } from '../src/index.js';

// The addresses of the test-case notes (Part 2b): ADDR1 and ADDR2 in West Bengal, ADDR3 in Assam.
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
const ADDR2: AddressValues = {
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
} as const;

function row(changes: Partial<ProfileRow> = {}): ProfileRow {
  return {
    accountId: '00000000-0000-4000-8000-000000000001',
    version: 1,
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
    permanent: null,
    communicationSameAsPermanent: null,
    communication: null,
    education: [],
    languages: [],
    ...changes,
  };
}

describe('sectionDiff', () => {
  it('TC-R1-12-30 a new row gives the personal keys that have a value, with the old value null', () => {
    expect(sectionDiff(undefined, { section: 'personal', values: PERS1 })).toStrictEqual({
      oldValue: {
        fatherName: null,
        motherName: null,
        gender: null,
        category: null,
        maritalStatus: null,
        obcCommunity: null,
      },
      newValue: {
        fatherName: 'SUBRATA MONDAL',
        motherName: 'MITA MONDAL',
        gender: 'female',
        category: 'OBC',
        maritalStatus: 'unmarried',
        obcCommunity: 'kurmi',
      },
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
    // R1-93: the first address stores the state of residence too.
    expect(sectionDiff(row(), { section: 'address', values: same })).toStrictEqual({
      oldValue: { permanent: null, communicationSameAsPermanent: null, residenceStateCode: null },
      newValue: {
        permanent: ADDR1,
        communicationSameAsPermanent: true,
        residenceStateCode: 'IN-WB',
      },
    });
    // A row with a stored state of residence (R1-93).
    const stored = row({
      permanent: { ...ADDR1 },
      communicationSameAsPermanent: true,
      residenceStateCode: 'IN-WB',
    });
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
    // West Bengal to another state: the 9 keys of each address, no key subdivisionCode.
    const diff = sectionDiff(stored, { section: 'address', values: { ...same, permanent: ADDR3 } });
    expect(diff).toStrictEqual({ oldValue: { permanent: ADDR1 }, newValue: { permanent: ADDR3 } });
    expect(JSON.stringify(diff)).not.toContain('subdivisionCode');
    for (const value of [ADDR1, ADDR2, ADDR3]) expect(Object.keys(value)).toHaveLength(9);
  });

  it('TC-R1-12-50 the education list compares each item in the same order', () => {
    const edu = [
      {
        level: 'madhyamik',
        board: 'WBBSE',
        year: 2019,
        rollNumber: '0412',
        marks: 60,
        grade: null,
      },
      {
        level: 'higher_secondary',
        board: 'WBCHSE',
        year: 2021,
        rollNumber: null,
        marks: 60,
        grade: null,
      },
    ] as const;
    const items = edu.map((value) => ({ ...value }));
    expect(sectionDiff(undefined, { section: 'education', items })).toStrictEqual({
      oldValue: { education: [] },
      newValue: { education: items },
    });
    // The stored items have their keys in another order (jsonb): the same values.
    const stored = row({
      education: edu.map(({ grade, marks, rollNumber, year, board, level }) => ({
        grade,
        marks,
        rollNumber,
        year,
        board,
        level,
      })),
    });
    expect(sectionDiff(stored, { section: 'education', items })).toBeNull();
    // The same items in another order, 1 changed value, 1 item less: a change.
    for (const next of [
      [...items].reverse(),
      [{ ...items[0], year: 2018 }, items[1]],
      [items[0]],
    ]) {
      expect(
        sectionDiff(stored, { section: 'education', items: next as typeof items }),
      ).not.toBeNull();
    }
  });

  it('TC-R1-12-52 the language list compares each item in the same order', () => {
    const items = [
      { language: 'bengali', ability: 'read_write_speak' },
      { language: 'nepali', ability: 'none' },
    ] as const;
    const copy = items.map((value) => ({ ...value }));
    expect(sectionDiff(row({ languages: copy }), { section: 'languages', items: copy })).toBeNull();
    expect(sectionDiff(row(), { section: 'languages', items: copy })).toStrictEqual({
      oldValue: { languages: [] },
      newValue: { languages: copy },
    });
    expect(
      sectionDiff(row({ languages: copy }), {
        section: 'languages',
        items: [{ ...copy[0], ability: 'none' }, copy[1]] as typeof copy,
      }),
    ).toStrictEqual({
      oldValue: { languages: copy },
      newValue: { languages: [{ language: 'bengali', ability: 'none' }, copy[1]] },
    });
  });
});
