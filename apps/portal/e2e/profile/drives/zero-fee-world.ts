// The world of the zero-fee tests in the browser (R1-69): the fixture `zero` on the fixture `upload`
// of upload-world.ts. It records and publishes the synthetic drive t_nofee_2024 (as t_docs_2024 of
// upload-world.ts): a copy of wbp_cons_2024 v1 with each fee row of an online total of 0
// (channels.esahaj stays: only the online total counts) and the window of wbp_cons_2024 3 years
// before (planner decision P10), so the drive list of the other tests (T1, T2, T_DOCS, the real
// time) does not show it. No file of drives/ changes. The test data is synthetic.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT, recordDriveConfig } from '@prb/drive-config';
import { editedVersionFiles, publishForTest } from '@prb/drive-config/test-support';
import type { Locator, Page } from '@playwright/test';
import { readState } from '../state';
import type { AccountInput } from '../world';
import type { CandValues } from './drives-world';
import { EDUCATION } from './layout-world';
import { bothFiles } from './submit-world';
import { DBW, P1, SVC_H, expect, test as base } from './upload-world';

export const Z0 = 't_nofee_2024';
export const ZW = '/drives/t_nofee_2024/apply';
export const Z_CONF = `${ZW}?section=submitted`;
/** The clock of the tests of Z0 (planner decision P10). */
export const T_NOFEE = '2021-03-10T06:30:00.000Z';
export const Z_NAME = 'No-fee test drive 2021';
export const Z_NAME_BN = 'ফি ছাড়া পরীক্ষামূলক ড্রাইভ ২০২১';
/** The year of the number is the year of the age date, 2024 (R1-164), not of the moved opening. */
export const Z_NUMBER = 'TN240000001';

export interface Zero {
  /** Records and publishes Z0 (a second call records nothing). */
  drive(): Promise<void>;
  /** D4z: a new account, the 3 sections of D3, the 2 files and the 2 upload declarations on Z0. */
  draft(page: Page, who?: CandValues): Promise<AccountInput>;
}

interface FeeRow {
  applicationFee: number;
  processingCharge: number;
  channels: Record<string, number>;
}

// The dates of wbp_cons_2024 v1, 3 years before.
const Z_DATES = {
  opensAt: '2021-03-07T00:00:01+05:30',
  closesAt: '2021-04-05T23:59:59+05:30',
  editWindow: {
    opensAt: '2021-04-08T00:00:00+05:30',
    closesAt: '2021-04-14T23:59:59+05:30',
    maxEdits: 1,
  },
};

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

// The files of version 1 of Z0: a copy of wbp_cons_2024 v1 with the dates, the names and the fee
// rows of 0 (as docsFiles of upload-world.ts).
async function zeroFiles(): Promise<ReturnType<typeof editedVersionFiles>> {
  const root = await mkdtemp(join(tmpdir(), 'prb-e2e-nofee-'));
  try {
    const folder = join(root, Z0);
    await mkdir(folder);
    const config = JSON.parse(
      await readFile(join(DEFAULT_DRIVES_ROOT, DBW, 'v1.json'), 'utf8'),
    ) as Record<string, unknown>;
    config.driveCode = Z0;
    const candidates = JSON.parse(
      await readFile(join(DEFAULT_DRIVES_ROOT, DBW, 'v1.candidates.json'), 'utf8'),
    ) as Record<string, unknown>;
    candidates.driveCode = Z0;
    await writeFile(join(folder, 'v1.json'), JSON.stringify(config));
    await writeFile(join(folder, 'v1.candidates.json'), JSON.stringify(candidates));
    // The candidates name open points: the list goes in the root too.
    await copyFile(join(DEFAULT_DRIVES_ROOT, 'open-points.json'), join(root, 'open-points.json'));
    return editedVersionFiles({
      root,
      driveCode: Z0,
      version: 1,
      edit: (edited) => {
        Object.assign(edited, Z_DATES, { names: { en: Z_NAME, bn: Z_NAME_BN } });
        const fee = (edited.rules as { fee: { rows: FeeRow[] } }).fee;
        for (const row of fee.rows) {
          row.applicationFee = 0;
          row.processingCharge = 0;
          row.channels.online = 0;
        }
      },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** The value of the Fee pair of the strip of main (`Fee`, or `ফি` on a Bengali page). */
export function feePair(page: Page): Locator {
  return page
    .getByRole('main')
    .locator('div.rb-strip-item')
    .filter({ has: page.locator('dt', { hasText: /^(Fee|ফি)$/ }) })
    .locator('.rb-strip-value');
}

/** The text of the page holds no ₹0 (or ₹০). */
export async function noZeroRupee(page: Page, label = ''): Promise<void> {
  await expect(page.locator('body'), label).not.toHaveText(/₹\s?[0০]/);
}

export const test = base.extend<{ zero: Zero }>({
  zero: async ({ drives, apply, upload }, use) => {
    const zero: Zero = {
      async drive() {
        const url = setting('PRB_E2E_MIGRATOR_URL');
        const result = await recordDriveConfig({
          files: await zeroFiles(),
          actor: 'staff-0001',
          reason: 'R1-69 e2e seed',
          url,
        });
        if (!result.ok) throw new Error(`record ${Z0}: ${result.code}`);
        const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
        try {
          await publishForTest(db, { driveCode: Z0, version: 1 });
        } finally {
          await db.destroy();
        }
      },
      async draft(page, who = P1) {
        const input = await drives.cand(page, who);
        expect((await apply.draft(page, Z0)).status()).toBe(201);
        const sections: [string, Record<string, unknown>][] = [
          ['personal', {}],
          ['service', SVC_H(3, 0, 0)],
          ['education', EDUCATION],
        ];
        for (const [index, [section, values]] of sections.entries()) {
          const res = await apply.save(page, section, index + 1, values, Z0);
          expect(res.status(), section).toBe(200);
        }
        await bothFiles(page, upload, Z0);
        return input;
      },
    };
    await use(zero);
  },
});

export { expect };
