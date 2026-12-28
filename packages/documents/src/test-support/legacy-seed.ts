// The fixed values of the tests of the legacy form (R1-76, "Test world" of the plan). The values
// are synthetic. Each key starts with `fake-`.
import { readFileSync } from 'node:fs';
import {
  buildDraftView,
  profileFormValues,
  type DraftAddress,
  type DraftProfile,
  type DraftValues,
  type DraftView,
} from '@prb/application';
import { loadDriveConfigText } from '@prb/drives';
import type { SeedOptions } from './seed.js';

/** K1: the checksum key of the tests (38 characters). */
export const K1 = 'fake-application-pdf-checksum-key-0001';

/** K2: a second checksum key of the tests. */
export const K2 = 'fake-application-pdf-checksum-key-0002';

// H1 to H3: the expected checksums. Each value was made 1 time outside the product code, with
// `printf '%s' '<message>' | openssl dgst -sha256 -hmac '<K1>'`, then in upper case. A test never
// calls checksumOf to get an expected value.

/** H1: the checksum of the message `50000001|RAJ KUMAR|06012002|9876500001|G|M` (vector L1) with K1. */
export const H1 = '05D6C808E1269C6751B48CE7745B564283D79E6E7FD470535AE5507A8E327DEA';

/** H2: the checksum of the message `TV26000001|PRIYA SEN|31071999|9876500002|C|F` (F1) with K1. */
export const H2 = '1FBD400FABD452A7510EB354D29FC387AAE06D892E1124CE68E5E72BFD3056DE';

/** H3: the checksum of the message `WC24000002|রাহুল মণ্ডল|15061995|9876610010|G|M` (UTF-8) with K1. */
export const H3 = '6FE40A7BC517CD48C31E3419B815CE82CC9A35F722B375B0D2C87F0C8CFD2BCF';

/** FT1: the form title of the test drive file. */
export const FT1 = 'APPLICATION FORM FOR THE POST OF CONSTABLES/LADY CONSTABLES IN KP 2026';

/** T2: the time of the submit of the legacy candidates (IST 10 Mar 2026 12:00:00). */
export const T2 = new Date('2026-03-10T06:30:00.000Z');

/** The drive file of the legacy tests. The file on disk does not change. */
export const LEGACY_DRIVE_FILE = new URL(
  '../../../../drives/wbp_cons_2024/v2.json',
  import.meta.url,
);

/** The drive code of the legacy tests. */
const DRIVE_CODE = 'drive_a';

/** A candidate of the legacy tests: the profile snapshot, the form values and the submit. */
export interface LegacyCandidate {
  applicationNo: string;
  profile: DraftProfile;
  /** The form values that do not come from the profile (drive codes). */
  values: DraftValues;
  place: string;
  submittedAt: Date;
  language: 'en' | 'bn';
  paymentState: 'not_required' | 'pending' | 'paid';
}

/** The changes of the test drive file: the legacy template and the form title FT1. */
export function legacyDriveEdit(config: Record<string, unknown>): void {
  config.templates = { applicationPdf: 'application_pdf_legacy' };
  config.formTitle = { en: FT1 };
}

function westBengal() {
  return { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true };
}

function master(code: string, nameEn: string) {
  return { code, nameEn, nameBn: nameEn, active: true };
}

/** A text of exactly `length` code points: the word repeated; the last code point is not a space. */
export function longText(word: string, length: number): string {
  const text = Array.from(`${word} `.repeat(length)).slice(0, length);
  if (text.at(-1) === ' ') text[length - 1] = 'X';
  return text.join('');
}

const F1_PERMANENT: DraftAddress = {
  state: westBengal(),
  line: '12 Test Para Road',
  district: master('TD01', 'Test District'),
  districtName: null,
  subdivision: master('TS01', 'Test Subdivision'),
  policeStation: master('TP01', 'Testpur PS'),
  policeStationName: null,
  postOffice: 'Testpur',
  pinCode: '700099',
  railwayStation: 'Testpur Halt',
};

const F1_COMMUNICATION: DraftAddress = {
  state: westBengal(),
  line: '45 Sample Lane, Flat 3B',
  district: master('SD01', 'Sample District'),
  districtName: null,
  subdivision: master('SS01', 'Sample Subdivision'),
  policeStation: master('SP01', 'Sample PS'),
  policeStationName: null,
  postOffice: 'Samplegunj',
  pinCode: '711001',
  railwayStation: 'Sample Junction',
};

