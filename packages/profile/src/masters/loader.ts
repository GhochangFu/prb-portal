// The loader of the masters (planner decisions P3, P4 and P11). It reads 1 JSON file with all
// rows, checks it, and writes the changes in 1 transaction with withAudit. It never deletes a row:
// a row is made inactive with "active": false. Each statement is a fixed text; each value is a
// parameter.
import { createHash, randomUUID } from 'node:crypto';
import { withAudit, type AuditContext } from '@prb/audit';
import { sql, type Kysely, type Transaction } from 'kysely';
import { z } from 'zod';
import { MASTER_CODE_PATTERN } from '../rules/codes.js';
import { codePointCount } from '../rules/text.js';
import { MASTERS_LOCK } from './store.js';

export type MasterLoadErrorCode =
  | 'master_file_invalid'
  | 'master_duplicate'
  | 'master_code_invalid'
  | 'master_name_invalid'
  | 'master_parent_unknown'
  | 'master_parent_changed'
  | 'master_row_missing'
  | 'reason_required'
  | 'master_load_failed';

// The message is the code. The row is the code of the row, or null. There is never a cause: a
// database error does not go out.
export class MasterLoadError extends Error {
  readonly code: MasterLoadErrorCode;
  readonly row: string | null;

  constructor(code: MasterLoadErrorCode, row: string | null) {
    super(code);
    this.name = 'MasterLoadError';
    this.code = code;
    this.row = row;
  }
}

export interface MasterLoadResult {
  inserted: number;
  updated: number;
  unchanged: number;
}

const NAME_MAX = 100;
// A code text that can go into an error: letters and digits only, 1 to 16 characters.
const SAFE_CODE = /^[A-Za-z0-9]{1,16}$/;

const base = { code: z.string(), nameEn: z.string(), nameBn: z.string(), active: z.boolean() };
const fileSchema = z.strictObject({
  districts: z.array(z.strictObject(base)),
  subdivisions: z.array(z.strictObject({ ...base, districtCode: z.string() })),
  policeStations: z.array(z.strictObject({ ...base, subdivisionCode: z.string() })),
});

type Table = 'district' | 'subdivision' | 'police_station';

interface Row {
  code: string;
  parent: string | null;
  nameEn: string;
  nameBn: string;
  active: boolean;
}

interface Lists {
  district: Row[];
  subdivision: Row[];
  police_station: Row[];
}

const TABLES: readonly Table[] = ['district', 'subdivision', 'police_station'];

// The marker of a load that changes nothing: fn throws it, so the transaction rolls back and no
// audit row is written.
class NothingChanged extends Error {}

function name(value: string, code: string): string {
  const nfc = value.normalize('NFC');
  const count = codePointCount(nfc);
  if (count < 1 || count > NAME_MAX) throw new MasterLoadError('master_name_invalid', code);
  return nfc;
}

// Checks 1 list row by row: the code, the names, a duplicate code, the parent.
function checkList(
  rows: readonly { code: string; nameEn: string; nameBn: string; active: boolean }[],
  parentOf: (index: number) => string | null,
  parents: ReadonlySet<string> | null,
): Row[] {
  const seen = new Set<string>();
  return rows.map((row, index) => {
    if (!MASTER_CODE_PATTERN.test(row.code)) {
      throw new MasterLoadError('master_code_invalid', SAFE_CODE.test(row.code) ? row.code : null);
    }
    const nameEn = name(row.nameEn, row.code);
    const nameBn = name(row.nameBn, row.code);
    if (seen.has(row.code)) throw new MasterLoadError('master_duplicate', row.code);
    seen.add(row.code);
    const parent = parentOf(index);
    if (parents !== null && (parent === null || !parents.has(parent))) {
      throw new MasterLoadError('master_parent_unknown', row.code);
    }
    return { code: row.code, parent, nameEn, nameBn, active: row.active };
  });
}

function parseFile(fileText: string): Lists {
  let json: unknown;
  try {
    json = JSON.parse(fileText);
  } catch {
    throw new MasterLoadError('master_file_invalid', null);
  }
  const parsed = fileSchema.safeParse(json);
  if (!parsed.success) throw new MasterLoadError('master_file_invalid', null);
  const file = parsed.data;
  const district = checkList(file.districts, () => null, null);
  const subdivision = checkList(
    file.subdivisions,
    (index) => file.subdivisions[index]?.districtCode ?? null,
    new Set(district.map((row) => row.code)),
  );
  const policeStation = checkList(
    file.policeStations,
    (index) => file.policeStations[index]?.subdivisionCode ?? null,
    new Set(subdivision.map((row) => row.code)),
  );
  return { district, subdivision, police_station: policeStation };
}

