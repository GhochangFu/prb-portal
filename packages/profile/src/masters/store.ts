// The read functions of the masters (state, district, subdivision, police station), the master
// checks of an address and the shared lock of an address save. Each statement is a fixed text;
// each value is a parameter.
import { sql, type Kysely, type Transaction } from 'kysely';
import type { AddressValues } from '../rules/address.js';
import { WEST_BENGAL_STATE_CODE, type FieldCode, type FieldError } from '../rules/codes.js';

// The advisory lock of the masters (planner decision P11). The loader takes it exclusive, an
// address save takes it shared. Each takes it before each other lock of its transaction. The
// keys in use: 7262 the migration runner, 7263 the audit jobs, 7264 the summary, (7265, 1) the
// staff accounts (R1-07). Thus the masters use (7266, 1).
export const MASTERS_LOCK = [7266, 1] as const;

export interface MasterItem {
  code: string;
  nameEn: string;
  nameBn: string;
}

interface ChildRow {
  code: string | null;
  name_en: string | null;
  name_bn: string | null;
}

// The rows of a left join from the parent: no row is no active parent; 1 row with code null is an
// active parent without an active child.
function children(rows: readonly ChildRow[]): MasterItem[] | undefined {
  if (rows.length === 0) return undefined;
  const items: MasterItem[] = [];
  for (const row of rows) {
    if (row.code === null || row.name_en === null || row.name_bn === null) continue;
    items.push({ code: row.code, nameEn: row.name_en, nameBn: row.name_bn });
  }
  return items;
}

// The active states, order by name_en, code.
export async function listStates(db: Kysely<unknown>): Promise<MasterItem[]> {
  const result = await sql<{ code: string; name_en: string; name_bn: string }>`
    select code, name_en, name_bn from state where active order by name_en, code`.execute(db);
  return result.rows.map((row) => ({ code: row.code, nameEn: row.name_en, nameBn: row.name_bn }));
}

export async function listDistricts(db: Kysely<unknown>): Promise<MasterItem[]> {
  const result = await sql<{ code: string; name_en: string; name_bn: string }>`
    select code, name_en, name_bn from district where active order by name_en, code`.execute(db);
  return result.rows.map((row) => ({ code: row.code, nameEn: row.name_en, nameBn: row.name_bn }));
}

// R1-87 planner decision P4: each district and each subdivision of the masters, active or not
// (lead decision L3: a code that is not active is a known code), ordered by code.
export interface AreaMasters {
  districts: MasterItem[];
  subdivisions: MasterItem[];
}

// 2 fixed statements with no parameter. `db`: prb_central as prb_app or as the migration login.
export async function listAreaMasters(db: Kysely<unknown>): Promise<AreaMasters> {
  const districts = await sql<{ code: string; name_en: string; name_bn: string }>`
    select code, name_en, name_bn from district order by code collate "C"`.execute(db);
  const subdivisions = await sql<{ code: string; name_en: string; name_bn: string }>`
    select code, name_en, name_bn from subdivision order by code collate "C"`.execute(db);
  const item = (row: { code: string; name_en: string; name_bn: string }): MasterItem => ({
    code: row.code,
    nameEn: row.name_en,
    nameBn: row.name_bn,
  });
  return { districts: districts.rows.map(item), subdivisions: subdivisions.rows.map(item) };
}

// The active police stations of the active subdivisions of the district, order by name_en, code.
// undefined: the district is not there, or it is not active.
export async function listPoliceStationsOfDistrict(
  db: Kysely<unknown>,
  districtCode: string,
): Promise<MasterItem[] | undefined> {
  const result = await sql<ChildRow>`
    select p.code, p.name_en, p.name_bn
      from district d
      left join (subdivision s join police_station p on p.subdivision_code = s.code and p.active)
        on s.district_code = d.code and s.active
     where d.code = ${districtCode} and d.active
     order by p.name_en, p.code`.execute(db);
  return children(result.rows);
}

