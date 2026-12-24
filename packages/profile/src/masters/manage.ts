// The change functions of the master data for the console (R1-107). trx: a read committed
// transaction of prb_admin with the actor context, with no statement before the function. A function
// starts no transaction and writes no audit_event row: the caller does (planner decision P5).
//
// Each change takes the exclusive lock of the masters, reads the row below it, checks the rules of
// the loader, writes with the statements of the loader and lets the file check of the loader read
// the new state (planner decision P4). A code and a parent never change.
//
// now() is the start of the transaction, before the wait for the lock: the new updated_at can be
// earlier than the old one. Thus the version check is for equality only.
import { sql, type Transaction } from 'kysely';
import { countPoliceStations, inactiveBlockOf, readMasterRow } from './browse.js';
import { MasterChangeError } from './errors.js';
import { exportMastersText } from './export.js';
import { parentListOf, tableOfList, type MasterList, type MasterRow } from './lists.js';
import {
  commissionerateFaultOf,
  insertMasterRow,
  masterCodePatternOf,
  masterNameOf,
  updateMasterRow,
  type MasterFileRow,
} from './rows.js';
import { lockMastersExclusive } from './store.js';

export interface MasterChange {
  before: MasterRow | null; // read below the lock; null for an add
  after: MasterRow;
}

// The SQLSTATE of a lock wait that is longer than lock_timeout.
const LOCK_NOT_AVAILABLE = '55P03';

function isLockTimeout(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === LOCK_NOT_AVAILABLE;
}

// The first lock of the transaction (planner decision P18). A waiter on the exclusive lock also
// stops each later address save, so the wait has a limit. The limit stays for the transaction.
async function lock(trx: Transaction<unknown>): Promise<void> {
  await sql`select pg_catalog.set_config('lock_timeout', '5s', true)`.execute(trx);
  try {
    await lockMastersExclusive(trx);
  } catch (error) {
    if (isLockTimeout(error)) throw new MasterChangeError('masters_busy');
    throw error;
  }
}

function checkedNames(input: { nameEn: string; nameBn: string }) {
  const nameEn = masterNameOf(input.nameEn);
  const nameBn = masterNameOf(input.nameBn);
  if (nameEn === undefined || nameBn === undefined) {
    throw new MasterChangeError('master_name_invalid');
  }
  return { nameEn, nameBn };
}

// A code with a wrong form is not in the table. It never goes to the database (it can have U+0000).
function checkCommissionerateForm(code: string | null): void {
  if (code !== null && !masterCodePatternOf('commissionerate').test(code)) {
    throw new MasterChangeError('master_commissionerate_unknown');
  }
}

async function checkCommissionerate(trx: Transaction<unknown>, code: string | null): Promise<void> {
  if (code === null) return;
  const row = await readMasterRow(trx, 'commissionerates', code);
  const fault = commissionerateFaultOf(row?.active);
  if (fault !== undefined) throw new MasterChangeError(fault);
}

async function mustRead(
  trx: Transaction<unknown>,
  list: MasterList,
  code: string,
): Promise<MasterRow> {
  const row = await readMasterRow(trx, list, code);
  if (row === undefined) throw new MasterChangeError('master_not_found');
  return row;
}

// The row below the lock, with the version that the person saw.
async function lockedRow(
  trx: Transaction<unknown>,
  list: MasterList,
  code: string,
  version: string,
): Promise<MasterRow> {
  await lock(trx);
  const row = await mustRead(trx, list, code);
  if (row.version !== version) throw new MasterChangeError('master_changed');
  return row;
}

// Writes the full row (the present values and the changed ones), checks the new state with the
// loader and reads the row again.
async function update(
  trx: Transaction<unknown>,
  before: MasterRow,
  change: Partial<Pick<MasterFileRow, 'nameEn' | 'nameBn' | 'active' | 'commissionerate'>>,
): Promise<MasterChange> {
  await updateMasterRow(trx, tableOfList(before.list), {
    code: before.code,
    parent: before.parent?.code ?? null,
    commissionerate: before.commissionerate?.code ?? null,
    nameEn: before.nameEn,
    nameBn: before.nameBn,
    active: before.active,
    ...change,
  });
  await exportMastersText(trx);
  return { before, after: await mustRead(trx, before.list, before.code) };
}

// Adds an active row. The parent can be inactive, as in the loader. A parent for a list with no
// parent, or a commissionerate for a row that is not a police station, is an error of the caller
// (TypeError).
export async function addMasterRow(
  trx: Transaction<unknown>,
  list: MasterList,
  input: {
    code: string;
    parent: string | null;
    commissionerate: string | null;
    nameEn: string;
    nameBn: string;
  },
): Promise<MasterChange> {
  const table = tableOfList(list);
  const parentList = parentListOf(list);
  const { code, parent, commissionerate } = input;
  if (parentList === null && parent !== null) throw new TypeError('the list has no parent');
  if (list !== 'police-stations' && commissionerate !== null) {
    throw new TypeError('only a police station has a commissionerate');
  }
  if (!masterCodePatternOf(table).test(code)) throw new MasterChangeError('master_code_invalid');
  const names = checkedNames(input);
  if (
    parentList !== null &&
    (parent === null || !masterCodePatternOf(tableOfList(parentList)).test(parent))
  ) {
    throw new MasterChangeError('master_parent_unknown');
  }
  checkCommissionerateForm(commissionerate);

  await lock(trx);
  if ((await readMasterRow(trx, list, code)) !== undefined) {
    throw new MasterChangeError('master_duplicate');
  }
  if (
    parentList !== null &&
    parent !== null &&
    (await readMasterRow(trx, parentList, parent)) === undefined
  ) {
    throw new MasterChangeError('master_parent_unknown');
  }
  await checkCommissionerate(trx, commissionerate);
  await insertMasterRow(trx, table, { code, parent, commissionerate, ...names, active: true });
  await exportMastersText(trx);
  return { before: null, after: await mustRead(trx, list, code) };
}

export async function renameMasterRow(
  trx: Transaction<unknown>,
  list: MasterList,
  code: string,
  input: { nameEn: string; nameBn: string; version: string },
): Promise<MasterChange> {
  const names = checkedNames(input);
  const before = await lockedRow(trx, list, code, input.version);
  if (names.nameEn === before.nameEn && names.nameBn === before.nameBn) {
    throw new MasterChangeError('no_change');
  }
  return update(trx, before, names);
}

// Makes a row inactive or active again. The rows below it do not change, as in the loader.
export async function setMasterActive(
  trx: Transaction<unknown>,
  list: MasterList,
  code: string,
  input: { active: boolean; version: string },
): Promise<MasterChange> {
  const before = await lockedRow(trx, list, code, input.version);
  if (input.active === before.active) throw new MasterChangeError('no_change');
  if (!input.active) {
    const block = inactiveBlockOf(list, code, await countPoliceStations(trx, list, code));
    if (block !== null) throw new MasterChangeError(block);
  }
  return update(trx, before, { active: input.active });
}

// Sets or clears (null) the commissionerate of a police station.
export async function setPoliceStationUnit(
  trx: Transaction<unknown>,
  code: string,
  input: { commissionerate: string | null; version: string },
): Promise<MasterChange> {
  const { commissionerate } = input;
  checkCommissionerateForm(commissionerate);
  const before = await lockedRow(trx, 'police-stations', code, input.version);
  if (commissionerate === (before.commissionerate?.code ?? null)) {
    throw new MasterChangeError('no_change');
  }
  await checkCommissionerate(trx, commissionerate);
  return update(trx, before, { commissionerate });
}
