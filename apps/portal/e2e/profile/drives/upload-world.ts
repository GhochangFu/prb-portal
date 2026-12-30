// The world of the upload step tests in the browser (R1-15): the fixture `upload` on the fixture
// `apply` of apply-world.ts. Before each test it removes each application_file row of each drive
// database (as the superuser with no trigger, a test reset). It makes the test files at run time
// (no file in git, no photo of a real person), reads the rows of application_file and the stored
// objects (the root keys of the file store), and records the synthetic drive t_docs_2024.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT, recordDriveConfig } from '@prb/drive-config';
import { editedVersionFiles, publishForTest } from '@prb/drive-config/test-support';
import { createFileStore, loadFilesConfig } from '@prb/files';
import { PDF, sha } from '@prb/files/test-support';
import type { APIResponse, Page } from '@playwright/test';
import pg from 'pg';
import { readState } from '../state';
import { ORIGIN, type Row } from '../world';
import type { CandValues } from './drives-world';
import { APP, DBW, test as base } from './apply-world';

export { DBW, P1, SVC_H, T1, expect } from './apply-world';
export { FILES_ORIGIN } from '../proxy';

/** A file for setInputFiles. */
export interface TestFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

// P7 of the test-case file: OBC, West Bengal.
export const P7: CandValues = {
  dob: '1995-06-15',
  gender: 'male',
  category: 'OBC',
  state: 'IN-WB',
};

/** The synthetic drive with documents (TC-R1-15-64, TC-R1-15-65). */
export const DOCS = 't_docs_2024';
/**
 * The clock of the tests of DOCS. The window of DOCS is 2 years before the window of
 * wbp_cons_2024, so the drive list of the other tests (T1, T2, the real time) does not show it.
 */
export const T_DOCS = '2022-03-10T06:30:00.000Z';

/** The values of the sections of wbp_cons_2024 (TC-R1-14-10): the draft gets version 4. */
export const SECTIONS: readonly [string, Record<string, unknown>][] = [
  ['personal', {}],
  ['service', { service_group: 'N', nco: false, msp: false }],
  ['education', { hs_passed: true }],
];