const F1_PROFILE: DraftProfile = {
  personal: {
    name: 'PRIYA SEN',
    dateOfBirth: '1999-07-31',
    fatherName: 'GOUTAM SEN',
    motherName: 'RINA SEN',
    gender: 'female',
    category: 'SC',
    maritalStatus: 'unmarried',
    husbandName: null,
    religion: 'hinduism',
    religionOther: null,
    community: 'rajbansi',
    obcCommunity: null,
  },
  contact: { mobile: '9876500002', email: 'priya.sen@example.test' },
  address: {
    permanent: F1_PERMANENT,
    communicationSameAsPermanent: false,
    communication: F1_COMMUNICATION,
  },
  education: [
    {
      level: 'madhyamik',
      board: 'WBBSE',
      year: 2015,
      rollNumber: null,
      marks: 72,
      grade: 'A',
    },
    {
      level: 'higher_secondary',
      board: 'WBCHSE',
      year: 2017,
      rollNumber: null,
      marks: 65.5,
      grade: null,
    },
  ],
  languages: [{ language: 'bengali', ability: 'read_write_speak' }],
};

const F1_VALUES: DraftValues = {
  service_group: 'H',
  service_years: 3,
  service_months: 2,
  service_days: 5,
  nco: true,
  nco_registration_no: 'NCO-TEST-0042',
  msp: true,
  msp_area: 'national',
  msp_discipline: 'kabaddi',
  msp_from: '2021-02-01',
  msp_to: '2023-11-30',
  govt_employed: true,
  govt_organisation: 'Test Municipality',
  criminal_case: false,
  class_x_year: 2015,
  hs_passed: true,
  hs_year: 2017,
};

/** F1: the full test candidate (PRIYA SEN, SC, Home Guard, fee 0). */
export const F1: LegacyCandidate = {
  applicationNo: 'TV26000001',
  profile: F1_PROFILE,
  values: F1_VALUES,
  place: 'Testpur',
  submittedAt: T2,
  language: 'en',
  paymentState: 'not_required',
};

/** F2: as F1, but not employed, no MSP, no service, no NCO, 1 address, no email, no community. */
export const F2: LegacyCandidate = {
  ...F1,
  applicationNo: 'TV26000002',
  profile: {
    ...F1_PROFILE,
    personal: { ...F1_PROFILE.personal, community: null },
    contact: { ...F1_PROFILE.contact, email: '' },
    address: { permanent: F1_PERMANENT, communicationSameAsPermanent: true, communication: null },
  },
  values: {
    service_group: 'N',
    nco: false,
    msp: false,
    govt_employed: false,
    criminal_case: false,
    class_x_year: 2015,
    hs_passed: true,
    hs_year: 2017,
  },
};

/** F3: as F1, but MITA DAS, married, husband AMIT DAS. */
export const F3: LegacyCandidate = {
  ...F1,
  applicationNo: 'TV26000003',
  profile: {
    ...F1_PROFILE,
    personal: {
      ...F1_PROFILE.personal,
      name: 'MITA DAS',
      maritalStatus: 'married',
      husbandName: 'AMIT DAS',
    },
  },
};

/** An address of F4: another state (free-text names), each part as long as the profile permits. */
function longAddress(word: string): DraftAddress {
  return {
    state: { code: 'IN-BR', nameEn: 'Bihar', nameBn: 'বিহার', active: true },
    line: longText(`${word} ROAD`, 200),
    district: null,
    districtName: longText(`${word} ZILA`, 100),
    subdivision: null,
    policeStation: null,
    policeStationName: longText(`${word} THANA`, 100),
    postOffice: longText(`${word} POST`, 100),
    pinCode: '800001',
    railwayStation: longText(`${word} STATION`, 100),
  };
}

const F4_PROFILE: DraftProfile = {
  personal: {
    name: longText('KRISHNAPRASAD', 100),
    dateOfBirth: '2000-02-29',
    fatherName: longText('GOVINDAPRASAD', 100),
    motherName: longText('LAKSHMIPRIYA', 100),
    gender: 'transgender',
    // R1-76: the test drive has no category option E, so EWS gives the drive code G (OQ-8).
    category: 'EWS',
    maritalStatus: 'unmarried',
    husbandName: null,
    religion: 'other',
    religionOther: 'Test Faith',
    community: null,
    obcCommunity: null,
  },
  contact: { mobile: '9876500004', email: 'krishnaprasad@example.test' },
  address: {
    permanent: longAddress('PERMANENT'),
    communicationSameAsPermanent: false,
    communication: longAddress('MAILING'),
  },
  education: [
    ['madhyamik', 2016],
    ['higher_secondary', 2018],
    ['graduation', 2021],
    ['post_graduation', 2023],
  ].map(([level, year]) => ({
    level: String(level),
    board: longText(`${String(level).toUpperCase()} TEST BOARD`, 200),
    year: Number(year),
    rollNumber: null,
    marks: 100,
    grade: 'AAAAAAAAAA',
  })),
  languages: [
    { language: 'bengali', ability: 'read_write_speak' },
    { language: 'nepali', ability: 'read_write_speak' },
  ],
};

