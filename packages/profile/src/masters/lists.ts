// The 5 lists of the master data in the console and the API (R1-107). A list name is a text of a
// path; the table name of a statement never comes from it.
import type { MasterTable } from './rows.js';

export const MASTER_LISTS = [
  'states',
  'commissionerates',
  'districts',
  'subdivisions',
  'police-stations',
] as const;
export type MasterList = (typeof MASTER_LISTS)[number];

export function isMasterList(value: string): value is MasterList {
  return (MASTER_LISTS as readonly string[]).includes(value);
}

const TABLES: Record<MasterList, MasterTable> = {
  states: 'state',
  commissionerates: 'commissionerate',
  districts: 'district',
  subdivisions: 'subdivision',
  'police-stations': 'police_station',
};

export function tableOfList(list: MasterList): MasterTable {
  return TABLES[list];
}

// The list of the parents. The commissionerate of a police station is not a parent.
export function parentListOf(list: MasterList): MasterList | null {
  if (list === 'subdivisions') return 'districts';
  return list === 'police-stations' ? 'subdivisions' : null;
}

// The version of a row (planner decision P6): updated_at in UTC with microseconds.
export const MASTER_VERSION_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

// True when the text has the form of a version (MASTER_VERSION_PATTERN).
export function isMasterVersion(value: string): boolean {
  return MASTER_VERSION_PATTERN.test(value);
}

// A row that another row names, with its English name (planner decision P20).
export interface MasterRef {
  code: string;
  nameEn: string;
}

export interface MasterRow {
  list: MasterList;
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
  version: string; // MASTER_VERSION_PATTERN
  // The district of a subdivision, the subdivision of a police station, else null.
  parent: MasterRef | null;
  // The district of the subdivision of a police station, else null.
  district: MasterRef | null;
  // Only for a police station.
  commissionerate: MasterRef | null;
}