interface DbRow {
  code: string;
  parent: string | null;
  name_en: string;
  name_bn: string;
  active: boolean;
}

// The rows of the 3 tables, by code (byte order).
async function readTables(trx: Transaction<unknown>): Promise<Record<Table, DbRow[]>> {
  const district = await sql<DbRow>`
    select code, null::text as parent, name_en, name_bn, active
      from district order by code collate "C"`.execute(trx);
  const subdivision = await sql<DbRow>`
    select code, district_code as parent, name_en, name_bn, active
      from subdivision order by code collate "C"`.execute(trx);
  const policeStation = await sql<DbRow>`
    select code, subdivision_code as parent, name_en, name_bn, active
      from police_station order by code collate "C"`.execute(trx);
  return {
    district: district.rows,
    subdivision: subdivision.rows,
    police_station: policeStation.rows,
  };
}

async function insertRow(trx: Transaction<unknown>, table: Table, row: Row): Promise<void> {
  switch (table) {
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
      await sql`insert into police_station (code, subdivision_code, name_en, name_bn, active)
        values (${row.code}, ${row.parent}, ${row.nameEn}, ${row.nameBn}, ${row.active})`.execute(
        trx,
      );
      return;
  }
}

async function updateRow(trx: Transaction<unknown>, table: Table, row: Row): Promise<void> {
  switch (table) {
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
        set name_en = ${row.nameEn}, name_bn = ${row.nameBn}, active = ${row.active},
            updated_at = now()
        where code = ${row.code}`.execute(trx);
      return;
  }
}

// The work in the transaction: the lock, the checks against the tables, the writes.
async function apply(
  trx: Transaction<unknown>,
  lists: Lists,
): Promise<{ inserted: number; updated: number }> {
  await sql`select pg_catalog.pg_advisory_xact_lock(${MASTERS_LOCK[0]}, ${MASTERS_LOCK[1]})`.execute(
    trx,
  );
  const tables = await readTables(trx);
  const fileMaps = {
    district: new Map(lists.district.map((row) => [row.code, row])),
    subdivision: new Map(lists.subdivision.map((row) => [row.code, row])),
    police_station: new Map(lists.police_station.map((row) => [row.code, row])),
  };
  for (const table of TABLES) {
    for (const dbRow of tables[table]) {
      if (!fileMaps[table].has(dbRow.code)) {
        throw new MasterLoadError('master_row_missing', dbRow.code);
      }
    }
  }
  for (const table of TABLES) {
    for (const dbRow of tables[table]) {
      if (fileMaps[table].get(dbRow.code)?.parent !== dbRow.parent) {
        throw new MasterLoadError('master_parent_changed', dbRow.code);
      }
    }
  }
  let inserted = 0;
  let updated = 0;
  for (const table of TABLES) {
    const dbMap = new Map(tables[table].map((row) => [row.code, row]));
    for (const row of lists[table]) {
      const dbRow = dbMap.get(row.code);
      if (dbRow === undefined) {
        await insertRow(trx, table, row);
        inserted += 1;
      } else if (
        dbRow.name_en !== row.nameEn ||
        dbRow.name_bn !== row.nameBn ||
        dbRow.active !== row.active
      ) {
        await updateRow(trx, table, row);
        updated += 1;
      }
    }
  }
  return { inserted, updated };
}

// db: a pool with the login prb_migrator on prb_central.
export async function loadMasters(
  db: Kysely<unknown>,
  input: { fileText: string; reason: string },
): Promise<MasterLoadResult> {
  if (input.reason.trim() === '') throw new MasterLoadError('reason_required', null);
  const lists = parseFile(input.fileText);
  const total = lists.district.length + lists.subdivision.length + lists.police_station.length;
  const file = createHash('sha256').update(input.fileText, 'utf8').digest('hex');
  const context: AuditContext = {
    actorRole: 'system',
    actorId: null,
    ip: null,
    device: null,
    action: 'master.load',
    objectType: 'master',
    objectId: null,
    reason: input.reason,
    requestId: randomUUID(),
  };
  let counts = { inserted: 0, updated: 0 };
  try {
    counts = await withAudit(
      db,
      context,
      async (trx) => {
        const result = await apply(trx, lists);
        // A file that changes nothing only reads: the marker rolls back the transaction, so no
        // audit_event row is written.
        if (result.inserted + result.updated === 0) throw new NothingChanged();
        return result;
      },
      {
        isolationLevel: 'read committed',
        newValue: (result) => ({ file, inserted: result.inserted, updated: result.updated }),
      },
    );
  } catch (error) {
    if (error instanceof MasterLoadError) throw error;
    if (!(error instanceof NothingChanged)) throw new MasterLoadError('master_load_failed', null);
  }
  return { ...counts, unchanged: total - counts.inserted - counts.updated };
}