/** F4: the longest values (names of 100, address lines and boards of 200 code points). */
export const F4: LegacyCandidate = {
  ...F1,
  applicationNo: 'ABCDEFG241000000',
  profile: F4_PROFILE,
  values: {
    ...F1_VALUES,
    govt_organisation: longText('TEST ORGANISATION', 200),
    graduation_year: 2021,
  },
};

/** F4b: as F4 with a Bengali name of 100 code points. */
export const F4B: LegacyCandidate = {
  ...F4,
  profile: {
    ...F4_PROFILE,
    personal: { ...F4_PROFILE.personal, name: 'কৃষ্ণপ্রসাদ '.repeat(8) + 'কমলা' },
  },
};

/**
 * The facts and rules of the test drive file (drives/wbp_cons_2024/v2.json with the edit). R1-88:
 * `edit` changes the file after legacyDriveEdit (no argument: the drive of R1-76).
 */
export function legacyDrive(edit?: (config: Record<string, unknown>) => void) {
  const config = JSON.parse(readFileSync(LEGACY_DRIVE_FILE, 'utf8')) as Record<string, unknown>;
  config.driveCode = DRIVE_CODE;
  const rules = config.rules as Record<string, unknown>;
  rules.version = `${DRIVE_CODE}.v${String(config.version)}`;
  legacyDriveEdit(config);
  edit?.(config);
  const result = loadDriveConfigText(JSON.stringify(config));
  if (!result.ok) throw new Error('the legacy drive does not load');
  return { facts: result.facts, rules: result.rules };
}

/**
 * The submitted view of the candidate on the test drive file (the pattern of viewOf of seed.ts).
 * R1-88: `edit` changes the drive file as in legacyDrive.
 */
export function legacyView(
  candidate: LegacyCandidate,
  edit?: (config: Record<string, unknown>) => void,
): DraftView {
  const { facts, rules } = legacyDrive(edit);
  const { personal } = candidate.profile;
  const profile = profileFormValues(
    {
      dateOfBirth: personal.dateOfBirth,
      gender: personal.gender ?? '',
      category: personal.category ?? '',
      permanentStateCode: candidate.profile.address?.permanent.state.code ?? 'IN-WB',
      permanentDistrictCode: candidate.profile.address?.permanent.district?.code ?? null,
      permanentSubdivisionCode: candidate.profile.address?.permanent.subdivision?.code ?? null,
    },
    rules,
  );
  return buildDraftView({
    facts,
    rules,
    window: 'closed',
    draft: {
      version: 5,
      fieldValues: { ...profile.values, ...candidate.values },
      savedSections: ['personal', 'service', 'education'],
      updatedAt: candidate.submittedAt,
      declarations: {},
    },
    profile,
    birthDate: personal.dateOfBirth,
    files: [],
    applicant: {
      name: personal.name,
      fatherName: personal.fatherName,
      motherName: personal.motherName,
    },
    draftProfile: candidate.profile,
    submitted: {
      applicationNo: candidate.applicationNo,
      submittedAt: candidate.submittedAt,
      place: candidate.place,
      paymentState: candidate.paymentState,
    },
    applicantName: personal.name,
  });
}

/**
 * The seed options of the candidate on the test drive file (version 2 with the legacy template):
 * the profile snapshot and the form values of the candidate, its account and its submit.
 */
export function legacySeedOptions(candidate: LegacyCandidate): SeedOptions {
  const { personal, contact } = candidate.profile;
  return {
    driveFile: LEGACY_DRIVE_FILE,
    edit: legacyDriveEdit,
    profile: candidate.profile,
    values: candidate.values,
    candidate: {
      name: personal.name,
      fatherName: personal.fatherName,
      motherName: personal.motherName,
      gender: personal.gender ?? '',
      mobile: contact.mobile,
      email: contact.email,
      applicationNo: candidate.applicationNo,
      place: candidate.place,
      language: candidate.language,
    },
    paymentState: candidate.paymentState,
    submittedAt: candidate.submittedAt,
    configVersion: 2,
  };
}
