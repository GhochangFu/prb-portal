// The read functions of the master data for the console (R1-107): a page of a list, and 1 row with
// the numbers of the rows and of the profiles that use it. No lock. Each statement is a fixed
// text; each value is a parameter.
import { sql, type Kysely, type RawBuilder, type Transaction } from 'kysely';
import type { MasterList, MasterRef, MasterRow } from './lists.js';
import { tableOfList } from './lists.js';
import { breaksWestBengalRule, masterCodePatternOf } from './rows.js';

type Db = Kysely<unknown> | Transaction<unknown>;

export interface MasterListQuery {
  q: string | null; // 1 to 100 code points, or null
  parent: string | null; // only for subdivisions and police-stations
  active: boolean | null;
  after: string | null; // the last code of the page before
  limit: number; // 1 to 100
}

export interface MasterPage {
  items: MasterRow[];
  total: number; // with the filters, without after
  more: boolean;
}

export interface MasterCount {
  total: number;
  active: number;
}

export interface MasterDetail {
  row: MasterRow;
  parentInactive: boolean; // the parent, or the parent of the parent, is not active
  profiles: number | null; // null: a commissionerate has no column in a profile
  residents: number | null; // a state only
  subdivisions: MasterCount | null; // a district only
  policeStations: MasterCount | null; // a district, a subdivision, a commissionerate
  inactiveBlock: 'master_wb_required' | 'master_in_use' | null;
}

interface DbRow {
  code: string;
  name_en: string;
  name_bn: string;
  active: boolean;
  version: string;
  parent: string | null;
  parent_name: string | null;
  parent_inactive: boolean;
  district: string | null;
  district_name: string | null;
  unit: string | null;
  unit_name: string | null;
}

// The rows of 1 table with the same columns for each table. The version is a text: a Date of
// JavaScript has no microseconds (planner decision P6).
function rowsOf(list: MasterList): RawBuilder<DbRow> {
  switch (list) {
    case 'states':
      return sql<DbRow>`
        select code, name_en, name_bn, active,
               to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as version,
               null::text as parent, null::text as parent_name, false as parent_inactive,
               null::text as district, null::text as district_name,
               null::text as unit, null::text as unit_name
          from state`;
    case 'commissionerates':
      return sql<DbRow>`
        select code, name_en, name_bn, active,
               to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as version,
               null::text as parent, null::text as parent_name, false as parent_inactive,
               null::text as district, null::text as district_name,
               null::text as unit, null::text as unit_name
          from commissionerate`;
    case 'districts':
      return sql<DbRow>`
        select code, name_en, name_bn, active,
               to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as version,
               null::text as parent, null::text as parent_name, false as parent_inactive,
               null::text as district, null::text as district_name,
               null::text as unit, null::text as unit_name
          from district`;
    case 'subdivisions':
      return sql<DbRow>`
        select s.code, s.name_en, s.name_bn, s.active,
               to_char(s.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as version,
               d.code as parent, d.name_en as parent_name, not d.active as parent_inactive,
               null::text as district, null::text as district_name,
               null::text as unit, null::text as unit_name
          from subdivision s
          join district d on d.code = s.district_code`;
    case 'police-stations':
      return sql<DbRow>`
        select p.code, p.name_en, p.name_bn, p.active,
               to_char(p.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as version,
               s.code as parent, s.name_en as parent_name,
               not (s.active and d.active) as parent_inactive,
               d.code as district, d.name_en as district_name,
               c.code as unit, c.name_en as unit_name
          from police_station p
          join subdivision s on s.code = p.subdivision_code
          join district d on d.code = s.district_code
          left join commissionerate c on c.code = p.commissionerate_code`;
  }
}

function refOf(code: string | null, nameEn: string | null): MasterRef | null {
  return code === null || nameEn === null ? null : { code, nameEn };
}

function rowOf(list: MasterList, row: DbRow): MasterRow {
  return {
    list,
    code: row.code,
    nameEn: row.name_en,
    nameBn: row.name_bn,
    active: row.active,
    version: row.version,
    parent: refOf(row.parent, row.parent_name),
    district: refOf(row.district, row.district_name),
    commissionerate: refOf(row.unit, row.unit_name),
  };
}

// The search has no "like" (planner decision P9): each character of q is normal text.
function filtersOf(query: MasterListQuery): RawBuilder<unknown> {
  const q = query.q === null ? null : query.q.normalize('NFC');
  return sql`(${q}::text is null
        or strpos(lower(m.code), lower(${q}::text)) > 0
        or strpos(lower(m.name_en), lower(${q}::text)) > 0
        or strpos(lower(m.name_bn), lower(${q}::text)) > 0)
      and (${query.active}::boolean is null or m.active = ${query.active}::boolean)
      and (${query.parent}::text is null or m.parent = ${query.parent}::text)`;
}

// 1 page of a list, active and inactive rows, by code (byte order).
export async function listMasterRows(
  db: Db,
  list: MasterList,
  query: MasterListQuery,
): Promise<MasterPage> {
  const rows = rowsOf(list);
  const filters = filtersOf(query);
  const page = await sql<DbRow>`
    select m.* from (${rows}) m
     where ${filters}
       and (${query.after}::text is null or m.code > ${query.after}::text collate "C")
     order by m.code collate "C"
     limit ${query.limit + 1}`.execute(db);
  const count = await sql<{ total: number }>`
    select count(*)::int as total from (${rows}) m where ${filters}`.execute(db);
  return {
    items: page.rows.slice(0, query.limit).map((row) => rowOf(list, row)),
    total: count.rows[0]?.total ?? 0,
    more: page.rows.length > query.limit,
  };
}

