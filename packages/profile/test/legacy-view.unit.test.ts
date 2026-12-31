// R1-61 Task 2: the profile view with the legacy fields and `pendingSections` (D5), and the
// difference of an education change with the 6-key items (planner decisions P5 and P7). OLD is a
// row that was written before the migration 0024: its education items have no marks key and no
// grade key. FULL has all the legacy values.
import { describe, expect, it } from 'vitest';
import {
  buildProfileView,
  sectionDiff,
  type AddressMasters,
  type AddressValues,
  type EducationItem,
  type ProfileRow,
} from '../src/index.js';

const ACCOUNT = {
  name: 'ANANYA MONDAL',
  dateOfBirth: '2003-08-14',
  mobile: '9876500001',
  email: 'ananya@example.test',
};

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

// The stored items of OLD: the jsonb items have no marks key and no grade key.
const OLD_ITEMS = [
  { level: 'madhyamik', board: 'WBBSE', year: 2019, rollNumber: null },
  { level: 'higher_secondary', board: 'WBCHSE', year: 2021, rollNumber: null },
] as unknown as EducationItem[];

const OLD: ProfileRow = {
  accountId: '00000000-0000-4000-8000-000000000001',
  version: 5,
  fatherName: 'SUBRATA MONDAL',
  motherName: 'MITA MONDAL',
  gender: 'female',
  category: 'OBC',
  maritalStatus: null,
  husbandName: null,
  religion: null,
  religionOther: null,
  community: null,
  obcCommunity: 'kurmi',
  residenceStateCode: null,
  aadhaar: null,
  permanent: ADDR1,
  communicationSameAsPermanent: true,
  communication: null,
  education: OLD_ITEMS,
  languages: [{ language: 'bengali', ability: 'read_write_speak' }],
};

const FULL: ProfileRow = {
  ...OLD,
  maritalStatus: 'married',
  husbandName: 'RAHUL DAS',
  religion: 'hinduism',
  religionOther: null,
  community: null,
  education: [
    { ...OLD_ITEMS[0], marks: 78.25, grade: null },
    { ...OLD_ITEMS[1], marks: null, grade: 'A+' },
  ] as EducationItem[],
};

function view(row: ProfileRow) {
  return buildProfileView({
    account: ACCOUNT,
    row,
    permanentMasters: ADDR1_MASTERS,
    communicationMasters: null,
    aadhaar: null,
  });
}

const OLD_COMPLETE = ['personal', 'contact', 'address', 'education', 'languages'];

describe('R1-61 the profile view of the legacy fields', () => {
  it('TC-R1-61-26 an old item has marks null and grade null, and the difference uses the 6-key form', () => {
    const built = view(OLD);
    expect(built.education).toEqual([
      {
        level: 'madhyamik',
        board: 'WBBSE',
        year: 2019,
        rollNumber: null,
        marks: null,
        grade: null,
      },
      {
        level: 'higher_secondary',
        board: 'WBCHSE',
        year: 2021,
        rollNumber: null,
        marks: null,
        grade: null,
      },
    ]);
    const oldItems = built.education;
    const newItems = [{ ...oldItems[0], marks: 70 }, { ...oldItems[1] }] as EducationItem[];
    expect(sectionDiff(OLD, { section: 'education', items: newItems })).toEqual({
      oldValue: { education: oldItems },
      newValue: { education: newItems },
    });
    // The same values in another key order: no difference, so no write.
    const reordered = oldItems.map((item) => ({
      grade: item.grade,
      marks: item.marks,
      rollNumber: item.rollNumber,
      year: item.year,
      board: item.board,
      level: item.level,
    })) as EducationItem[];
    expect(sectionDiff(OLD, { section: 'education', items: reordered })).toBeNull();
  });

  it('TC-R1-61-31 an old row loads with the new keys null, complete for the start, and 1 pending section', () => {
    const built = view(OLD);
    expect(built.personal).toMatchObject({
      maritalStatus: null,
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
    });
    expect(built.completeSections).toEqual(OLD_COMPLETE);
    expect(built.pendingSections).toEqual(['personal']); // R1-153: no education
    // The key order of the view: pendingSections directly after completeSections.
    const keys = Object.keys(built);
    expect(keys.indexOf('pendingSections')).toBe(keys.indexOf('completeSections') + 1);
    expect(Object.keys(built.personal)).toEqual([
      'name',
      'dateOfBirth',
      'fatherName',
      'motherName',
      'gender',
      'category',
      'maritalStatus',
      'husbandName',
      'religion',
      'religionOther',
      'community',
      'obcCommunity',
    ]);
  });

  it('TC-R1-153-85 TC-R1-61-32 a section is pending only when it is complete by the old rule and misses a value', () => {
    expect(view(FULL).pendingSections, '(a)').toEqual([]);
    expect(view({ ...FULL, maritalStatus: null }).pendingSections, '(b)').toEqual(['personal']);
    const noMarks = [
      FULL.education[0],
      { ...FULL.education[1], marks: null, grade: null },
    ] as EducationItem[];
    expect(view({ ...FULL, education: noMarks }).pendingSections, '(c)').toEqual([]);
    expect(view({ ...FULL, education: [] }).pendingSections, '(d)').toEqual([]);
    const e = view({ ...OLD, gender: null });
    expect(e.completeSections).not.toContain('personal');
    expect(e.pendingSections).not.toContain('personal');
    expect(e.pendingSections).toEqual([]);
  });

  it('TC-R1-61-33 an optional field never makes a section pending', () => {
    const gradeOnly = FULL.education.map((item) => ({
      ...item,
      marks: null,
      grade: 'B',
    })) as EducationItem[];
    const built = view({
      ...FULL,
      husbandName: null,
      religion: null,
      community: null,
      education: gradeOnly,
    });
    expect(built.pendingSections).toEqual([]);
  });
});
