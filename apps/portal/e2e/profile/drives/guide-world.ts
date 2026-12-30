// The world of the guide tests (R1-144): the fixture `area` (the masters with the district
// Darjeeling) and the invented drive t_guide_2018. The drive is packages/drives/test/fixtures/efr_test
// with a window in 2018, so the drive list of the other tests does not show it, plus 1 section with a
// number, a date and a text, and 1 document for each applicant.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { readDriveFiles, recordDriveConfig, type DriveFileSet } from '@prb/drive-config';
import { publishForTest } from '@prb/drive-config/test-support';
import { GUIDE_FILE, guideFiles, parseGuide } from '../../../lib/guide-format';
import { E2E_GUIDES_DIR } from '../../guides-dir';
import { readState } from '../state';
import { expect, test as base } from './area-world';

export { expect };

export const GUIDE_DRIVE = 't_guide_2018';
/** In the window of the drive. */
export const T_GUIDE = '2018-03-10T06:30:00.000Z';
export const GUIDE_PAGE = `/drives/${GUIDE_DRIVE}/how-to-apply`;

const FIXTURE = new URL(
  '../../../../../packages/drives/test/fixtures/efr_test/v1.json',
  import.meta.url,
);

const GUIDE_FIXTURE = new URL('../../../test/fixtures/guides/t_guide/', import.meta.url);

/** The test guide in the folder of the drive, with these step IDs and a picture for each. */
export async function putGuide(ids: readonly string[]): Promise<void> {
  const folder = join(E2E_GUIDES_DIR, GUIDE_DRIVE);
  const source = parseGuide(JSON.parse(await readFile(new URL(GUIDE_FILE, GUIDE_FIXTURE), 'utf8')));
  const [first] = source?.steps ?? [];
  if (source === null || first === undefined) throw new Error('the test guide is not correct');
  const { width, height, file } = first.shots.desktop;
  const steps = ids.map((id) => ({
    ...first,
    id,
    shots: { desktop: { file: `${id}-${file}`, width, height } },
    fields: first.fields.map((field) => ({ ...field, boxes: { desktop: field.boxes.desktop } })),
  }));
  const guide = parseGuide({ ...source, driveCode: GUIDE_DRIVE, steps });
  if (guide === null) throw new Error('the guide of this test is not correct');
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  for (const name of guideFiles(guide))
    await copyFile(new URL(file, GUIDE_FIXTURE), join(folder, name));
  await writeFile(join(folder, GUIDE_FILE), JSON.stringify(guide));
}

interface FieldConfig {
  id: string;
  options?: { code: string; label: { en: string; bn: string } }[];
}
interface DriveConfig {
  rules: {
    version: string;
    form: { sections: object[]; fields: (FieldConfig & Record<string, unknown>)[] };
    documents: object[];
  };
  [key: string]: unknown;
}

const MORE_FIELDS = [
  // R1-152: the year comes from the profile, so the script fills no year.
  {
    id: 'class_x_year',
    section: 'papers',
    type: 'number',
    required: true,
    label: { en: 'Class X: year of pass', bn: 'মাধ্যমিক: পাশের বছর' },
    min: 1970,
    max: 2018,
    decimals: 0,
  },
  {
    id: 'height_cm',
    section: 'papers',
    type: 'number',
    required: true,
    label: { en: 'Height in cm', bn: 'উচ্চতা (সেমি)' },
    help: { en: 'Without shoes.', bn: 'জুতো ছাড়া।' },
    min: 100,
    max: 250,
    decimals: 0,
  },
  {
    id: 'certificate_date',
    section: 'certificate',
    type: 'date',
    required: true,
    label: { en: 'Date of the test certificate', bn: 'পরীক্ষামূলক শংসাপত্রের তারিখ' },
  },
  {
    id: 'certificate_no',
    section: 'certificate',
    type: 'text',
    required: true,
    label: { en: 'Number of the test certificate', bn: 'পরীক্ষামূলক শংসাপত্রের নম্বর' },
    maxLength: 30,
  },
  {
    id: 'certificate_authority',
    section: 'certificate',
    type: 'text',
    required: true,
    label: { en: 'Authority of the test certificate', bn: 'পরীক্ষামূলক শংসাপত্রের কর্তৃপক্ষ' },
    maxLength: 60,
  },
];

