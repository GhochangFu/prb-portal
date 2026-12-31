// The test drive with the certificate details in the browser (R1-153): the fixture cert_test of
// @prb/drives, 4 years earlier. It stays in the database of the run. A later test with a clock
// before its window has it in the list of the drives, so its texts must pass the checks of the look
// (no Latin letter in a Bengali text). The renewed OBC certificate is necessary for an original
// before 2022-01-01.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT, recordDriveConfig } from '@prb/drive-config';
import { editedVersionFiles, publishForTest } from '@prb/drive-config/test-support';
import { J } from '@prb/files/test-support';
import type { Page } from '@playwright/test';
import { readState } from '../state';
import type { Apply } from './apply-world';
import type { CandValues, Drives } from './drives-world';
import { bothFiles } from './submit-world';
import { expect, type Upload } from './upload-world';

export const CERT = 't_cert_2022';
/** A day in the window of CERT (1 December 2022 to 31 January 2023). */
export const T_CERT = '2022-12-10T06:30:00.000Z';
/** A document of 120 KiB (the drive accepts 100 to 500 KB). */
export const DOCUMENT = J(600, 400, 122_880);

const FIXTURE = join(DEFAULT_DRIVES_ROOT, '../packages/drives/test/fixtures/cert_test/v1.json');

const CANDIDATE = {
  birth_date: '1995-06-15',
  gender: 'M',
  category: 'G',
  domicile_state: '36',
  ews: false,
  driving_licence: false,
};

/** Records and publishes CERT, or a drive with another code and a changed file (a second call records nothing). */
export async function certDrive(
  code: string = CERT,
  change: (config: string) => string = (config) => config,
): Promise<void> {
  const url = readState()?.env.PRB_E2E_MIGRATOR_URL;
  if (url === undefined) throw new Error('PRB_E2E_MIGRATOR_URL is not set');
  const root = await mkdtemp(join(tmpdir(), 'prb-e2e-cert-'));
  try {
    const folder = join(root, code);
    await mkdir(folder);
    const text = (await readFile(FIXTURE, 'utf8'))
      .replaceAll(/\b2026-/g, '2022-')
      .replaceAll(/\b2027-/g, '2023-')
      .replaceAll('cert_test', code);
    await writeFile(join(folder, 'v1.json'), change(text));
    const candidates = JSON.parse(
      await readFile(join(DEFAULT_DRIVES_ROOT, 'wbp_cons_2024', 'v1.candidates.json'), 'utf8'),
    ) as Record<string, unknown>;
    candidates.driveCode = code;
    // Another form: 1 invented candidate with its own fields.
    candidates.gapFields = ['category'];
    candidates.notConfigured = [];
    candidates.candidates = (candidates.candidates as { expected: unknown }[])
      .slice(0, 1)
      .map((candidate) => ({ ...candidate, values: CANDIDATE }));
    await writeFile(join(folder, 'v1.candidates.json'), JSON.stringify(candidates));
    await copyFile(join(DEFAULT_DRIVES_ROOT, 'open-points.json'), join(root, 'open-points.json'));
    const files = editedVersionFiles({ root, driveCode: code, version: 1, edit: () => undefined });
    const result = await recordDriveConfig({
      files,
      actor: 'staff-0001',
      reason: 'R1-153 e2e seed',
      url,
    });
    if (!result.ok) throw new Error(`record ${code}: ${result.code}`);
    const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
    try {
      await publishForTest(db, { driveCode: code, version: 1 });
    } finally {
      await db.destroy();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** A draft of CERT with the personal section, the photo, the signature and the Madhyamik card. */
export async function certDraft(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  who: CandValues,
  code: string = CERT,
  change?: (config: string) => string,
): Promise<void> {
  await certDrive(code, change);
  await drives.setClock(T_CERT);
  await drives.cand(page, who);
  expect((await apply.draft(page, code)).status()).toBe(201);
  const saved = await apply.save(page, 'personal', 1, { driving_licence: false }, code);
  expect(saved.status(), await saved.text()).toBe(200);
  await bothFiles(page, upload, code);
  expect((await upload.apiUpload(page, 'document.madhyamik', DOCUMENT, code)).status()).toBe(200);
}
