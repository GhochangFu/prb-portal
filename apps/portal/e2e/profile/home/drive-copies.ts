// Copies of wbp_cons_2024 with other names and the window of 2020 (R1-132): the clock of the other
// tests is later, so they see these drives only as closed. As the zero-fee drive of
// ../drives/zero-fee-world.ts. No file of drives/ changes. The test data is synthetic.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT, recordDriveConfig } from '@prb/drive-config';
import { editedVersionFiles, publishForTest } from '@prb/drive-config/test-support';
import { readState } from '../state';

const SOURCE = 'wbp_cons_2024';

interface Names {
  en: string;
  bn: string;
}

/** The clock at which the copies are open, before "the last date is near". */
export const T_COPIES = '2020-03-10T06:30:00.000Z';

const DATES = {
  opensAt: '2020-03-07T00:00:01+05:30',
  closesAt: '2020-04-05T23:59:59+05:30',
  editWindow: {
    opensAt: '2020-04-08T00:00:00+05:30',
    closesAt: '2020-04-14T23:59:59+05:30',
    maxEdits: 1,
  },
};

async function copyFiles(
  code: string,
  names: Names,
): Promise<ReturnType<typeof editedVersionFiles>> {
  const root = await mkdtemp(join(tmpdir(), 'prb-e2e-copy-'));
  try {
    await mkdir(join(root, code));
    for (const file of ['v1.json', 'v1.candidates.json']) {
      const source = join(DEFAULT_DRIVES_ROOT, SOURCE, file);
      const content = JSON.parse(await readFile(source, 'utf8')) as Record<string, unknown>;
      content.driveCode = code;
      await writeFile(join(root, code, file), JSON.stringify(content));
    }
    await copyFile(join(DEFAULT_DRIVES_ROOT, 'open-points.json'), join(root, 'open-points.json'));
    return editedVersionFiles({
      root,
      driveCode: code,
      version: 1,
      edit: (edited) => {
        Object.assign(edited, DATES, { names });
      },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/**
 * Records and publishes the copies. The next tests can see them as closed, and the look tests permit no
 * Latin text on a Bengali page: the Bengali name must be Bengali. A second call records nothing.
 */
export async function publishCopies(
  copies: readonly { code: string; names: Names }[],
): Promise<void> {
  const url = readState()?.env.PRB_E2E_MIGRATOR_URL;
  if (url === undefined || url === '') throw new Error('PRB_E2E_MIGRATOR_URL is not set');
  const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
  try {
    for (const { code, names } of copies) {
      const files = await copyFiles(code, names);
      const result = await recordDriveConfig({
        files,
        actor: 'staff-0001',
        reason: 'R1-132 e2e seed',
        url,
      });
      if (!result.ok) throw new Error(`record ${code}: ${result.code}`);
      await publishForTest(db, { driveCode: code, version: 1 });
    }
  } finally {
    await db.destroy();
  }
}
