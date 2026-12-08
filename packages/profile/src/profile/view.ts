// The profile view (PV of the test-case notes): the answer of GET /candidate/v1/profile and of each
// profile change. The name, the date of birth, the mobile number and the e-mail address come from
// the account. The view never holds the full Aadhaar number, its ciphertext or its key ID: only
// the last 4 digits.
import type { AddressValues } from '../rules/address.js';
import type { EducationItem } from '../rules/education.js';
import type { LanguageItem } from '../rules/languages.js';
import type { AddressMasters, MasterView, ProfileRow } from './store.js';

export type SectionName = 'personal' | 'contact' | 'address' | 'education' | 'languages';

// An address with the 3 master rows in place of the 3 codes.
export interface AddressView {
  line: string;
  district: MasterView;
  subdivision: MasterView;
  policeStation: MasterView;
  postOffice: string;
  pinCode: string;
  railwayStation: string;
}

// The keys in the order of the test-case notes (the JSON text keeps this order).
export interface ProfileView {
  version: number;
  personal: {
    name: string;
    dateOfBirth: string;
    fatherName: string | null;
    motherName: string | null;
    gender: string | null;
    category: string | null;
  };
  contact: { mobile: string; email: string };
  aadhaar: { last4: string } | null;
  address: {
    permanent: AddressView;
    communicationSameAsPermanent: boolean | null;
    communication: AddressView | null;
  } | null;
  education: EducationItem[];
  languages: LanguageItem[];
  completeSections: SectionName[];
}

function addressView(values: AddressValues, masters: AddressMasters): AddressView {
  return {
    line: values.line,
    district: { ...masters.district },
    subdivision: { ...masters.subdivision },
    policeStation: { ...masters.policeStation },
    postOffice: values.postOffice,
    pinCode: values.pinCode,
    railwayStation: values.railwayStation,
  };
}

function allActive(masters: AddressMasters | null): boolean {
  return (
    masters !== null &&
    masters.district.active &&
    masters.subdivision.active &&
    masters.policeStation.active
  );
}

export function buildProfileView(input: {
  account: { name: string; dateOfBirth: string; mobile: string; email: string };
  row: ProfileRow | undefined;
  permanentMasters: AddressMasters | null;
  communicationMasters: AddressMasters | null;
  aadhaarLast4: string | null;
}): ProfileView {
  const { account, row, permanentMasters, communicationMasters } = input;
  const personal = {
    name: account.name,
    dateOfBirth: account.dateOfBirth,
    fatherName: row?.fatherName ?? null,
    motherName: row?.motherName ?? null,
    gender: row?.gender ?? null,
    category: row?.category ?? null,
  };
  const storedPermanent = row?.permanent ?? null;
  const storedCommunication = row?.communication ?? null;
  const permanent =
    storedPermanent === null || permanentMasters === null
      ? null
      : addressView(storedPermanent, permanentMasters);
  const communication =
    storedCommunication === null || communicationMasters === null
      ? null
      : addressView(storedCommunication, communicationMasters);
  // The JSON column jsonb does not keep the order of the keys: each item is made again.
  const education = (row?.education ?? []).map((item) => ({
    level: item.level,
    board: item.board,
    year: item.year,
    rollNumber: item.rollNumber,
  }));
  const languages = (row?.languages ?? []).map((item) => ({
    language: item.language,
    ability: item.ability,
  }));

  const complete: Record<SectionName, boolean> = {
    personal:
      personal.fatherName !== null &&
      personal.motherName !== null &&
      personal.gender !== null &&
      personal.category !== null,
    contact: true,
    address:
      permanent !== null &&
      allActive(permanentMasters) &&
      (storedCommunication === null || allActive(communicationMasters)),
    education: education.length > 0,
    languages: languages.length > 0,
  };
  const order: SectionName[] = ['personal', 'contact', 'address', 'education', 'languages'];

  return {
    version: row?.version ?? 0,
    personal,
    contact: { mobile: account.mobile, email: account.email },
    aadhaar: input.aadhaarLast4 === null ? null : { last4: input.aadhaarLast4 },
    address:
      permanent === null
        ? null
        : {
            permanent,
            communicationSameAsPermanent: row?.communicationSameAsPermanent ?? null,
            communication,
          },
    education,
    languages,
    completeSections: order.filter((section) => complete[section]),
  };
}
