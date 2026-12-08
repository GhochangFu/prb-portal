// The read functions of the masters (district, subdivision, police station). Only active rows.
// Each statement is a fixed text; each value is a parameter.
import { sql, type Kysely } from 'kysely';

// The advisory lock of the masters (planner decision P11). The loader takes it exclusive, an
// address save takes it shared. Each takes it before each other lock of its transaction.
export const MASTERS_LOCK = [7265, 1] as const;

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
