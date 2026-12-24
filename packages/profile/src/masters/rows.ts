// The shared rules of a master row and the statements of the 5 master tables (R1-107, planner
// decision P3). The loader (loader.ts) and the console functions use them, so the console never
// makes a row that the loader refuses. Each statement is a fixed text; each value is a parameter.
import { sql, type Transaction } from 'kysely';
import { MASTER_CODE_PATTERN, STATE_CODE_PATTERN, WEST_BENGAL_STATE_CODE } from '../rules/codes.js';
import { codePointCount, hasLoneSurrogate } from '../rules/text.js';

export type MasterTable =
  'state' | 'commissionerate' | 'district' | 'subdivision' | 'police_station';

// The order of the checks, the reads and the writes: a row comes after the rows it names.
export const MASTER_TABLES: readonly MasterTable[] = [
  'state',
  'commissionerate',
  'district',
  'subdivision',
  'police_station',
];

export const MASTER_NAME_MAX = 100;

// A name of a row (nameEn or nameBn): no lone surrogate, 1 to 100 code points in NFC, and not only
// white space (R1-12, P41). Returns the text in NFC, not trimmed, or undefined for a bad name. The
// script is not checked.
export function masterNameOf(value: string): string | undefined {
  if (hasLoneSurrogate(value)) return undefined;
  const nfc = value.normalize('NFC');
  const count = codePointCount(nfc);
  if (count < 1 || count > MASTER_NAME_MAX || nfc.trim() === '') return undefined;
  return nfc;
}

export function masterCodePatternOf(table: MasterTable): RegExp {
  return table === 'state' ? STATE_CODE_PATTERN : MASTER_CODE_PATTERN;
}

export type CommissionerateFault =
  'master_commissionerate_unknown' | 'master_commissionerate_inactive';

// The fault of the commissionerate that a police station names. active: the active value of the
// commissionerate, undefined when there is no such row.
export function commissionerateFaultOf(
  active: boolean | undefined,
): CommissionerateFault | undefined {
  if (active === undefined) return 'master_commissionerate_unknown';
  return active ? undefined : 'master_commissionerate_inactive';
}

// True when the row is West Bengal and it is not active (the loader error master_wb_required).
export function breaksWestBengalRule(code: string, active: boolean): boolean {
  return code === WEST_BENGAL_STATE_CODE && !active;
}

// 1 row in the form of the file, after the checks.
export interface MasterFileRow {
  code: string;
  parent: string | null; // null for a state, a commissionerate and a district
  commissionerate: string | null; // null for each row that is not a police station
  nameEn: string; // NFC
  nameBn: string; // NFC
  active: boolean;
}

// 1 row of a master table.
export interface MasterDbRow {
  code: string;
  parent: string | null;
  commissionerate: string | null;
  name_en: string;
  name_bn: string;
  active: boolean;
}

// The rows of the 5 tables, by code (byte order).
export async function readMasterTables(
  trx: Transaction<unknown>,
): Promise<Record<MasterTable, MasterDbRow[]>> {
  const state = await sql<MasterDbRow>`
    select code, null::text as parent, null::text as commissionerate, name_en, name_bn, active
      from state order by code collate "C"`.execute(trx);
  const commissionerate = await sql<MasterDbRow>`
    select code, null::text as parent, null::text as commissionerate, name_en, name_bn, active
      from commissionerate order by code collate "C"`.execute(trx);
  const district = await sql<MasterDbRow>`
    select code, null::text as parent, null::text as commissionerate, name_en, name_bn, active
      from district order by code collate "C"`.execute(trx);
  const subdivision = await sql<MasterDbRow>`
    select code, district_code as parent, null::text as commissionerate, name_en, name_bn, active
      from subdivision order by code collate "C"`.execute(trx);
  const policeStation = await sql<MasterDbRow>`
    select code, subdivision_code as parent, commissionerate_code as commissionerate, name_en,
           name_bn, active
      from police_station order by code collate "C"`.execute(trx);
  return {
    state: state.rows,
    commissionerate: commissionerate.rows,
    district: district.rows,
    subdivision: subdivision.rows,
    police_station: policeStation.rows,
  };
}

// The parent and the commissionerate are null for a table that has no such column.
export async function insertMasterRow(
  trx: Transaction<unknown>,
  table: MasterTable,
  row: MasterFileRow,
): Promise<void> {
  switch (table) {
    case 'state':
      await sql`insert into state (code, name_en, name_bn, active)
        values (${row.code}, ${row.nameEn}, ${row.nameBn}, ${row.active})`.execute(trx);
      return;
    case 'commissionerate':
      await sql`insert into commissionerate (code, name_en, name_bn, active)
        values (${row.code}, ${row.nameEn}, ${row.nameBn}, ${row.active})`.execute(trx);
      return;
    case 'district':
      await sql`insert into district (code, name_en, name_bn, active)
        values (${row.code}, ${row.nameEn}, ${row.nameBn}, ${row.active})`.execute(trx);
      return;
    case 'subdivision':
      await sql`insert into subdivision (code, district_code, name_en, name_bn, active)
        values (${row.code}, ${row.parent}, ${row.nameEn}, ${row.nameBn}, ${row.active})`.execute(
        trx,
      );
      return;
    case 'police_station':
      await sql`insert into police_station
          (code, subdivision_code, commissionerate_code, name_en, name_bn, active)
        values (${row.code}, ${row.parent}, ${row.commissionerate}, ${row.nameEn}, ${row.nameBn},
          ${row.active})`.execute(trx);
      return;
  }
}

// Never the code and never the parent.
export async function updateMasterRow(
  trx: Transaction<unknown>,
  table: MasterTable,
  row: MasterFileRow,
): Promise<void> {
  switch (table) {
    case 'state':
      await sql`update state
        set name_en = ${row.nameEn}, name_bn = ${row.nameBn}, active = ${row.active},
            updated_at = now()
        where code = ${row.code}`.execute(trx);
      return;
    case 'commissionerate':
      await sql`update commissionerate
        set name_en = ${row.nameEn}, name_bn = ${row.nameBn}, active = ${row.active},
            updated_at = now()
        where code = ${row.code}`.execute(trx);
      return;
    case 'district':
      await sql`update district
        set name_en = ${row.nameEn}, name_bn = ${row.nameBn}, active = ${row.active},
            updated_at = now()
        where code = ${row.code}`.execute(trx);
      return;
    case 'subdivision':
      await sql`update subdivision
        set name_en = ${row.nameEn}, name_bn = ${row.nameBn}, active = ${row.active},
            updated_at = now()
        where code = ${row.code}`.execute(trx);
      return;
    case 'police_station':
      await sql`update police_station
        set commissionerate_code = ${row.commissionerate}, name_en = ${row.nameEn},
            name_bn = ${row.nameBn}, active = ${row.active}, updated_at = now()
        where code = ${row.code}`.execute(trx);
      return;
  }
}
