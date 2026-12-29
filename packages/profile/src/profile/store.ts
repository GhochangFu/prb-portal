// The read and write functions of the profile row and the read function of the masters of a stored
// address. Each statement is a fixed text; each value is a parameter.
import { sql, type Kysely, type RawBuilder, type Transaction } from 'kysely';
import type { AadhaarCipherText } from '../aadhaar/crypto.js';
import type { AddressSection, AddressValues } from '../rules/address.js';
import { WEST_BENGAL_STATE_CODE, type Category, type Community } from '../rules/codes.js';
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
  maritalStatus: string | null;
  husbandName: string | null;
  religion: string | null;
  religionOther: string | null;
  community: string | null;
  /** R1-142: the code of OBC_COMMUNITIES, only with the category OBC. */
  obcCommunity: string | null;
  // R1-93: the state of permanent residence (owner answer Q7 b). null: not stored (a row from
  // before the rule reads the state of its permanent address: lockedStateOf).
  residenceStateCode: string | null;
  aadhaar: AadhaarCipherText | null;
  permanent: AddressValues | null;
  communicationSameAsPermanent: boolean | null;
  communication: AddressValues | null;
  education: EducationItem[];
  languages: LanguageItem[];
}

// A row of the table: the values and the time of the last write (R1-147).
export interface StoredProfileRow extends ProfileRow {
  updatedAt: Date;
}

// active: the row and its parents are active.
export interface MasterView {
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
}

// The master rows of a stored address. For an address in another state, only the state.
export interface AddressMasters {
  state: MasterView;
  district: MasterView | null; // null for an address in another state
  subdivision: MasterView | null; // the subdivision of the police station
  policeStation: MasterView | null;
}

// The 9 columns of an address (the subdivision column is not read: the view takes the subdivision
// of the police station).
interface AddressColumns {
  state_code: string | null;
  line: string | null;
  district_code: string | null;
  district_name: string | null;
  police_station_code: string | null;
  police_station_name: string | null;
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
  marital_status: string | null;
  husband_name: string | null;
  religion: string | null;
  religion_other: string | null;
  community: string | null;
  obc_community: string | null;
  residence_state_code: string | null;
  aadhaar_ciphertext: Buffer | null;
  aadhaar_key_id: string | null;
  comm_same_as_perm: boolean | null;
  education: EducationItem[];
  languages: LanguageItem[];
  updated_at: Date;
  perm_state_code: string | null;
  perm_line: string | null;
  perm_district_code: string | null;
  perm_district_name: string | null;
  perm_police_station_code: string | null;
  perm_police_station_name: string | null;
  perm_post_office: string | null;
  perm_pin_code: string | null;
  perm_railway_station: string | null;
  comm_state_code: string | null;
  comm_line: string | null;
  comm_district_code: string | null;
  comm_district_name: string | null;
  comm_police_station_code: string | null;
  comm_police_station_name: string | null;
  comm_post_office: string | null;
  comm_pin_code: string | null;
  comm_railway_station: string | null;
}

// An address is null when its state column is null. Else the checks of the table make sure that
// the line, the post office, the PIN code and the railway station are set.
function address(columns: AddressColumns): AddressValues | null {
  const {
    state_code: stateCode,
    line,
    post_office: postOffice,
    pin_code: pinCode,
    railway_station: railwayStation,
  } = columns;
  if (
    stateCode === null ||
    line === null ||
    postOffice === null ||
    pinCode === null ||
    railwayStation === null
  ) {
    return null;
  }
  return {
    stateCode,
    line,
    districtCode: columns.district_code,
    districtName: columns.district_name,
    policeStationCode: columns.police_station_code,
    policeStationName: columns.police_station_name,
    postOffice,
    pinCode,
    railwayStation,
  };
}

// An education item as the jsonb column holds it: a row that was written before R1-61 has no
// marks key and no grade key.
type StoredEducationItem = Omit<EducationItem, 'marks' | 'grade'> &
  Partial<Pick<EducationItem, 'marks' | 'grade'>>;

