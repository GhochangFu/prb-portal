// The world of the drive list tests in the browser (R1-13): the fixture `drives` on the `world`
// fixture of ../fixtures. The 4 drives of drives/ are recorded with recordDriveConfig of
// @prb/drive-config (D4; a second call records nothing) and then published (R1-29: the list shows
// the published version only). The test clock is the file `clock` in the
// temporary directory of the services process (planner decision P13): services.ts gives the
// candidate group the time of the file, else the real time. The fixture removes the file after each
// test, so the other profile tests use the real time.
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT, readDriveFiles, recordDriveConfig } from '@prb/drive-config';
import { publishForTest } from '@prb/drive-config/test-support';
import { testPassword } from '@prb/testing';
import type { Page } from '@playwright/test';
import { writeClockFile } from '../clock-file';
import { test as base } from '../fixtures';
import { readState } from '../state';
import {
  ADDR1,
  ADDR3,
  EDU1,
  LANG1,
  PERS1,
  addressBody,
  type AccountInput,
  type ProfileSection,
} from '../world';

// The clock values of the test-case file.
export const T1 = '2024-03-10T06:30:00.000Z';
export const T2 = '2023-09-10T06:30:00.000Z';
export const T3 = '2025-01-01T06:30:00.000Z';

// The 4 drives of drives/ (D4).
export const DRIVE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;

/** The file of version 1 of a drive of drives/. */
export function driveFile(code: string): string {
  return join(DEFAULT_DRIVES_ROOT, code, 'v1.json');
}

export interface CandValues {
  dob: string;
  gender: string;
  category: string;
  state: 'IN-WB' | 'IN-AS';
  /** The sections that the candidate saves, in this order. Default: the 4 sections. */
  sections?: readonly Exclude<ProfileSection, 'aadhaar'>[];
  /** The name of the account. Default: ANANYA MONDAL. */
  name?: string;
}

// P1 to P4 of the test-case file.
export const P1: CandValues = { dob: '1995-06-15', gender: 'male', category: 'UR', state: 'IN-WB' };
export const P2: CandValues = {
  dob: '1995-06-15',
  gender: 'male',
  category: 'OBC',
  state: 'IN-AS',
};
export const P3: CandValues = {
  dob: '1998-06-15',
  gender: 'female',
  category: 'UR',
  state: 'IN-WB',
};

/** The file of version 2 of a drive of drives/ (R1-61). */
export function driveFileV2(code: string): string {
  return join(DEFAULT_DRIVES_ROOT, code, 'v2.json');
}

export interface Drives {
  /** Writes the clock file: the candidate group then gives this time. */
  setClock(iso: string): Promise<void>;
  /** Records the 4 drives of drives/ (a second call records nothing). */
  seedD4(): Promise<void>;
  /**
   * R1-61: records the committed v2.json of the drive (version 2; a second call records nothing)
   * and publishes it: a new draft then starts on version 2. The fixture publishes version 1 again
   * after the test, so the other tests see the version of the stack. A draft that started before
   * stays on version 1.
   */
  publishV2(code: string): Promise<void>;
  /** A new account with the values, logged in through page.request, with its sections saved. */
  cand(page: Page, values: CandValues): Promise<AccountInput>;
}

function stateDir(): string {
  const dir = readState()?.dir;
  if (dir === undefined) throw new Error('the setup project of the profile tests did not run');
  return dir;
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

let candidates = 0;

export const test = base.extend<{ drives: Drives }>({
  drives: async ({ world }, use) => {
    const clock = join(stateDir(), 'clock');
    const published = new Set<string>();
    const drives: Drives = {
      async setClock(iso) {
        await writeClockFile(clock, iso);
      },
      async seedD4() {
        const url = setting('PRB_E2E_MIGRATOR_URL');
        const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
        try {
          for (const code of DRIVE_CODES) {
            const files = await readDriveFiles(driveFile(code), DEFAULT_DRIVES_ROOT);
            if (!files.ok) throw new Error(`no files for ${code}: ${files.code}`);
            const result = await recordDriveConfig({
              files: files.files,
              actor: 'staff-0001',
              reason: 'R1-13 e2e seed',
              url,
            });
            if (!result.ok) throw new Error(`record ${code}: ${result.code}`);
            await publishForTest(db, { driveCode: code, version: 1 });
          }
        } finally {
          await db.destroy();
        }
      },
      async publishV2(code) {
        await drives.seedD4();
        const url = setting('PRB_E2E_MIGRATOR_URL');
        const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
        try {
          const files = await readDriveFiles(driveFileV2(code), DEFAULT_DRIVES_ROOT);
          if (!files.ok) throw new Error(`no v2 files for ${code}: ${files.code}`);
          const result = await recordDriveConfig({
            files: files.files,
            actor: 'staff-0001',
            reason: 'R1-61 e2e seed',
            url,
          });
          if (!result.ok) throw new Error(`record v2 ${code}: ${result.code}`);
          published.add(code);
          await publishForTest(db, { driveCode: code, version: 2 });
        } finally {
          await db.destroy();
        }
      },
      async cand(page, values) {
        candidates += 1;
        const n = String(candidates).padStart(4, '0');
        const input: AccountInput = {
          name: values.name ?? 'ANANYA MONDAL',
          dateOfBirth: values.dob,
          mobile: `987661${n}`,
          email: `drive${n}@example.test`,
          password: testPassword('candidate'),
        };
        const account = await world.seedAccount(input);
        await world.logIn(page, input);
        // R1-93: a profile with another state is UR. A reserved category with another state (a
        // profile from before R1-93) is saved as UR, then written into the row.
        const old = values.state !== 'IN-WB' && values.category !== 'UR';
        const bodies: Record<Exclude<ProfileSection, 'aadhaar'>, Record<string, unknown>> = {
          personal: {
            ...PERS1,
            fatherName: 'SUBRATA MONDAL',
            motherName: 'MITA MONDAL',
            gender: values.gender,
            category: old ? 'UR' : values.category,
          },
          address: addressBody(values.state === 'IN-WB' ? ADDR1 : ADDR3),
          education: { items: EDU1 },
          languages: { items: LANG1 },
        };
        const sections = values.sections ?? ['personal', 'address', 'education', 'languages'];
        const api = world.api(page);
        for (const [version, section] of sections.entries()) {
          const res = await api.put(section, { version, ...bodies[section] });
          if (res.status() !== 200) {
            throw new Error(`cand: ${section} gives ${String(res.status())}`);
          }
        }
        if (old && sections.includes('personal'))
          await world.seedCategory(account.id, values.category);
        return input;
      },
    };
    await use(drives);
    await rm(clock, { force: true });
    if (published.size > 0) {
      // Version 1 is the published version again for the next test.
      const url = setting('PRB_E2E_MIGRATOR_URL');
      const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
      try {
        for (const code of published) await publishForTest(db, { driveCode: code, version: 1 });
      } finally {
        await db.destroy();
      }
    }
  },
});

export { expect } from '@playwright/test';
