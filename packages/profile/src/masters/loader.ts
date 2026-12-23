// The loader of the masters (planner decisions P3, P4, P11, P37 and P38). It reads 1 JSON file
// with the 5 lists (states, commissionerates, districts, subdivisions, police stations), checks
// it, and writes the changes in 1 transaction with withAudit. A police station can name 1 active
// commissionerate of the file; the commissionerate is not a parent, so a change of it is an
// update. The loader does not check the form of a reference code: a reference with a wrong form
// is never a code of its list. It never deletes a row: a row is made inactive with
// "active": false. The rules of a row and the statements of the 5 tables are in rows.ts.
import { createHash, randomUUID } from 'node:crypto';
import { withAudit, type AuditContext } from '@prb/audit';
import { sql, type Kysely, type Transaction } from 'kysely';
import { z } from 'zod';
import { WEST_BENGAL_STATE_CODE } from '../rules/codes.js';
import {
  MASTER_TABLES,
  breaksWestBengalRule,
  commissionerateFaultOf,
  insertMasterRow,
  masterCodePatternOf,
  masterNameOf,
  readMasterTables,
  updateMasterRow,
  type MasterFileRow,
  type MasterTable,
} from './rows.js';
import { lockMastersExclusive } from './store.js';

export type { MasterFileRow } from './rows.js';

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

// The marker of a load that changes nothing: fn throws it, so the transaction rolls back and no
// audit row is written.
class NothingChanged extends Error {}

// The shared name rule (masterNameOf), with the error of the loader.
function name(value: string, code: string): string {
  const nfc = masterNameOf(value);
  if (nfc === undefined) throw new MasterLoadError('master_name_invalid', code);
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
      const fault = commissionerateFaultOf(commissionerates.get(commissionerate));
      if (fault !== undefined) throw new MasterLoadError(fault, row.code);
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
  const state = checkList(file.states, masterCodePatternOf('state'), () => null, null);
  // West Bengal is in the file, and it is active.
  const westBengal = state.find((row) => row.code === WEST_BENGAL_STATE_CODE);
  if (westBengal === undefined || breaksWestBengalRule(westBengal.code, westBengal.active)) {
    throw new MasterLoadError('master_wb_required', WEST_BENGAL_STATE_CODE);
  }
  const commissionerate = checkList(
    file.commissionerates,
    masterCodePatternOf('commissionerate'),
    () => null,
    null,
  );
  const district = checkList(file.districts, masterCodePatternOf('district'), () => null, null);
  const subdivision = checkList(
    file.subdivisions,
    masterCodePatternOf('subdivision'),
    (row) => row.districtCode,
    new Set(district.map((row) => row.code)),
  );
  const policeStation = checkList(
    file.policeStations,
    masterCodePatternOf('police_station'),
    (row) => row.subdivisionCode,
    new Set(subdivision.map((row) => row.code)),
    (row) => row.commissionerateCode ?? null,
    new Map(commissionerate.map((row) => [row.code, row.active])),
  );
  return { state, commissionerate, district, subdivision, police_station: policeStation };
}

// The work in the transaction: the lock, the checks against the tables, the writes.
async function apply(
  trx: Transaction<unknown>,
  lists: Lists,
): Promise<{ inserted: number; updated: number }> {
  await lockMastersExclusive(trx);
  const tables = await readMasterTables(trx);
  const fileMaps = Object.fromEntries(
    MASTER_TABLES.map((table) => [table, new Map(lists[table].map((row) => [row.code, row]))]),
  ) as Record<MasterTable, Map<string, Row>>;
  for (const table of MASTER_TABLES) {
    for (const dbRow of tables[table]) {
      if (!fileMaps[table].has(dbRow.code)) {
        throw new MasterLoadError('master_row_missing', dbRow.code);
      }
    }
  }
  for (const table of MASTER_TABLES) {
    for (const dbRow of tables[table]) {
      if (fileMaps[table].get(dbRow.code)?.parent !== dbRow.parent) {
        throw new MasterLoadError('master_parent_changed', dbRow.code);
      }
    }
  }
  let inserted = 0;
  let updated = 0;
  for (const table of MASTER_TABLES) {
    const dbMap = new Map(tables[table].map((row) => [row.code, row]));
    for (const row of lists[table]) {
      const dbRow = dbMap.get(row.code);
      if (dbRow === undefined) {
        await insertMasterRow(trx, table, row);
        inserted += 1;
      } else if (
        dbRow.name_en !== row.nameEn ||
        dbRow.name_bn !== row.nameBn ||
        dbRow.active !== row.active ||
        dbRow.commissionerate !== row.commissionerate
      ) {
        await updateMasterRow(trx, table, row);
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
  const total = MASTER_TABLES.reduce((sum, table) => sum + lists[table].length, 0);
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
    // Only a member of prb_owner (the migration login) loads the masters. The check is before the
    // transaction and before the lock: prb_admin has write rights on columns of the 5 tables for the
    // console, so the rights of the tables alone do not close the loader (R1-107, P2).
    const login = await sql<{ ok: boolean }>`
      select pg_has_role(session_user, 'prb_owner', 'MEMBER') as ok`.execute(db);
    if (login.rows[0]?.ok !== true) throw new MasterLoadError('master_load_failed', null);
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
