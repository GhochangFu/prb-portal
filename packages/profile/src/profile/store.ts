// The read and write functions of the profile row and the read function of the masters of a stored
// address. Each statement is a fixed text; each value is a parameter.
import { sql, type Kysely, type Transaction } from 'kysely';
import type { AadhaarCipherText } from '../aadhaar/crypto.js';
import type { AddressSection, AddressValues } from '../rules/address.js';
import type { EducationItem } from '../rules/education.js';
import type { LanguageItem } from '../rules/languages.js';
import type { PersonalValues } from '../rules/personal.js';

export interface ProfileRow {
  accountId: string;
  version: number;
  fatherName: string | null;
  motherName: string | null;
  gender: string | null;
  category: string | null;
  aadhaar: AadhaarCipherText | null;
  permanent: AddressValues | null;
  communicationSameAsPermanent: boolean | null;
  communication: AddressValues | null;
  education: EducationItem[];
  languages: LanguageItem[];
}

// active: the row and its parents are active.
export interface MasterView {
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
}

export interface AddressMasters {
  district: MasterView;
  subdivision: MasterView;
  policeStation: MasterView;
}

interface AddressColumns {
  line: string | null;
  district_code: string | null;
  subdivision_code: string | null;
  police_station_code: string | null;
  post_office: string | null;
  pin_code: string | null;
  railway_station: string | null;
}

interface DbProfileRow {
  account_id: string;
  version: number;
  father_name: string | null;
  mother_name: string | null;
  gender: string | null;
  category: string | null;
  aadhaar_ciphertext: Buffer | null;
  aadhaar_key_id: string | null;
  comm_same_as_perm: boolean | null;
  education: EducationItem[];
  languages: LanguageItem[];
  perm_line: string | null;
  perm_district_code: string | null;
  perm_subdivision_code: string | null;
  perm_police_station_code: string | null;
  perm_post_office: string | null;
  perm_pin_code: string | null;
  perm_railway_station: string | null;
  comm_line: string | null;
  comm_district_code: string | null;
  comm_subdivision_code: string | null;
  comm_police_station_code: string | null;
  comm_post_office: string | null;
  comm_pin_code: string | null;
  comm_railway_station: string | null;
}

// The 7 columns of an address: all null (no address) or all set (a check of the table).
function address(columns: AddressColumns): AddressValues | null {
  const {
    line,
    district_code: districtCode,
    subdivision_code: subdivisionCode,
    police_station_code: policeStationCode,
    post_office: postOffice,
    pin_code: pinCode,
    railway_station: railwayStation,
  } = columns;
  if (
    line === null ||
    districtCode === null ||
    subdivisionCode === null ||
    policeStationCode === null ||
    postOffice === null ||
    pinCode === null ||
    railwayStation === null
  ) {
    return null;
  }
  return {
    line,
    districtCode,
    subdivisionCode,
    policeStationCode,
    postOffice,
    pinCode,
    railwayStation,
  };
}

// The profile row of the account, or undefined when the account has no profile row.
export async function readProfileRow(
  db: Kysely<unknown> | Transaction<unknown>,
  accountId: string,
): Promise<ProfileRow | undefined> {
  const result = await sql<DbProfileRow>`
    select account_id, version, father_name, mother_name, gender, category,
           aadhaar_ciphertext, aadhaar_key_id, comm_same_as_perm, education, languages,
           perm_line, perm_district_code, perm_subdivision_code, perm_police_station_code,
           perm_post_office, perm_pin_code, perm_railway_station,
           comm_line, comm_district_code, comm_subdivision_code, comm_police_station_code,
           comm_post_office, comm_pin_code, comm_railway_station
      from candidate_profile
     where account_id = ${accountId}`.execute(db);
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return {
    accountId: row.account_id,
    version: row.version,
    fatherName: row.father_name,
    motherName: row.mother_name,
    gender: row.gender,
    category: row.category,
    aadhaar:
      row.aadhaar_ciphertext === null || row.aadhaar_key_id === null
        ? null
        : { keyId: row.aadhaar_key_id, bytes: row.aadhaar_ciphertext },
    permanent: address({
      line: row.perm_line,
      district_code: row.perm_district_code,
      subdivision_code: row.perm_subdivision_code,
      police_station_code: row.perm_police_station_code,
      post_office: row.perm_post_office,
      pin_code: row.perm_pin_code,
      railway_station: row.perm_railway_station,
    }),
    communicationSameAsPermanent: row.comm_same_as_perm,
    communication: address({
      line: row.comm_line,
      district_code: row.comm_district_code,
      subdivision_code: row.comm_subdivision_code,
      police_station_code: row.comm_police_station_code,
      post_office: row.comm_post_office,
      pin_code: row.comm_pin_code,
      railway_station: row.comm_railway_station,
    }),
    education: row.education,
    languages: row.languages,
  };
}