// Takes the advisory lock of the masters in the shared form, until the end of the transaction
// (planner decision P11). Call it as the first statement of the transaction of an address save:
// then a master load waits for the save, or the save waits for the load and sees its rows.
export async function lockMastersShared(trx: Transaction<unknown>): Promise<void> {
  await sql`select pg_catalog.pg_advisory_xact_lock_shared(${MASTERS_LOCK[0]}, ${MASTERS_LOCK[1]})`.execute(
    trx,
  );
}

// Takes the advisory lock of the masters in the exclusive form, until the end of the transaction.
// Call it before each other lock of the transaction. It sets no time limit: the loader waits.
export async function lockMastersExclusive(trx: Transaction<unknown>): Promise<void> {
  await sql`select pg_catalog.pg_advisory_xact_lock(${MASTERS_LOCK[0]}, ${MASTERS_LOCK[1]})`.execute(
    trx,
  );
}

// The state, the district and the police station of 1 address in the master tables. A null
// column: no row with the code. p_active is true only when the police station, its subdivision
// and the district of the subdivision are active.
interface DbAddressCheck {
  st_active: boolean | null;
  d_active: boolean | null;
  p_code: string | null;
  p_district_code: string | null;
  p_active: boolean | null;
}

// master_unknown when there is no row, master_inactive when the row is not active. Else undefined.
function masterCode(active: boolean | null): FieldCode | undefined {
  if (active === null) return 'master_unknown';
  return active ? undefined : 'master_inactive';
}

// R1-93 (owner answer Q7 b): the error of the state of residence of the personal details at the
// path: master_unknown when the state is not in the table, master_inactive when it is not active.
export async function checkStateMaster(
  db: Kysely<unknown> | Transaction<unknown>,
  path: string,
  stateCode: string,
): Promise<FieldError[]> {
  const result = await sql<{ st_active: boolean | null }>`
    select st.active as st_active
      from (select 1) as one
      left join state st on st.code = ${stateCode}`.execute(db);
  const row = result.rows[0];
  if (row === undefined) throw new Error('state_check_failed');
  const code = masterCode(row.st_active);
  return code === undefined ? [] : [{ path, code }];
}

// The errors of the master codes of 1 address (planner decision P22), in the order state,
// district, police station. The state: not in the table: master_unknown; not active:
// master_inactive. An address in another state has no other check. For West Bengal: the district
// in the same way; the police station: not in the table: master_unknown; else its district (the
// district of its subdivision) is not the district of the body: master_mismatch; else the police
// station, its subdivision or that district is not active: master_inactive.
export async function checkAddressMasters(
  db: Kysely<unknown> | Transaction<unknown>,
  prefix: 'permanent' | 'communication',
  address: AddressValues,
): Promise<FieldError[]> {
  const result = await sql<DbAddressCheck>`
    select st.active as st_active,
           d.active as d_active,
           p.code as p_code,
           ps.district_code as p_district_code,
           p.active and ps.active and pd.active as p_active
      from (select 1) as one
      left join state st on st.code = ${address.stateCode}
      left join district d on d.code = ${address.districtCode}
      left join police_station p on p.code = ${address.policeStationCode}
      left join subdivision ps on ps.code = p.subdivision_code
      left join district pd on pd.code = ps.district_code`.execute(db);
  const row = result.rows[0];
  if (row === undefined) throw new Error('address_check_failed');
  const fields: FieldError[] = [];
  const state = masterCode(row.st_active);
  if (state !== undefined) fields.push({ path: `${prefix}.stateCode`, code: state });
  if (address.stateCode !== WEST_BENGAL_STATE_CODE) return fields;
  const district = masterCode(row.d_active);
  if (district !== undefined) fields.push({ path: `${prefix}.districtCode`, code: district });
  let policeStation: FieldCode | undefined;
  if (row.p_code === null) policeStation = 'master_unknown';
  else if (row.p_district_code !== address.districtCode) policeStation = 'master_mismatch';
  else if (row.p_active !== true) policeStation = 'master_inactive';
  if (policeStation !== undefined) {
    fields.push({ path: `${prefix}.policeStationCode`, code: policeStation });
  }
  return fields;
}
