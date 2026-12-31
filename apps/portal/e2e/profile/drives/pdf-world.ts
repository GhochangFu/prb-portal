// The helpers of the download tests of the application PDF in the browser (R1-17, Node side): the
// submit in a language through page.request, the print copies and the PDF of an application (the
// job functions of @prb/files/jobs and @prb/documents/jobs, with the Chromium renderer), and the
// bytes of a download. No worker runs in the e2e services, so the test runs the jobs. The test
// data is synthetic.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checklistDigestOf, type DraftView } from '@prb/application/form';
import { createChromiumRenderer, type PdfRenderer } from '@prb/documents';
import { runApplicationPdf, runDraftPdf } from '@prb/documents/jobs';
import { createFileStore, loadFilesConfig, type FileStore } from '@prb/files';
import { runPrintCopy } from '@prb/files/jobs';
import type { Download, Page } from '@playwright/test';
import { writeClockFile } from '../clock-file';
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

interface Tools {
  centralDatabaseUrl: string;
  store: FileStore;
  renderer: PdfRenderer;
  logger: typeof QUIET;
}

// The store (the root keys) and the Chromium renderer for the time of fn.
async function withTools<T>(fn: (tools: Tools) => Promise<T>): Promise<T> {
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
    return await fn({ centralDatabaseUrl, store, renderer, logger: QUIET });
  } finally {
    await renderer.close();
    store.close();
  }
}

// The print copies of the photo and the signature (runPrintCopy of @prb/files/jobs). A copy that
// the draft PDF made (R1-153) is there already.
async function printCopies(tools: Tools, accountId: string, code: string): Promise<void> {
  const fileIds = await asAdmin(`prb_drive_${code}`, async (c) => {
    const files = await c.query<{ id: string }>(
      "select id::text as id from public.application_file where candidate_id = $1 and state = 'checked' and slot in ('photo', 'signature') and print_state is distinct from 'made' order by id",
      [accountId],
    );
    return files.rows.map((row) => row.id);
  });
  for (const fileId of fileIds) {
    const printed = await runPrintCopy(
      tools,
      { driveCode: code, fileId },
      { jobId: `e2e-print-${fileId}`, lastAttempt: true },
    );
    expect(printed).toBe('made');
  }
}

/**
 * Makes the 2 print copies and the PDF (runApplicationPdf of @prb/documents/jobs, with the Chromium
 * renderer) of the application of the mobile number.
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
  const applicationId = await asAdmin(`prb_drive_${code}`, async (c) => {
    const application = await c.query<{ id: string }>(
      'select id::text as id from public.application where candidate_id = $1',
      [accountId],
    );
    return application.rows[0]?.id;
  });
  if (applicationId === undefined) throw new Error('makePdf: no application');
  await withTools(async (tools) => {
    await printCopies(tools, accountId, code);
    const made = await runApplicationPdf(
      tools,
      { driveCode: code, applicationId },
      { jobId: `pdf-${code}-${applicationId}`, lastAttempt: true },
    );
    expect(made.status).toBe('made');
  });
}

/** Sets DRAFT_PDF of the candidate group (R1-153). `off` is the mode of each other test. */
export async function draftPdfMode(mode: 'fallback' | 'required' | 'off'): Promise<void> {
  await writeClockFile(join(readState()?.dir ?? '', 'draft-pdf'), mode);
}

/** Makes each draft PDF that waits (runDraftPdf of @prb/documents/jobs, R1-153). */
export async function makeDraftPdfs(code: string = DBW): Promise<number> {
  const rows = await asAdmin(`prb_drive_${code}`, async (c) => {
    const result = await c.query<{ public_id: string; candidate_id: string }>(
      "select public_id, candidate_id::text as candidate_id from public.application_draft_pdf where state = 'requested' order by id",
    );
    return result.rows;
  });
  if (rows.length === 0) return 0;
  await withTools(async (tools) => {
    for (const row of rows) {
      await printCopies(tools, row.candidate_id, code);
      const made = await runDraftPdf(
        tools,
        { driveCode: code, draftPdfId: row.public_id },
        { jobId: `draft-${code}-${row.public_id}`, lastAttempt: true },
      );
      expect(made.status).toBe('made');
    }
  });
  return rows.length;
}

/** The bytes of a Playwright download. */
export async function downloadBytes(download: Download): Promise<Buffer> {
  const path = await download.path();
  return readFile(path);
}