interface DbAddressMasters {
  d_code: string;
  d_name_en: string;
  d_name_bn: string;
  d_active: boolean;
  s_code: string;
  s_name_en: string;
  s_name_bn: string;
  s_active: boolean;
  p_code: string;
  p_name_en: string;
  p_name_bn: string;
  p_active: boolean;
}

// The 3 master rows of a stored address, also when a row is not active. The foreign keys of the
// table make sure that the rows are there and are linked; a missing row is an error.
export async function readAddressMasters(
  db: Kysely<unknown>,
  values: AddressValues,
): Promise<AddressMasters> {
  const result = await sql<DbAddressMasters>`
    select d.code as d_code, d.name_en as d_name_en, d.name_bn as d_name_bn,
           d.active as d_active,
           s.code as s_code, s.name_en as s_name_en, s.name_bn as s_name_bn,
           s.active and d.active as s_active,
           p.code as p_code, p.name_en as p_name_en, p.name_bn as p_name_bn,
           p.active and s.active and d.active as p_active
      from police_station p
      join subdivision s on s.code = p.subdivision_code
      join district d on d.code = s.district_code
     where p.code = ${values.policeStationCode}
       and s.code = ${values.subdivisionCode}
       and d.code = ${values.districtCode}`.execute(db);
  const row = result.rows[0];
  if (row === undefined) throw new Error('address_masters_missing');
  return {
    district: {
      code: row.d_code,
      nameEn: row.d_name_en,
      nameBn: row.d_name_bn,
      active: row.d_active,
    },
    subdivision: {
      code: row.s_code,
      nameEn: row.s_name_en,
      nameBn: row.s_name_bn,
      active: row.s_active,
    },
    policeStation: {
      code: row.p_code,
      nameEn: row.p_name_en,
      nameBn: row.p_name_bn,
      active: row.p_active,
    },
  };
}

// The change of 1 section of the profile, with the values after the field rules.
export type SectionChange =
  | { section: 'personal'; values: PersonalValues }
  | { section: 'address'; values: AddressSection }
  | { section: 'education'; items: EducationItem[] }
  | { section: 'languages'; items: LanguageItem[] }
  | { section: 'aadhaar'; value: AadhaarCipherText | null };

// The first version of a new row.
const FIRST_VERSION = 1;

// The rows that a statement of writeSection gave back: 1 row with the new version, or no row.
function versionOfResult(rows: readonly { version: number }[]): number | undefined {
  return rows[0]?.version;
}