async function readDbRow(db: Db, list: MasterList, code: string): Promise<DbRow | undefined> {
  // A code with a wrong form is never in a table, and it can have U+0000: PostgreSQL refuses it.
  if (!masterCodePatternOf(tableOfList(list)).test(code)) return undefined;
  const result = await sql<DbRow>`
    select m.* from (${rowsOf(list)}) m where m.code = ${code}`.execute(db);
  return result.rows[0];
}

// 1 row of a list. undefined: no row with the code.
export async function readMasterRow(
  db: Db,
  list: MasterList,
  code: string,
): Promise<MasterRow | undefined> {
  const row = await readDbRow(db, list, code);
  return row === undefined ? undefined : rowOf(list, row);
}

async function countSubdivisions(db: Db, districtCode: string): Promise<MasterCount> {
  const result = await sql<MasterCount>`
    select count(*)::int as total, (count(*) filter (where active))::int as active
      from subdivision where district_code = ${districtCode}`.execute(db);
  return result.rows[0] ?? { total: 0, active: 0 };
}

// The police stations below a district or a subdivision, or of a commissionerate. null: the list
// has no police stations below it.
export async function countPoliceStations(
  db: Db,
  list: MasterList,
  code: string,
): Promise<MasterCount | null> {
  const count = (result: { rows: MasterCount[] }) => result.rows[0] ?? { total: 0, active: 0 };
  switch (list) {
    case 'districts':
      return count(
        await sql<MasterCount>`
          select count(*)::int as total, (count(*) filter (where p.active))::int as active
            from police_station p
            join subdivision s on s.code = p.subdivision_code
           where s.district_code = ${code}`.execute(db),
      );
    case 'subdivisions':
      return count(
        await sql<MasterCount>`
          select count(*)::int as total, (count(*) filter (where active))::int as active
            from police_station where subdivision_code = ${code}`.execute(db),
      );
    case 'commissionerates':
      return count(
        await sql<MasterCount>`
          select count(*)::int as total, (count(*) filter (where active))::int as active
            from police_station where commissionerate_code = ${code}`.execute(db),
      );
    case 'states':
    case 'police-stations':
      return null;
  }
}

// The number of profiles that name the code. A profile that names it in 2 columns counts 1 time.
// Only a count goes out, never a row of a profile.
async function countProfiles(db: Db, list: MasterList, code: string): Promise<number | null> {
  const count = (result: { rows: { n: number }[] }) => result.rows[0]?.n ?? 0;
  switch (list) {
    case 'states':
      return count(
        await sql<{ n: number }>`
          select count(*)::int as n from candidate_profile
           where perm_state_code = ${code} or comm_state_code = ${code}
              or residence_state_code = ${code}`.execute(db),
      );
    case 'districts':
      return count(
        await sql<{ n: number }>`
          select count(*)::int as n from candidate_profile
           where perm_district_code = ${code} or comm_district_code = ${code}`.execute(db),
      );
    case 'subdivisions':
      return count(
        await sql<{ n: number }>`
          select count(*)::int as n from candidate_profile
           where perm_subdivision_code = ${code} or comm_subdivision_code = ${code}`.execute(db),
      );
    case 'police-stations':
      return count(
        await sql<{ n: number }>`
          select count(*)::int as n from candidate_profile
           where perm_police_station_code = ${code}
              or comm_police_station_code = ${code}`.execute(db),
      );
    case 'commissionerates':
      return null;
  }
}

// The number of profiles whose locked state of residence it is: the stored state, or the state of
// the permanent address for a profile from before R1-93.
async function countResidents(db: Db, stateCode: string): Promise<number> {
  const result = await sql<{ n: number }>`
    select count(*)::int as n from candidate_profile
     where coalesce(residence_state_code, perm_state_code) = ${stateCode}`.execute(db);
  return result.rows[0]?.n ?? 0;
}

// Why a row cannot become inactive now, or null. policeStations: the count for the row.
export function inactiveBlockOf(
  list: MasterList,
  code: string,
  policeStations: MasterCount | null,
): 'master_wb_required' | 'master_in_use' | null {
  if (list === 'states' && breaksWestBengalRule(code, false)) return 'master_wb_required';
  // An inactive police station also counts: the loader refuses it too.
  if (list === 'commissionerates' && (policeStations?.total ?? 0) > 0) return 'master_in_use';
  return null;
}

// 1 row and its use. undefined: no row with the code. trx: 1 repeatable read transaction of the
// caller, so that all numbers are from 1 state of the tables.
export async function readMasterDetail(
  trx: Transaction<unknown>,
  list: MasterList,
  code: string,
): Promise<MasterDetail | undefined> {
  const row = await readDbRow(trx, list, code);
  if (row === undefined) return undefined;
  const policeStations = await countPoliceStations(trx, list, code);
  return {
    row: rowOf(list, row),
    parentInactive: row.parent_inactive,
    profiles: await countProfiles(trx, list, code),
    residents: list === 'states' ? await countResidents(trx, code) : null,
    subdivisions: list === 'districts' ? await countSubdivisions(trx, code) : null,
    policeStations,
    inactiveBlock: row.active ? inactiveBlockOf(list, code, policeStations) : null,
  };
}
