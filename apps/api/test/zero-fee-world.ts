// The world of the zero-fee tests (R1-69): the submit world of R1-16 plus the 2 synthetic drives
// of the test-case file (lead decision L6, planner decision P9). Each is a copy of wbp_cons_2024
// v1 (its window and its clock T1) with fee rows of 0: t_nofee_2024 (each row) and t_mixfee_2024
// (each row but fee_full). channels.esahaj stays 2300: only the online total counts. No file of
// drives/ changes.
import type { ApiApp } from './account-world.js';
import type { CandValues } from './draft-world.js';
import type { ProfileWorld } from './profile-world.js';
import { D4_SECTIONS, P1, cand, fillDraft, setAccountName, type Cand } from './submit-world.js';
import { testDrive } from './files-world.js';

export const Z0 = 't_nofee_2024';
export const ZM = 't_mixfee_2024';

/** PS: as P1 with the category SC. The name is set with setAccountName. */
export const PS: CandValues = { dob: '1995-06-15', gender: 'male', category: 'SC', state: 'IN-WB' };

interface FeeRow {
  id: string;
  applicationFee: number;
  processingCharge: number;
  channels: Record<string, number>;
}

// The fee rows of a copy of a drive file.
function feeRows(config: Record<string, unknown>): FeeRow[] {
  return ((config.rules as Record<string, unknown>).fee as { rows: FeeRow[] }).rows;
}

// A fee row with an online total of 0 (channels.esahaj stays 2300).
function zero(row: FeeRow): void {
  row.applicationFee = 0;
  row.processingCharge = 0;
  row.channels.online = 0;
}

export const FEE_DRIVES = {
  t_nofee_2024: (config: Record<string, unknown>) => {
    feeRows(config).forEach(zero);
  },
  t_mixfee_2024: (config: Record<string, unknown>) => {
    feeRows(config)
      .filter((row) => row.id !== 'fee_full')
      .forEach(zero);
  },
} as const;

/** Records the fixture as version 1 with testDrive of draft-world.ts (as fileDrive). */
export function feeDrive(w: ProfileWorld, code: keyof typeof FEE_DRIVES): Promise<void> {
  return testDrive(w, code, FEE_DRIVES[code]);
}

/** D4 on a drive: cand, the name when given, then fillDraft(c, made, code, D4_SECTIONS). */
export async function draftOn(
  w: ProfileWorld,
  c: ApiApp,
  code: string,
  values: CandValues = P1,
  name?: string,
): Promise<Cand & { version: number }> {
  const made = await cand(w, c, values);
  if (name !== undefined) await setAccountName(w, made.id, name);
  return fillDraft(c, made, code, D4_SECTIONS);
}
