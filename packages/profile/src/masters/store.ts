// The read functions of the masters (district, subdivision, police station), the master checks of
// an address and the shared lock of an address save. Each statement is a fixed text; each value is
// a parameter.
import { sql, type Kysely, type Transaction } from 'kysely';
import type { AddressValues } from '../rules/address.js';
import type { FieldCode, FieldError } from '../rules/codes.js';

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

export async function listDistricts(db: Kysely<unknown>): Promise<MasterItem[]> {
  const result = await sql<{ code: string; name_en: string; name_bn: string }>`
    select code, name_en, name_bn from district where active order by name_en, code`.execute(db);
  return result.rows.map((row) => ({ code: row.code, nameEn: row.name_en, nameBn: row.name_bn }));
}

// undefined: the district is not there, or it is not active.
export async function listSubdivisions(
  db: Kysely<unknown>,
  districtCode: string,
): Promise<MasterItem[] | undefined> {
  const result = await sql<ChildRow>`
    select s.code, s.name_en, s.name_bn
      from district d
      left join subdivision s on s.district_code = d.code and s.active
     where d.code = ${districtCode} and d.active
     order by s.name_en, s.code`.execute(db);
  return children(result.rows);
}

// undefined: the subdivision is not there, or it or its district is not active.
export async function listPoliceStations(
  db: Kysely<unknown>,
  subdivisionCode: string,
): Promise<MasterItem[] | undefined> {
  const result = await sql<ChildRow>`
    select p.code, p.name_en, p.name_bn
      from subdivision s
      join district d on d.code = s.district_code and d.active
      left join police_station p on p.subdivision_code = s.code and p.active
     where s.code = ${subdivisionCode} and s.active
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

// The 3 codes of 1 address in the master tables. A null column: no row with the code. The active
// columns are true only when the row and its parents are active.
interface DbAddressCheck {
  d_active: boolean | null;
  s_district_code: string | null;
  s_active: boolean | null;
  p_subdivision_code: string | null;
  p_active: boolean | null;
}

// The code of 1 master: master_unknown when there is no row, master_mismatch when the parent of
// the row is not the parent code of the body, master_inactive when the row or a parent is not
// active. Else undefined.
function masterCode(
  active: boolean | null,
  parent?: { stored: string | null; given: string },
): FieldCode | undefined {
  if (active === null) return 'master_unknown';
  if (parent !== undefined && parent.stored !== parent.given) return 'master_mismatch';
  return active ? undefined : 'master_inactive';
}

// The errors of the 3 codes of 1 address, in the order district, subdivision, police station. For
// each code: not in the table: master_unknown; else (subdivision, police station) the parent
// column is not the code of the body: master_mismatch; else the row or one of its parents is
// inactive: master_inactive.
export async function checkAddressMasters(
  db: Kysely<unknown> | Transaction<unknown>,
  prefix: 'permanent' | 'communication',
  address: AddressValues,
): Promise<FieldError[]> {
  const result = await sql<DbAddressCheck>`
    select d.active as d_active,
           s.district_code as s_district_code,
           s.active and sd.active as s_active,
           p.subdivision_code as p_subdivision_code,
           p.active and ps.active and psd.active as p_active
      from (select 1) as one
      left join district d on d.code = ${address.districtCode}
      left join subdivision s on s.code = ${address.subdivisionCode}
      left join district sd on sd.code = s.district_code
      left join police_station p on p.code = ${address.policeStationCode}
      left join subdivision ps on ps.code = p.subdivision_code
      left join district psd on psd.code = ps.district_code`.execute(db);
  const row = result.rows[0];
  if (row === undefined) throw new Error('address_check_failed');
  const checks: [string, FieldCode | undefined][] = [
    ['districtCode', masterCode(row.d_active)],
    [
      'subdivisionCode',
      masterCode(row.s_active, { stored: row.s_district_code, given: address.districtCode }),
    ],
    [
      'policeStationCode',
      masterCode(row.p_active, {
        stored: row.p_subdivision_code,
        given: address.subdivisionCode,
      }),
    ],
  ];
  const fields: FieldError[] = [];
  for (const [key, code] of checks) {
    if (code !== undefined) fields.push({ path: `${prefix}.${key}`, code });
  }
  return fields;
}
