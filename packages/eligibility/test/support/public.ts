// The drives and the clocks of the public drive facts tests (R1-97, "Fixed values of the tests").
import { publicFactsOf } from '../../src/public/drive.js';
import type { PublicDriveFacts } from '../../src/public/types.js';
import { editedDrive, renamed, repoDrive, rulesOf } from './drives.js';
import type { JsonObject, LoadedDrive } from './drives.js';

/** The clocks of the test-case file. */
export const C0 = '2025-01-01T06:30:00.000Z';
export const C0U = '2024-02-20T06:30:00.000Z';
export const C3 = '2024-03-10T06:30:00.000Z';
export const CE = '2024-04-10T06:30:00.000Z';
/** The last millisecond of kp_cons_2024. */
export const LAST = '2024-03-29T18:29:59.999Z';
/** kp_cons_2024 is closed. */
export const END = '2024-03-29T18:30:00.000Z';

export const D4 = ['kp_si_2023', 'kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024'] as const;

/** The public facts of a loaded drive. */
export function factsOf(drive: LoadedDrive, newVersionAt: string | null = null): PublicDriveFacts {
  return publicFactsOf(drive.facts, drive.rules, newVersionAt);
}

/** The public facts of the 4 drives of the repository. */
export function d4(): PublicDriveFacts[] {
  return D4.map((code) => factsOf(repoDrive(code)));
}

/** A copy of wbp_cons_2024 with the code. */
export function testDrive(
  code: string,
  edit: (config: JsonObject) => void = () => {},
): LoadedDrive {
  return editedDrive('wbp_cons_2024', (config) => {
    renamed(config, code);
    edit(config);
  });
}

/** `t_edit`: wbp_cons_2024 with an edit window that has fields. */
export function tEdit(): LoadedDrive {
  return testDrive('t_edit', (config) => {
    config.editWindow = {
      opensAt: '2024-04-08T00:00:00+05:30',
      closesAt: '2024-04-14T23:59:59+05:30',
      maxEdits: 1,
      fields: ['nco', 'class_x_year'],
    };
  });
}

/** 1 fee row of a JSON copy. */
export interface FeeRowJson {
  applicationFee: number;
  processingCharge: number;
  channels: Record<string, number>;
}

/** The fee rows of a JSON copy. */
export function feeRowsOf(config: JsonObject): FeeRowJson[] {
  return (rulesOf(config).fee as { rows: FeeRowJson[] }).rows;
}

/** Runs `fn` with each time zone of the process, and sets the first one again. */
export function inTimeZones<T>(zones: readonly string[], fn: () => T): T[] {
  const before = process.env.TZ;
  try {
    return zones.map((zone) => {
      process.env.TZ = zone;
      return fn();
    });
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}