async function guideDriveFiles(): Promise<DriveFileSet> {
  const root = await mkdtemp(join(tmpdir(), 'prb-e2e-guide-'));
  try {
    const folder = join(root, GUIDE_DRIVE);
    await mkdir(folder);
    const config = JSON.parse(await readFile(FIXTURE, 'utf8')) as DriveConfig;
    config.driveCode = GUIDE_DRIVE;
    config.names = { en: 'Guide test drive 2018', bn: 'নির্দেশিকা পরীক্ষামূলক ড্রাইভ ২০১৮' };
    config.advertisementNo = 'TESTGUIDE18';
    config.opensAt = '2018-03-07T00:00:01+05:30';
    config.closesAt = '2018-04-05T23:59:59+05:30';
    const { rules } = config;
    rules.version = `${GUIDE_DRIVE}.v1`;
    rules.form.sections.push(
      { id: 'papers', title: { en: 'Height and pass', bn: 'উচ্চতা ও পাশ' } },
      // R1-153: the details of the document. The upload page asks for them.
      { id: 'certificate', title: { en: 'Certificate', bn: 'শংসাপত্র' } },
    );
    rules.form.fields.push(...MORE_FIELDS);
    const unreserved = rules.form.fields
      .find(({ id }) => id === 'category')
      ?.options?.find(({ code }) => code === 'G');
    if (unreserved === undefined) throw new Error('the fixture has no category G');
    unreserved.label = { en: 'Unreserved (UR)', bn: 'অসংরক্ষিত (UR)' };
    rules.documents = [
      {
        id: 'test_certificate',
        label: { en: 'Test certificate', bn: 'পরীক্ষামূলক শংসাপত্র' },
        contentTypes: ['application/pdf'],
        minKb: 5,
        maxKb: 200,
        details: ['certificate_no', 'certificate_date', 'certificate_authority'],
      },
    ];
    const candidates = {
      formatVersion: 1,
      driveCode: GUIDE_DRIVE,
      version: 1,
      gapFields: [],
      candidates: [
        {
          id: 'c-plain',
          values: {
            birth_date: '1996-06-15',
            gender: 'M',
            category: 'G',
            domicile_state: '36',
            bengali: true,
            hill_area: false,
            height_cm: 170,
            certificate_no: 'TEST-0002',
            certificate_date: '2017-05-02',
            certificate_authority: 'SDO, Testpur',
          },
          expected: {
            overall: 'eligible',
            ageResult: 'meets',
            bandId: 'all',
            fee: { rowId: 'no_fee', online: 0 },
          },
        },
      ],
    };
    await writeFile(join(folder, 'v1.json'), JSON.stringify(config));
    await writeFile(join(folder, 'v1.candidates.json'), JSON.stringify(candidates));
    const files = await readDriveFiles(join(folder, 'v1.json'), root);
    if (!files.ok) throw new Error(`no files for ${GUIDE_DRIVE}: ${JSON.stringify(files)}`);
    return files.files;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

/** `guideDrive`: the drive is published (a second record changes nothing), and the clock is in 2018. */
export const test = base.extend<{ guideDrive: string }>({
  // The fixture `area` loads the masters.
  guideDrive: async ({ area, drives }, use) => {
    expect(area).toBeDefined();
    const url = setting('PRB_E2E_MIGRATOR_URL');
    const result = await recordDriveConfig({
      files: await guideDriveFiles(),
      actor: 'staff-0001',
      reason: 'R1-144 e2e seed',
      url,
    });
    if (!result.ok) throw new Error(`record ${GUIDE_DRIVE}: ${result.code}`);
    const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
    try {
      await publishForTest(db, { driveCode: GUIDE_DRIVE, version: 1 });
    } finally {
      await db.destroy();
    }
    await drives.setClock(T_GUIDE);
    await use(GUIDE_DRIVE);
  },
});
