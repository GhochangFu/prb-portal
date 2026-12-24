// The export of the master data (R1-107, planner decisions P4 and P13): the 5 tables in the exact
// format of the loader file. The file check of the loader reads the text before it goes out.
import type { Transaction } from 'kysely';
import { MasterChangeError, MasterStateRefused } from './errors.js';
import { MasterLoadError, parseMastersFile } from './loader.js';
import { readMasterTables, type MasterDbRow } from './rows.js';

function names(row: MasterDbRow) {
  return { nameEn: row.name_en, nameBn: row.name_bn, active: row.active };
}

function top(row: MasterDbRow) {
  return { code: row.code, ...names(row) };
}

// The text of the file. The caller gives 1 state of the tables: a repeatable read transaction, or
// a transaction that has the exclusive lock of the masters. When the loader refuses the text:
// MasterChangeError('master_wb_required') for that loader code, else MasterStateRefused.
export async function exportMastersText(trx: Transaction<unknown>): Promise<string> {
  const tables = await readMasterTables(trx);
  const file = {
    states: tables.state.map(top),
    commissionerates: tables.commissionerate.map(top),
    districts: tables.district.map(top),
    subdivisions: tables.subdivision.map((row) => ({
      code: row.code,
      districtCode: row.parent,
      ...names(row),
    })),
    policeStations: tables.police_station.map((row) => ({
      code: row.code,
      subdivisionCode: row.parent,
      ...(row.commissionerate === null ? {} : { commissionerateCode: row.commissionerate }),
      ...names(row),
    })),
  };
  const text = `${JSON.stringify(file, null, 2)}\n`;
  try {
    parseMastersFile(text);
  } catch (error) {
    if (!(error instanceof MasterLoadError)) throw error;
    if (error.code === 'master_wb_required') throw new MasterChangeError('master_wb_required');
    throw new MasterStateRefused(error.code);
  }
  return text;
}
