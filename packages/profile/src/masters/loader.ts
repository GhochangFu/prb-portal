// The loader of the masters (planner decisions P3, P4, P11, P37 and P38). It reads 1 JSON file
// with the 5 lists (states, commissionerates, districts, subdivisions, police stations), checks
// it, and writes the changes in 1 transaction with withAudit. A police station can name 1 active
// commissionerate of the file; the commissionerate is not a parent, so a change of it is an
// update. The loader does not check the form of a reference code: a reference with a wrong form
// is never a code of its list. It never deletes a row: a row is made inactive with
// "active": false. Each statement is a fixed text; each value is a parameter.
import { createHash, randomUUID } from 'node:crypto';
import { withAudit, type AuditContext } from '@prb/audit';
import { sql, type Kysely, type Transaction } from 'kysely';
import { z } from 'zod';
import { MASTER_CODE_PATTERN, STATE_CODE_PATTERN, WEST_BENGAL_STATE_CODE } from '../rules/codes.js';
import { codePointCount, hasLoneSurrogate } from '../rules/text.js';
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
  | 'master_load_failed'
  | 'master_wb_required'
  | 'master_commissionerate_unknown'
  | 'master_commissionerate_inactive';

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
// A code text that can go into an error: letters, digits and the hyphen only, 1 to 16 characters.
const SAFE_CODE = /^[A-Za-z0-9-]{1,16}$/;

const base = { code: z.string(), nameEn: z.string(), nameBn: z.string(), active: z.boolean() };
const fileSchema = z.strictObject({
  states: z.array(z.strictObject(base)),
  commissionerates: z.array(z.strictObject(base)),
  districts: z.array(z.strictObject(base)),
  subdivisions: z.array(z.strictObject({ ...base, districtCode: z.string() })),
  policeStations: z.array(
    z.strictObject({
      ...base,
      subdivisionCode: z.string(),
      commissionerateCode: z.string().nullable().optional(),
    }),
  ),
});

type Table = 'state' | 'commissionerate' | 'district' | 'subdivision' | 'police_station';

// 1 row of the file, after the file check.
export interface MasterFileRow {
  code: string;
  parent: string | null; // null for a state, a commissionerate and a district
  commissionerate: string | null; // null for each row that is not a police station
  nameEn: string; // NFC
  nameBn: string; // NFC
  active: boolean;
}

// The 5 lists of the file, after the file check.
export interface MasterLists {
  state: MasterFileRow[];
  commissionerate: MasterFileRow[];
  district: MasterFileRow[];
  subdivision: MasterFileRow[];
  police_station: MasterFileRow[];
}

type Row = MasterFileRow;
type Lists = MasterLists;

// The order of the checks, the reads and the writes: a row comes after the rows it names.
const TABLES: readonly Table[] = [
  'state',
  'commissionerate',
  'district',
  'subdivision',
  'police_station',
];

// The marker of a load that changes nothing: fn throws it, so the transaction rolls back and no
// audit row is written.
class NothingChanged extends Error {}

// A name of a row (nameEn or nameBn): no lone surrogate, 1 to 100 code points in NFC, and not only
// white space (P41). The value is stored as given, in NFC: not trimmed. The script is not checked.
function name(value: string, code: string): string {
  if (hasLoneSurrogate(value)) throw new MasterLoadError('master_name_invalid', code);
  const nfc = value.normalize('NFC');
  const count = codePointCount(nfc);
  if (count < 1 || count > NAME_MAX || nfc.trim() === '') {
    throw new MasterLoadError('master_name_invalid', code);
  }
  return nfc;
}

interface FileRow {
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
}

// The commissionerates of the file: the code and the active value.
type Commissionerates = ReadonlyMap<string, boolean>;

