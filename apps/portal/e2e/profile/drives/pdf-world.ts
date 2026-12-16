// The helpers of the download tests of the application PDF in the browser (R1-17, Node side): the
// submit in a language through page.request, the print copies and the PDF of an application (the
// job functions of @prb/files/jobs and @prb/documents/jobs, with the Chromium renderer), and the
// bytes of a download. No worker runs in the e2e services, so the test runs the jobs. The test
// data is synthetic.
import { readFile } from 'node:fs/promises';
import { checklistDigestOf, type DraftView } from '@prb/application/form';
import { createChromiumRenderer } from '@prb/documents';
import { runApplicationPdf } from '@prb/documents/jobs';
import { createFileStore, loadFilesConfig } from '@prb/files';
import { runPrintCopy } from '@prb/files/jobs';
import type { Download, Page } from '@playwright/test';
import { readState } from '../state';
import { ORIGIN } from '../world';
import { S, asAdmin } from './submit-world';
import { DBW, expect } from './upload-world';

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

/** The route of the download of the application PDF of a drive (DL). */
export function DL(code: string = DBW): string {
  return `/candidate/v1/drives/${code}/application/pdf`;
}

/** The submit of the draft of W through page.request with the language (200). */
export async function submitIn(page: Page, language: 'en' | 'bn'): Promise<void> {
  const draft = await page.request.get(`/candidate/v1/drives/${DBW}/application`);
  const view = (await draft.json()) as DraftView;
  const res = await page.request.post(S, {
    headers: { origin: ORIGIN },
    data: {
      version: view.version,
      checklist: view.checklist.map((item) => item.id),
      declaration: true,
      place: language === 'bn' ? 'কলকাতা' : 'Kolkata',
      language,
      checklistDigest: checklistDigestOf(view),
    },
  });
  expect(res.status(), await res.text()).toBe(200);
}

// A logger that drops each line.
const QUIET = {
  info: (): void => undefined,
  warn: (): void => undefined,
  error: (): void => undefined,
};

/**
 * Makes the 2 print copies (runPrintCopy of @prb/files/jobs) and the PDF (runApplicationPdf of
 * @prb/documents/jobs, with the Chromium renderer) of the application of the mobile number.
 */
export async function makePdf(mobile: string, code: string = DBW): Promise<void> {
  const accountId = await asAdmin('prb_central', async (c) => {
    const result = await c.query<{ id: string }>(
      'select id::text as id from public.candidate_account where mobile = $1',
      [mobile],
    );
    return result.rows[0]?.id;
  });
  if (accountId === undefined) throw new Error('makePdf: no account');
  const { applicationId, fileIds } = await asAdmin(`prb_drive_${code}`, async (c) => {
    const application = await c.query<{ id: string }>(
      'select id::text as id from public.application where candidate_id = $1',
      [accountId],
    );
    const files = await c.query<{ id: string }>(
      "select id::text as id from public.application_file where candidate_id = $1 and state = 'checked' and slot in ('photo', 'signature') order by id",
      [accountId],
    );
    return { applicationId: application.rows[0]?.id, fileIds: files.rows.map((row) => row.id) };
  });
  if (applicationId === undefined) throw new Error('makePdf: no application');
  expect(fileIds).toHaveLength(2);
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
  const renderer = createChromiumRenderer({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
  const centralDatabaseUrl = setting('PRB_E2E_APP_URL');
  try {
    for (const fileId of fileIds) {
      const printed = await runPrintCopy(
        { centralDatabaseUrl, store, logger: QUIET },
        { driveCode: code, fileId },
        { jobId: `e2e-print-${fileId}`, lastAttempt: true },
      );
      expect(printed).toBe('made');
    }
    const made = await runApplicationPdf(
      { centralDatabaseUrl, store, renderer, logger: QUIET },
      { driveCode: code, applicationId },
      { jobId: `pdf-${code}-${applicationId}`, lastAttempt: true },
    );
    expect(made.status).toBe('made');
  } finally {
    await renderer.close();
    store.close();
  }
}

/** The bytes of a Playwright download. */
export async function downloadBytes(download: Download): Promise<Buffer> {
  const path = await download.path();
  return readFile(path);
}