// Writes the section. expectedVersion 0: a new row with version 1, only when the account has no
// row. Else: the columns of the section change and the version goes up by 1, only when the stored
// version is expectedVersion. Gives the new version, or undefined when no row was written (another
// change won). Call it in withAudit: the audit trigger records the row change.
export async function writeSection(
  trx: Transaction<unknown>,
  accountId: string,
  expectedVersion: number,
  change: SectionChange,
): Promise<number | undefined> {
  if (change.section === 'personal') {
    const { fatherName, motherName, gender, category } = change.values;
    if (expectedVersion === 0) {
      const result = await sql<{ version: number }>`
        insert into candidate_profile (account_id, version, father_name, mother_name, gender,
                                       category)
        values (${accountId}, ${FIRST_VERSION}, ${fatherName}, ${motherName}, ${gender},
                ${category})
        on conflict (account_id) do nothing
        returning version`.execute(trx);
      return versionOfResult(result.rows);
    }
    const result = await sql<{ version: number }>`
      update candidate_profile
         set father_name = ${fatherName}, mother_name = ${motherName}, gender = ${gender},
             category = ${category}, version = version + 1, updated_at = now()
       where account_id = ${accountId} and version = ${expectedVersion}
       returning version`.execute(trx);
    return versionOfResult(result.rows);
  }
  if (change.section === 'address') {
    const { permanent: p, communicationSameAsPermanent: same } = change.values;
    // The address for communication is null when it is the same as the permanent address.
    const c = change.values.communication;
    if (expectedVersion === 0) {
      const result = await sql<{ version: number }>`
        insert into candidate_profile (account_id, version,
          perm_line, perm_district_code, perm_subdivision_code, perm_police_station_code,
          perm_post_office, perm_pin_code, perm_railway_station, comm_same_as_perm,
          comm_line, comm_district_code, comm_subdivision_code, comm_police_station_code,
          comm_post_office, comm_pin_code, comm_railway_station)
        values (${accountId}, ${FIRST_VERSION},
          ${p.line}, ${p.districtCode}, ${p.subdivisionCode}, ${p.policeStationCode},
          ${p.postOffice}, ${p.pinCode}, ${p.railwayStation}, ${same},
          ${c?.line ?? null}, ${c?.districtCode ?? null}, ${c?.subdivisionCode ?? null},
          ${c?.policeStationCode ?? null}, ${c?.postOffice ?? null}, ${c?.pinCode ?? null},
          ${c?.railwayStation ?? null})
        on conflict (account_id) do nothing
        returning version`.execute(trx);
      return versionOfResult(result.rows);
    }
    const result = await sql<{ version: number }>`
      update candidate_profile
         set perm_line = ${p.line}, perm_district_code = ${p.districtCode},
             perm_subdivision_code = ${p.subdivisionCode},
             perm_police_station_code = ${p.policeStationCode},
             perm_post_office = ${p.postOffice}, perm_pin_code = ${p.pinCode},
             perm_railway_station = ${p.railwayStation}, comm_same_as_perm = ${same},
             comm_line = ${c?.line ?? null}, comm_district_code = ${c?.districtCode ?? null},
             comm_subdivision_code = ${c?.subdivisionCode ?? null},
             comm_police_station_code = ${c?.policeStationCode ?? null},
             comm_post_office = ${c?.postOffice ?? null}, comm_pin_code = ${c?.pinCode ?? null},
             comm_railway_station = ${c?.railwayStation ?? null},
             version = version + 1, updated_at = now()
       where account_id = ${accountId} and version = ${expectedVersion}
       returning version`.execute(trx);
    return versionOfResult(result.rows);
  }
  if (change.section === 'education') {
    // The list is 1 jsonb parameter.
    const items = JSON.stringify(change.items);
    if (expectedVersion === 0) {
      const result = await sql<{ version: number }>`
        insert into candidate_profile (account_id, version, education)
        values (${accountId}, ${FIRST_VERSION}, ${items}::jsonb)
        on conflict (account_id) do nothing
        returning version`.execute(trx);
      return versionOfResult(result.rows);
    }
    const result = await sql<{ version: number }>`
      update candidate_profile
         set education = ${items}::jsonb, version = version + 1, updated_at = now()
       where account_id = ${accountId} and version = ${expectedVersion}
       returning version`.execute(trx);
    return versionOfResult(result.rows);
  }
  if (change.section === 'languages') {
    const items = JSON.stringify(change.items);
    if (expectedVersion === 0) {
      const result = await sql<{ version: number }>`
        insert into candidate_profile (account_id, version, languages)
        values (${accountId}, ${FIRST_VERSION}, ${items}::jsonb)
        on conflict (account_id) do nothing
        returning version`.execute(trx);
      return versionOfResult(result.rows);
    }
    const result = await sql<{ version: number }>`
      update candidate_profile
         set languages = ${items}::jsonb, version = version + 1, updated_at = now()
       where account_id = ${accountId} and version = ${expectedVersion}
       returning version`.execute(trx);
    return versionOfResult(result.rows);
  }
  // The Aadhaar number: the ciphertext and the key ID, or null for both (no number).
  const bytes = change.value?.bytes ?? null;
  const keyId = change.value?.keyId ?? null;
  if (expectedVersion === 0) {
    const result = await sql<{ version: number }>`
      insert into candidate_profile (account_id, version, aadhaar_ciphertext, aadhaar_key_id)
      values (${accountId}, ${FIRST_VERSION}, ${bytes}, ${keyId})
      on conflict (account_id) do nothing
      returning version`.execute(trx);
    return versionOfResult(result.rows);
  }
  const result = await sql<{ version: number }>`
    update candidate_profile
       set aadhaar_ciphertext = ${bytes}, aadhaar_key_id = ${keyId}, version = version + 1,
           updated_at = now()
     where account_id = ${accountId} and version = ${expectedVersion}
     returning version`.execute(trx);
  return versionOfResult(result.rows);
}
