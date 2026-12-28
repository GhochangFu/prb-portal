// The profile view (PV of the test-case notes): the answer of GET /candidate/v1/profile and of each
// profile change. The name, the date of birth, the mobile number and the e-mail address come from
// the account. The view never holds the full Aadhaar number, its ciphertext or its key ID: only
// the last 4 digits, or the flag { unreadable: true } when the stored number does not decrypt
// (owner answer Q11 B).
import type { AddressValues } from '../rules/address.js';
import type { EducationItem } from '../rules/education.js';
import type { LanguageItem } from '../rules/languages.js';
import { pendingSectionsOf } from './pending.js';
import { sixKeyEducation, type AddressMasters, type MasterView, type ProfileRow } from './store.js';

export type SectionName = 'personal' | 'contact' | 'address' | 'education' | 'languages';

// The Aadhaar value of the view: the last 4 digits of the stored number, or the flag of a stored
// number that does not decrypt. null: no stored number.
export type AadhaarView = { last4: string } | { unreadable: true };

// An address with the master rows in place of the codes. An address in another state has the 2
// names and no district, subdivision or police station; a West Bengal address has the 3 master
// rows (the subdivision of the police station) and no names.
export interface AddressView {
  state: MasterView;
  line: string;
  district: MasterView | null;
  districtName: string | null;
  subdivision: MasterView | null;
  policeStation: MasterView | null;
  policeStationName: string | null;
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
    maritalStatus: string | null;
    husbandName: string | null;
    religion: string | null;
    religionOther: string | null;
    community: string | null;
    /** R1-142: the code of the OBC community; null for another category or no answer yet. */
    obcCommunity: string | null;
  };
  contact: { mobile: string; email: string };
  aadhaar: AadhaarView | null;
  address: {
    permanent: AddressView;
    communicationSameAsPermanent: boolean | null;
    communication: AddressView | null;
  } | null;
  // R1-93 (owner answer Q7 b): the locked state of permanent residence (the stored state, else
  // the state of the permanent address), or null when there is no state yet. It is not in
  // personal: the profile snapshot of an application copies personal and does not change.
  permanentState: MasterView | null;
  education: EducationItem[];
  languages: LanguageItem[];
  completeSections: SectionName[];
  // The sections that are complete for the start rule but miss a value that the final submit
  // needs (rule D5). The start rule does not use this list.
  pendingSections: ('personal' | 'education')[];
}

// A copy of a master row, or null.
function copy(master: MasterView | null): MasterView | null {
  return master === null ? null : { ...master };
}

function addressView(values: AddressValues, masters: AddressMasters): AddressView {
  return {
    state: { ...masters.state },
    line: values.line,
    district: copy(masters.district),
    districtName: values.districtName,
    subdivision: copy(masters.subdivision),
    policeStation: copy(masters.policeStation),
    policeStationName: values.policeStationName,
    postOffice: values.postOffice,
    pinCode: values.pinCode,
    railwayStation: values.railwayStation,
  };
}

// The state is active and (West Bengal) the district, the subdivision and the police station are
// active. readAddressMasters gives the 3 rows of each West Bengal address.
function allActive(masters: AddressMasters | null): boolean {
  return (
    masters !== null &&
    masters.state.active &&
    [masters.district, masters.subdivision, masters.policeStation].every(
      (master) => master === null || master.active,
    )
  );
}

export function buildProfileView(input: {
  account: { name: string; dateOfBirth: string; mobile: string; email: string };
  row: ProfileRow | undefined;
  permanentMasters: AddressMasters | null;
  communicationMasters: AddressMasters | null;
  aadhaar: AadhaarView | null;
  /** R1-93: the master row of the locked state (readResidenceState). Each read of the API gives
   *  it; the default (the state of the address) is for the unit tests only. */
  residenceState?: MasterView | null;
}): ProfileView {
  const { account, row, permanentMasters, communicationMasters } = input;
  const residenceState = input.residenceState ?? permanentMasters?.state ?? null;
  const personal = {
    name: account.name,
    dateOfBirth: account.dateOfBirth,
    fatherName: row?.fatherName ?? null,
    motherName: row?.motherName ?? null,
    gender: row?.gender ?? null,
    category: row?.category ?? null,
    maritalStatus: row?.maritalStatus ?? null,
    husbandName: row?.husbandName ?? null,
    religion: row?.religion ?? null,
    religionOther: row?.religionOther ?? null,
    community: row?.community ?? null,
    obcCommunity: row?.obcCommunity ?? null,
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
  // The JSON column jsonb does not keep the order of the keys: each item is made again, in the
  // 6-key form (a stored item that has no marks key and no grade key has null for both).
  const education = sixKeyEducation(row?.education ?? []);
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

  const completeSections = order.filter((section) => complete[section]);

  return {
    version: row?.version ?? 0,
    personal,
    contact: { mobile: account.mobile, email: account.email },
    aadhaar: input.aadhaar === null ? null : { ...input.aadhaar },
    address:
      permanent === null
        ? null
        : {
            permanent,
            communicationSameAsPermanent: row?.communicationSameAsPermanent ?? null,
            communication,
          },
    permanentState: residenceState === null ? null : { ...residenceState },
    education,
    languages,
    completeSections,
    pendingSections: pendingSectionsOf({
      completeSections,
      maritalStatus: personal.maritalStatus,
      category: personal.category,
      obcCommunity: personal.obcCommunity,
      education,
    }),
  };
}