// The documents of DOCS (as apps/api/test/files-world.ts).
const DOCUMENTS = [
  { id: 'madhyamik_admit', label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' } },
  {
    id: 'caste_cert',
    label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
    requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
  },
  {
    id: 'msp_cert',
    label: { en: 'MSP certificate', bn: 'এমএসপি শংসাপত্র' },
    requiredIf: { op: 'is_true', field: 'msp' },
  },
  {
    id: 'exsm_cert',
    label: {
      en: 'Ex-serviceman discharge certificate',
      bn: 'প্রাক্তন সেনাকর্মীর ডিসচার্জ শংসাপত্র',
    },
    requiredIf: { op: 'eq', field: 'service_group', value: 'E' },
    contentTypes: ['application/pdf', 'image/jpeg'],
    minKb: 50,
    maxKb: 500,
  },
];

// The dates of wbp_cons_2024 v1, 2 years before.
const DOCS_DATES = {
  opensAt: '2022-03-07T00:00:01+05:30',
  closesAt: '2022-04-05T23:59:59+05:30',
  editWindow: {
    opensAt: '2022-04-08T00:00:00+05:30',
    closesAt: '2022-04-14T23:59:59+05:30',
    maxEdits: 1,
  },
};

export interface Upload {
  /** Opens the upload step of the drive and waits for its heading. */
  uploadStep(page: Page, code?: string, lang?: 'en' | 'bn'): Promise<void>;
  /** A new draft of the drive with the sections of SECTIONS saved (wbp_cons_2024 only). */
  fullDraft(page: Page): Promise<void>;
  /** Records and publishes DOCS (a second call records nothing). */
  docsDrive(): Promise<void>;
  /** The application_file rows of the drive database, ordered by id. */
  fileRows(code?: string): Promise<Row[]>;
  /** The bytes of a stored object (the root keys), or undefined. */
  object(key: string): Promise<Uint8Array | undefined>;
  /** Link, PUT and confirm through the API (no browser step). The answer of the confirm. */
  apiUpload(page: Page, slot: string, bytes: Uint8Array, code?: string): Promise<APIResponse>;
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

function ignore(): void {
  // The errors of a closed connection.
}

// A superuser client of a database of the server for the time of fn.
async function asAdmin<T>(database: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = new URL(setting('PRB_E2E_ADMIN_URL'));
  url.pathname = `/${database}`;
  const client = new pg.Client({ connectionString: url.toString() });
  client.on('error', ignore);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function driveDatabases(): Promise<string[]> {
  return asAdmin('postgres', async (c) => {
    const result = await c.query<{ datname: string }>(
      "select datname from pg_database where datname like 'prb\\_drive\\_%' order by datname",
    );
    return result.rows.map((row) => row.datname);
  });
}

// A seeded random number from 0 to 255 (the same file at each run).
function bytesOf(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state >>> 24;
  };
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/**
 * A PNG of w × h pixels: blocks of 4 × 4 pixels of seeded random colours. The blocks keep detail
 * after the scale of the crop, so the JPEG of the browser is inside the KB limits.
 */
export function pngFile(w: number, h: number, name = 'picture.png'): TestFile {
  const next = bytesOf(w * 7919 + h);
  const block = 4;
  const columns = Math.ceil(w / block);
  const colours: number[][] = [];
  for (let i = 0; i < columns * Math.ceil(h / block); i += 1)
    colours.push([next(), next(), next()]);
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y += 1) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x += 1) {
      const colour = colours[Math.floor(y / block) * columns + Math.floor(x / block)] ?? [0, 0, 0];
      row.set(colour, 1 + x * 3);
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return { name, mimeType: 'image/png', buffer };
}

/** The content type of a test file. */
function typeOf(bytes: Uint8Array): string {
  return bytes[0] === 0x25 ? 'application/pdf' : 'image/jpeg';
}

/** A valid PDF of exactly n bytes. */
export function pdfFile(n: number, name = 'document.pdf'): TestFile {
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(PDF(n)) };
}

/** A file whose name and type say PDF and whose bytes are not a PDF. */
export function notPdfFile(n: number, name = 'a.pdf'): TestFile {
  return { name, mimeType: 'application/pdf', buffer: Buffer.alloc(n, 0x41) };
}

// The files of version 1 of DOCS: a copy of wbp_cons_2024 v1 with the documents and the dates.
async function docsFiles(): Promise<ReturnType<typeof editedVersionFiles>> {
  const root = await mkdtemp(join(tmpdir(), 'prb-e2e-docs-'));
  try {
    const folder = join(root, DOCS);
    await mkdir(folder);
    const config = JSON.parse(
      await readFile(join(DEFAULT_DRIVES_ROOT, DBW, 'v1.json'), 'utf8'),
    ) as Record<string, unknown>;
    config.driveCode = DOCS;
    const candidates = JSON.parse(
      await readFile(join(DEFAULT_DRIVES_ROOT, DBW, 'v1.candidates.json'), 'utf8'),
    ) as Record<string, unknown>;
    candidates.driveCode = DOCS;
    await writeFile(join(folder, 'v1.json'), JSON.stringify(config));
    await writeFile(join(folder, 'v1.candidates.json'), JSON.stringify(candidates));
    // The candidates name open points: the list goes in the root too.
    await copyFile(join(DEFAULT_DRIVES_ROOT, 'open-points.json'), join(root, 'open-points.json'));
    return editedVersionFiles({
      root,
      driveCode: DOCS,
      version: 1,
      edit: (edited) => {
        Object.assign(edited, DOCS_DATES);
        (edited.rules as Record<string, unknown>).documents = JSON.parse(
          JSON.stringify(DOCUMENTS),
        ) as unknown;
      },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export const test = base.extend<{ upload: Upload }>({
  upload: async ({ apply }, use) => {
    for (const database of await driveDatabases()) {
      await asAdmin(database, async (c) => {
        await c.query('set session_replication_role = replica');
        await c.query('delete from public.application_file');
      });
    }
    const store = createFileStore(
      loadFilesConfig({
        NODE_ENV: 'test',
        FILES_S3_BUCKET: setting('PRB_E2E_FILES_BUCKET'),
        FILES_S3_ENDPOINT: setting('PRB_E2E_FILES_ENDPOINT'),
        FILES_S3_PUBLIC_ENDPOINT: setting('PRB_E2E_FILES_ENDPOINT'),
        FILES_S3_REGION: setting('PRB_E2E_FILES_REGION'),
        FILES_S3_ACCESS_KEY_ID: setting('PRB_E2E_FILES_ROOT_ID'),
        FILES_S3_SECRET_ACCESS_KEY: setting('PRB_E2E_FILES_ROOT_SECRET'),
      }),
    );
    const upload: Upload = {
      async uploadStep(page, code = DBW, lang = 'en') {
        const prefix = lang === 'bn' ? '/bn' : '';
        await page.goto(`${prefix}/drives/${code}/apply?section=uploads`);
        const title = lang === 'bn' ? 'ছবি, স্বাক্ষর ও নথি' : 'Photo, signature and documents';
        await page
          .getByRole('main')
          .getByRole('heading', { level: 2, name: title, exact: true })
          .waitFor();
      },
      async fullDraft(page) {
        const started = await apply.draft(page);
        if (started.status() !== 201) throw new Error(`draft: ${String(started.status())}`);
        for (const [index, [section, values]] of SECTIONS.entries()) {
          const res = await apply.save(page, section, index + 1, values);
          if (res.status() !== 200) throw new Error(`${section}: ${String(res.status())}`);
        }
      },
      async docsDrive() {
        const url = setting('PRB_E2E_MIGRATOR_URL');
        const result = await recordDriveConfig({
          files: await docsFiles(),
          actor: 'staff-0001',
          reason: 'R1-15 e2e seed',
          url,
        });
        if (!result.ok) throw new Error(`record ${DOCS}: ${result.code}`);
        const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
        try {
          await publishForTest(db, { driveCode: DOCS, version: 1 });
        } finally {
          await db.destroy();
        }
      },
      fileRows: (code = DBW) =>
        asAdmin(`prb_drive_${code}`, async (c) => {
          const result = await c.query<Row>('select * from public.application_file order by id');
          return result.rows;
        }),
      object: (key) => store.read(key, 2 * 1024 * 1024),
      async apiUpload(page, slot, bytes, code = DBW) {
        const files = `${APP(code)}/files`;
        const headers = { origin: ORIGIN };
        const link = await page.request.post(files, {
          headers,
          data: { slot, contentType: typeOf(bytes), sizeBytes: bytes.length, sha256: sha(bytes) },
        });
        if (link.status() !== 201) throw new Error(`link: ${String(link.status())}`);
        const L = (await link.json()) as { uploadId: string; url: string; headers: object };
        // Playwright sets Content-Length itself; the other signed headers go as they are.
        const signed = Object.entries(L.headers as Record<string, string>).filter(
          ([name]) => name.toLowerCase() !== 'content-length',
        );
        const put = await page.request.put(L.url, {
          headers: Object.fromEntries(signed),
          data: Buffer.from(bytes),
        });
        if (put.status() !== 200) throw new Error(`put: ${String(put.status())}`);
        const draft = await page.request.get(APP(code));
        const { version } = (await draft.json()) as { version: number };
        return page.request.post(`${files}/${L.uploadId}/confirm`, {
          headers,
          data: { version },
        });
      },
    };
    await use(upload);
    store.close();
  },
});