// The items in the 6-key form (planner decision P5): a missing marks or grade key is null. The
// items are made again, so the order of the keys is the same for each item.
export function sixKeyEducation(items: readonly StoredEducationItem[]): EducationItem[] {
  return items.map((item) => ({
    level: item.level,
    board: item.board,
    year: item.year,
    rollNumber: item.rollNumber,
    marks: item.marks ?? null,
    grade: item.grade ?? null,
  }));
}

// The profile row of the account, or undefined when the account has no profile row.
export async function readProfileRow(
  db: Kysely<unknown> | Transaction<unknown>,
  accountId: string,
): Promise<StoredProfileRow | undefined> {
  const result = await sql<DbProfileRow>`
    select account_id, version, father_name, mother_name, gender, category,
           marital_status, husband_name, religion, religion_other, community,
           obc_community, residence_state_code, aadhaar_ciphertext, aadhaar_key_id, comm_same_as_perm, education, languages,
           updated_at, perm_state_code, perm_line, perm_district_code, perm_district_name,
           perm_police_station_code, perm_police_station_name, perm_post_office, perm_pin_code,
           perm_railway_station,
           comm_state_code, comm_line, comm_district_code, comm_district_name,
           comm_police_station_code, comm_police_station_name, comm_post_office, comm_pin_code,
           comm_railway_station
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
    maritalStatus: row.marital_status,
    husbandName: row.husband_name,
    religion: row.religion,
    religionOther: row.religion_other,
    community: row.community,
    obcCommunity: row.obc_community,
    residenceStateCode: row.residence_state_code,
    aadhaar:
      row.aadhaar_ciphertext === null || row.aadhaar_key_id === null
        ? null
        : { keyId: row.aadhaar_key_id, bytes: row.aadhaar_ciphertext },
    permanent: address({
      state_code: row.perm_state_code,
      line: row.perm_line,
      district_code: row.perm_district_code,
      district_name: row.perm_district_name,
      police_station_code: row.perm_police_station_code,
      police_station_name: row.perm_police_station_name,
      post_office: row.perm_post_office,
      pin_code: row.perm_pin_code,
      railway_station: row.perm_railway_station,
    }),
    communicationSameAsPermanent: row.comm_same_as_perm,
    communication: address({
      state_code: row.comm_state_code,
      line: row.comm_line,
      district_code: row.comm_district_code,
      district_name: row.comm_district_name,
      police_station_code: row.comm_police_station_code,
      police_station_name: row.comm_police_station_name,
      post_office: row.comm_post_office,
      pin_code: row.comm_pin_code,
      railway_station: row.comm_railway_station,
    }),
    education: sixKeyEducation(row.education),
    languages: row.languages,
    updatedAt: row.updated_at,
  };
}

interface DbAddressMasters {
  st_code: string;
  st_name_en: string;
  st_name_bn: string;
  st_active: boolean;
  d_code: string | null;
  d_name_en: string | null;
  d_name_bn: string | null;
  d_active: boolean | null;
  s_code: string | null;
  s_name_en: string | null;
  s_name_bn: string | null;
  s_active: boolean | null;
  p_code: string | null;
  p_name_en: string | null;
  p_name_bn: string | null;
  p_active: boolean | null;
}

// A master row of a left join, or null when the join found no row.
function masterView(
  code: string | null,
  nameEn: string | null,
  nameBn: string | null,
  active: boolean | null,
): MasterView | null {
  if (code === null || nameEn === null || nameBn === null || active === null) return null;
  return { code, nameEn, nameBn, active };
}

// R1-93: the master row of a stored state of residence, also when it is not active. The foreign key
// of the column makes sure that the row is there; a missing row is an error.
export async function readStateMaster(db: Kysely<unknown>, stateCode: string): Promise<MasterView> {
  const result = await sql<{ code: string; name_en: string; name_bn: string; active: boolean }>`
    select code, name_en, name_bn, active from state where code = ${stateCode}`.execute(db);
  const row = result.rows[0];
  if (row === undefined) throw new Error('state_master_missing');
  return { code: row.code, nameEn: row.name_en, nameBn: row.name_bn, active: row.active };
}

/**
 * R1-93 (owner answer Q7 b): the master row of the locked state of permanent residence (the stored
 * state, else the state of the permanent address), or null. permanentMasters: the masters of the
 * permanent address of the same row, when read (their state row is used when it is the same).
 * Each read of the profile view gives this value to buildProfileView (item gate finding: the
 * helpdesk view and the candidate view of 1 row are the same).
 */
export async function readResidenceState(
  db: Kysely<unknown>,
  row: ProfileRow | undefined,
  permanentMasters: AddressMasters | null,
): Promise<MasterView | null> {
  const locked = row?.residenceStateCode ?? row?.permanent?.stateCode ?? null;
  if (locked === null) return null;
  return permanentMasters?.state.code === locked
    ? permanentMasters.state
    : readStateMaster(db, locked);
}

// The master rows of a stored address, also when a row is not active: the state and, for West
// Bengal, the police station, its subdivision and the district of the subdivision. The foreign
// keys of the table make sure that the rows are there and are linked; a missing row is an error.
export async function readAddressMasters(
  db: Kysely<unknown>,
  values: AddressValues,
): Promise<AddressMasters> {
  const result = await sql<DbAddressMasters>`
    select st.code as st_code, st.name_en as st_name_en, st.name_bn as st_name_bn,
           st.active as st_active,
           d.code as d_code, d.name_en as d_name_en, d.name_bn as d_name_bn,
           d.active as d_active,
           s.code as s_code, s.name_en as s_name_en, s.name_bn as s_name_bn,
           s.active and d.active as s_active,
           p.code as p_code, p.name_en as p_name_en, p.name_bn as p_name_bn,
           p.active and s.active and d.active as p_active
      from state st
      left join police_station p on p.code = ${values.policeStationCode}
      left join subdivision s on s.code = p.subdivision_code
      left join district d on d.code = s.district_code
     where st.code = ${values.stateCode}`.execute(db);
  const row = result.rows[0];
  if (row === undefined) throw new Error('address_masters_missing');
  const district = masterView(row.d_code, row.d_name_en, row.d_name_bn, row.d_active);
  const subdivision = masterView(row.s_code, row.s_name_en, row.s_name_bn, row.s_active);
  const policeStation = masterView(row.p_code, row.p_name_en, row.p_name_bn, row.p_active);
  if (
    values.stateCode === WEST_BENGAL_STATE_CODE &&
    (district === null || subdivision === null || policeStation === null)
  ) {
    throw new Error('address_masters_missing');
  }
  return {
    state: {
      code: row.st_code,
      nameEn: row.st_name_en,
      nameBn: row.st_name_bn,
      active: row.st_active,
    },
    district,
    subdivision,
    policeStation,
  };
}

// The change of 1 section of the profile, with the values after the field rules.
export type SectionChange =
  | {
      section: 'personal';
      values: PersonalValues;
      // R1-93: the state of permanent residence that the save stores (only when the row has no
      // locked state). Absent: the column does not change.
      residenceStateCode?: string;
    }
  | {
      section: 'address';
      values: AddressSection;
      // R1-93: the category and the community that the save of an address in another state sets
      // in the same write (categoryAfterAddress). Absent: the 2 columns do not change.
      personal?: { category: Category; community: Community | null };
    }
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
// change won). Call it in withAudit: the audit trigger records the row change. now: the time of the
// service clock, the clock of the application drafts, so that the 2 times can be compared (R1-147).
export async function writeSection(
  trx: Transaction<unknown>,
  accountId: string,
  expectedVersion: number,
  change: SectionChange,
  now: Date,
): Promise<number | undefined> {
  if (change.section === 'personal') {
    const {
      fatherName,
      motherName,
      gender,
      category,
      maritalStatus,
      husbandName,
      religion,
      religionOther,
      community,
      obcCommunity,
    } = change.values;
    const residence = change.residenceStateCode ?? null;
    if (expectedVersion === 0) {
      const result = await sql<{ version: number }>`
        insert into candidate_profile (account_id, version, created_at, updated_at, father_name, mother_name, gender,
                                       category, marital_status, husband_name, religion,
                                       religion_other, community, obc_community,
                                       residence_state_code)
        values (${accountId}, ${FIRST_VERSION}, ${now}, ${now}, ${fatherName}, ${motherName}, ${gender},
                ${category}, ${maritalStatus}, ${husbandName}, ${religion}, ${religionOther},
                ${community}, ${obcCommunity}, ${residence})
        on conflict (account_id) do nothing
        returning version`.execute(trx);
      return versionOfResult(result.rows);
    }
    const result = await sql<{ version: number }>`
      update candidate_profile
         set father_name = ${fatherName}, mother_name = ${motherName}, gender = ${gender},
             category = ${category}, marital_status = ${maritalStatus},
             husband_name = ${husbandName}, religion = ${religion},
             religion_other = ${religionOther}, community = ${community},
             obc_community = ${obcCommunity},
             residence_state_code = coalesce(residence_state_code, ${residence}),
             version = version + 1, updated_at = ${now}
       where account_id = ${accountId} and version = ${expectedVersion}
       returning version`.execute(trx);
    return versionOfResult(result.rows);
  }
  if (change.section === 'address') {
    const { permanent: p, communicationSameAsPermanent: same } = change.values;
    // The address for communication is null when it is the same as the permanent address.
    const c = change.values.communication;
    // R1-93: a first save (no row) has no category, so it never has this part.
    const fix = change.personal;
    // The subdivision is not a value of the body: the server takes the subdivision of the police
    // station (planner decision P19). For an address in another state the police station code is
    // null, so the subdivision is null.
    if (expectedVersion === 0) {
      const result = await sql<{ version: number }>`
        insert into candidate_profile (account_id, version, created_at, updated_at, residence_state_code,
          perm_state_code, perm_line, perm_district_code, perm_district_name,
          perm_subdivision_code, perm_police_station_code, perm_police_station_name,
          perm_post_office, perm_pin_code, perm_railway_station, comm_same_as_perm,
          comm_state_code, comm_line, comm_district_code, comm_district_name,
          comm_subdivision_code, comm_police_station_code, comm_police_station_name,
          comm_post_office, comm_pin_code, comm_railway_station)
        values (${accountId}, ${FIRST_VERSION}, ${now}, ${now}, ${p.stateCode},
          ${p.stateCode}, ${p.line}, ${p.districtCode}, ${p.districtName},
          (select ps.subdivision_code from police_station ps where ps.code = ${p.policeStationCode}),
          ${p.policeStationCode}, ${p.policeStationName},
          ${p.postOffice}, ${p.pinCode}, ${p.railwayStation}, ${same},
          ${c?.stateCode ?? null}, ${c?.line ?? null}, ${c?.districtCode ?? null},
          ${c?.districtName ?? null},
          (select ps.subdivision_code from police_station ps
            where ps.code = ${c?.policeStationCode ?? null}),
          ${c?.policeStationCode ?? null}, ${c?.policeStationName ?? null},
          ${c?.postOffice ?? null}, ${c?.pinCode ?? null}, ${c?.railwayStation ?? null})
        on conflict (account_id) do nothing
        returning version`.execute(trx);
      return versionOfResult(result.rows);
    }
    const result = await sql<{ version: number }>`
      update candidate_profile
         set residence_state_code = coalesce(residence_state_code, ${p.stateCode}),
             perm_state_code = ${p.stateCode}, perm_line = ${p.line},
             perm_district_code = ${p.districtCode}, perm_district_name = ${p.districtName},
             perm_subdivision_code = (select ps.subdivision_code from police_station ps
                                       where ps.code = ${p.policeStationCode}),
             perm_police_station_code = ${p.policeStationCode},
             perm_police_station_name = ${p.policeStationName},
             perm_post_office = ${p.postOffice}, perm_pin_code = ${p.pinCode},
             perm_railway_station = ${p.railwayStation}, comm_same_as_perm = ${same},
             comm_state_code = ${c?.stateCode ?? null}, comm_line = ${c?.line ?? null},
             comm_district_code = ${c?.districtCode ?? null},
             comm_district_name = ${c?.districtName ?? null},
             comm_subdivision_code = (select ps.subdivision_code from police_station ps
                                       where ps.code = ${c?.policeStationCode ?? null}),
             comm_police_station_code = ${c?.policeStationCode ?? null},
             comm_police_station_name = ${c?.policeStationName ?? null},
             comm_post_office = ${c?.postOffice ?? null}, comm_pin_code = ${c?.pinCode ?? null},
             comm_railway_station = ${c?.railwayStation ?? null},
             category = ${fix === undefined ? sql`category` : fix.category},
             community = ${fix === undefined ? sql`community` : fix.community},
             obc_community = ${fix === undefined ? sql`obc_community` : null},
             version = version + 1, updated_at = ${now}
       where account_id = ${accountId} and version = ${expectedVersion}
       returning version`.execute(trx);
    return versionOfResult(result.rows);
  }
  if (change.section === 'education') {
    // The list is 1 jsonb parameter.
    const items = JSON.stringify(change.items);
    if (expectedVersion === 0) {
      const result = await sql<{ version: number }>`
        insert into candidate_profile (account_id, version, created_at, updated_at, education)
        values (${accountId}, ${FIRST_VERSION}, ${now}, ${now}, ${items}::jsonb)
        on conflict (account_id) do nothing
        returning version`.execute(trx);
      return versionOfResult(result.rows);
    }
    const result = await sql<{ version: number }>`
      update candidate_profile
         set education = ${items}::jsonb, version = version + 1, updated_at = ${now}
       where account_id = ${accountId} and version = ${expectedVersion}
       returning version`.execute(trx);
    return versionOfResult(result.rows);
  }
  if (change.section === 'languages') {
    const items = JSON.stringify(change.items);
    if (expectedVersion === 0) {
      const result = await sql<{ version: number }>`
        insert into candidate_profile (account_id, version, created_at, updated_at, languages)
        values (${accountId}, ${FIRST_VERSION}, ${now}, ${now}, ${items}::jsonb)
        on conflict (account_id) do nothing
        returning version`.execute(trx);
      return versionOfResult(result.rows);
    }
    const result = await sql<{ version: number }>`
      update candidate_profile
         set languages = ${items}::jsonb, version = version + 1, updated_at = ${now}
       where account_id = ${accountId} and version = ${expectedVersion}
       returning version`.execute(trx);
    return versionOfResult(result.rows);
  }
  // The Aadhaar number: the ciphertext and the key ID, or null for both (no number).
  const bytes = change.value?.bytes ?? null;
  const keyId = change.value?.keyId ?? null;
  if (expectedVersion === 0) {
    const result = await sql<{ version: number }>`
      insert into candidate_profile (account_id, version, created_at, updated_at, aadhaar_ciphertext, aadhaar_key_id)
      values (${accountId}, ${FIRST_VERSION}, ${now}, ${now}, ${bytes}, ${keyId})
      on conflict (account_id) do nothing
      returning version`.execute(trx);
    return versionOfResult(result.rows);
  }
  const result = await sql<{ version: number }>`
    update candidate_profile
       set aadhaar_ciphertext = ${bytes}, aadhaar_key_id = ${keyId}, version = version + 1,
           updated_at = ${now}
     where account_id = ${accountId} and version = ${expectedVersion}
     returning version`.execute(trx);
  return versionOfResult(result.rows);
}

// The names of the parents of an account (null: not saved).
export interface ParentNames {
  fatherName: string | null;
  motherName: string | null;
}

interface ParentNamesRow {
  account_id: string;
  father_name: string | null;
  mother_name: string | null;
}

// The statement of readParentNames (a test reads its plan with EXPLAIN): the father's name and the
// mother's name of each account of the list that has one of them.
export function parentNamesStatement(accountIds: readonly string[]): RawBuilder<ParentNamesRow> {
  return sql<ParentNamesRow>`
    select account_id::text as account_id, father_name, mother_name
      from candidate_profile
     where account_id = any(${accountIds}::uuid[])
       and (father_name is not null or mother_name is not null)`;
}

// The names of the parents of each account of the list that has a father's name or a mother's
// name (the duplicate check of R1-08). The key is the account ID. An empty list gives an empty map
// with no statement.
export async function readParentNames(
  db: Kysely<unknown> | Transaction<unknown>,
  accountIds: readonly string[],
): Promise<Map<string, ParentNames>> {
  if (accountIds.length === 0) return new Map();
  const result = await parentNamesStatement(accountIds).execute(db);
  return new Map(
    result.rows.map((row) => [
      row.account_id,
      { fatherName: row.father_name, motherName: row.mother_name },
    ]),
  );
}