// Checks 1 list row by row: the code, the names, a duplicate code, the parent, the
// commissionerate (police stations only: commissionerates is not null).
function checkList<T extends FileRow>(
  rows: readonly T[],
  codePattern: RegExp,
  parentOf: (row: T) => string | null,
  parents: ReadonlySet<string> | null,
  commissionerateOf: (row: T) => string | null = () => null,
  commissionerates: Commissionerates | null = null,
): Row[] {
  const seen = new Set<string>();
  return rows.map((row) => {
    if (!codePattern.test(row.code)) {
      throw new MasterLoadError('master_code_invalid', SAFE_CODE.test(row.code) ? row.code : null);
    }
    const nameEn = name(row.nameEn, row.code);
    const nameBn = name(row.nameBn, row.code);
    if (seen.has(row.code)) throw new MasterLoadError('master_duplicate', row.code);
    seen.add(row.code);
    const parent = parentOf(row);
    if (parents !== null && (parent === null || !parents.has(parent))) {
      throw new MasterLoadError('master_parent_unknown', row.code);
    }
    const commissionerate = commissionerateOf(row);
    if (commissionerates !== null && commissionerate !== null) {
      const active = commissionerates.get(commissionerate);
      if (active === undefined) {
        throw new MasterLoadError('master_commissionerate_unknown', row.code);
      }
      if (!active) throw new MasterLoadError('master_commissionerate_inactive', row.code);
    }
    return { code: row.code, parent, commissionerate, nameEn, nameBn, active: row.active };
  });
}

// The file check of the loader, with no database. Throws MasterLoadError.
export function parseMastersFile(fileText: string): MasterLists {
  let json: unknown;
  try {
    json = JSON.parse(fileText);
  } catch {
    throw new MasterLoadError('master_file_invalid', null);
  }
  const parsed = fileSchema.safeParse(json);
  if (!parsed.success) throw new MasterLoadError('master_file_invalid', null);
  const file = parsed.data;
  const state = checkList(file.states, STATE_CODE_PATTERN, () => null, null);
  if (!state.some((row) => row.code === WEST_BENGAL_STATE_CODE && row.active)) {
    throw new MasterLoadError('master_wb_required', WEST_BENGAL_STATE_CODE);
  }
  const commissionerate = checkList(file.commissionerates, MASTER_CODE_PATTERN, () => null, null);
  const district = checkList(file.districts, MASTER_CODE_PATTERN, () => null, null);
  const subdivision = checkList(
    file.subdivisions,
    MASTER_CODE_PATTERN,
    (row) => row.districtCode,
    new Set(district.map((row) => row.code)),
  );
  const policeStation = checkList(
    file.policeStations,
    MASTER_CODE_PATTERN,
    (row) => row.subdivisionCode,
    new Set(subdivision.map((row) => row.code)),
    (row) => row.commissionerateCode ?? null,
    new Map(commissionerate.map((row) => [row.code, row.active])),
  );
  return { state, commissionerate, district, subdivision, police_station: policeStation };
}

interface DbRow {
  code: string;
  parent: string | null;
  commissionerate: string | null;
  name_en: string;
  name_bn: string;
  active: boolean;
}

// The rows of the 5 tables, by code (byte order).
async function readTables(trx: Transaction<unknown>): Promise<Record<Table, DbRow[]>> {
  const state = await sql<DbRow>`
    select code, null::text as parent, null::text as commissionerate, name_en, name_bn, active
      from state order by code collate "C"`.execute(trx);
  const commissionerate = await sql<DbRow>`
    select code, null::text as parent, null::text as commissionerate, name_en, name_bn, active
      from commissionerate order by code collate "C"`.execute(trx);
  const district = await sql<DbRow>`
    select code, null::text as parent, null::text as commissionerate, name_en, name_bn, active
      from district order by code collate "C"`.execute(trx);
  const subdivision = await sql<DbRow>`
    select code, district_code as parent, null::text as commissionerate, name_en, name_bn, active
      from subdivision order by code collate "C"`.execute(trx);
  const policeStation = await sql<DbRow>`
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

async function insertRow(trx: Transaction<unknown>, table: Table, row: Row): Promise<void> {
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

async function updateRow(trx: Transaction<unknown>, table: Table, row: Row): Promise<void> {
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

// The work in the transaction: the lock, the checks against the tables, the writes.
async function apply(
  trx: Transaction<unknown>,
  lists: Lists,
): Promise<{ inserted: number; updated: number }> {
  await sql`select pg_catalog.pg_advisory_xact_lock(${MASTERS_LOCK[0]}, ${MASTERS_LOCK[1]})`.execute(
    trx,
  );
  const tables = await readTables(trx);
  const fileMaps = Object.fromEntries(
    TABLES.map((table) => [table, new Map(lists[table].map((row) => [row.code, row]))]),
  ) as Record<Table, Map<string, Row>>;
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
        dbRow.active !== row.active ||
        dbRow.commissionerate !== row.commissionerate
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
  const lists = parseMastersFile(input.fileText);
  const total = TABLES.reduce((sum, table) => sum + lists[table].length, 0);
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
