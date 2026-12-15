// The shared values and helpers of the R1-60 tests of the upload step with the legacy content
// (revamp §8): the paths, the declaration texts, the accounts PM and PL, the picture PNG1000 (P23),
// the draft D3F, the ticks through the API, the draft of t_docs_2024, and the locators of the
// cards and the rules window. The test data is synthetic: no picture of a real person (D4).
import { deflateSync, crc32 } from 'node:zlib';
import { J } from '@prb/files/test-support';
import { t } from '@prb/ui';
import type { APIResponse, Locator, Page } from '@playwright/test';
import pg from 'pg';
import { readState } from '../state';
import { ORIGIN, type AccountInput } from '../world';
import { APP, type Apply } from './apply-world';
import type { CandValues, Drives } from './drives-world';
import { draftD3, EDUCATION } from './layout-world';
import { DOCS, P1, expect, type TestFile, type Upload } from './upload-world';

export const U = '/drives/wbp_cons_2024/apply?section=uploads';
export const UD = '/drives/t_docs_2024/apply?section=uploads';
export const DP = 'I have seen how the photo must look, and I uploaded and cropped it accordingly.';
export const DS = 'I have seen how to sign, and I uploaded and cropped it accordingly.';
export const PM: CandValues = { ...P1, name: 'MD. ABC DEF' };
export const PL: CandValues = { ...P1, name: 'SUBHANKAR CHATTOPADHYAY BANDYOPADHYAY MUKHERJE' };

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

/** The base colours of the 4 quarters of PNG1000: top left, top right, bottom left, bottom right. */
export const QUARTERS: readonly (readonly [number, number, number])[] = [
  [200, 40, 40],
  [40, 200, 40],
  [40, 40, 200],
  [220, 220, 40],
];

function clamp(value: number): number {
  return Math.max(0, Math.min(255, value));
}

/**
 * PNG1000 (P23): 1000 × 1000 px with 4 coloured quarters (red, green, blue, yellow). Each 4 × 4 px
 * block is the base colour of its quarter with a seeded noise of ±30 on each channel.
 */
export function quartersPng(name = 'quarters.png'): TestFile {
  const size = 1000;
  const block = 4;
  const next = bytesOf(1000);
  const columns = size / block;
  const colours: number[][] = [];
  for (let by = 0; by < columns; by += 1) {
    for (let bx = 0; bx < columns; bx += 1) {
      const quarter = (by * block < size / 2 ? 0 : 2) + (bx * block < size / 2 ? 0 : 1);
      const base = QUARTERS[quarter] ?? [0, 0, 0];
      colours.push(base.map((value) => clamp(value + Math.round((next() / 255) * 60 - 30))));
    }
  }
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x += 1) {
      const colour = colours[Math.floor(y / block) * columns + Math.floor(x / block)] ?? [0, 0, 0];
      row.set(colour, 1 + x * 3);
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return { name, mimeType: 'image/png', buffer };
}

/** D3F: D3, then a checked photo and a checked signature through the API (version 6). */
export async function draftD3F(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  who: CandValues = P1,
): Promise<AccountInput> {
  const input = await draftD3(page, drives, apply, who);
  expect((await upload.apiUpload(page, 'photo', J(138, 177, 20480))).status()).toBe(200);
  expect((await upload.apiUpload(page, 'signature', J(350, 90, 15360))).status()).toBe(200);
  return input;
}

/** PUT of a declaration through page.request with the Origin of the portal and the draft version. */
export async function tickByApi(
  page: Page,
  id: 'photo' | 'signature',
  code = 'wbp_cons_2024',
  lang: 'en' | 'bn' = 'en',
): Promise<APIResponse> {
  const draft = await page.request.get(APP(code));
  const { version } = (await draft.json()) as { version: number };
  return page.request.put(`${APP(code)}/declarations/${id}`, {
    headers: { origin: ORIGIN },
    data: { version, textVersion: 1, lang, ticked: true },
  });
}

/** A draft in t_docs_2024 (clock T_DOCS) with `personal` and `service` saved. */
export async function docsDraft(
  page: Page,
  drives: Drives,
  apply: Apply,
  upload: Upload,
  who: CandValues,
  service: Record<string, unknown>,
): Promise<AccountInput> {
  await upload.docsDrive();
  const input = await drives.cand(page, who);
  expect((await apply.draft(page, DOCS)).status()).toBe(201);
  expect((await apply.save(page, 'personal', 1, {}, DOCS)).status()).toBe(200);
  expect((await apply.save(page, 'service', 2, service, DOCS)).status()).toBe(200);
  return input;
}

/** The body of the education section (re-exported for the documents tests). */
export { EDUCATION };

/** The photo card or the signature card in main, by its heading. */
export function card(page: Page, kind: 'photo' | 'signature', lang: 'en' | 'bn' = 'en'): Locator {
  const title = t(lang, kind === 'photo' ? 'upload.photo.title' : 'upload.signature.title');
  return page
    .getByRole('main')
    .locator('section.rb-upload-card')
    .filter({ has: page.getByRole('heading', { level: 3, name: title }) });
}

/** The dialog named 'Rules and samples' (bn: the bn value). */
export function rulesWindow(page: Page, lang: 'en' | 'bn' = 'en'): Locator {
  return page.getByRole('dialog', { name: t(lang, 'upload.rules.title'), exact: true });
}

/** Clicks "See the rules and samples" of a card and waits for the window. */
export async function openRules(
  page: Page,
  kind: 'photo' | 'signature',
  lang: 'en' | 'bn' = 'en',
): Promise<void> {
  const link = card(page, kind, lang).getByRole('button', {
    name: t(lang, 'upload.rules.link'),
    exact: true,
  });
  const dialog = rulesWindow(page, lang);
  // A click before hydration does nothing (the server HTML shows the cards first): click again
  // until the window is open, as openPanels of TC-R1-58-43.
  await expect(async () => {
    if (!(await dialog.isVisible())) await link.click();
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
}

/** Closes the rules window with its Close button and waits until it is gone. */
export async function closeRules(page: Page, lang: 'en' | 'bn' = 'en'): Promise<void> {
  const dialog = rulesWindow(page, lang);
  await dialog.getByRole('button', { name: t(lang, 'modal.close'), exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** The PUT requests of the declarations of the page, with their JSON bodies (a live list). */
export function declarationPuts(page: Page): { url: string; body: unknown }[] {
  const list: { url: string; body: unknown }[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT' && /\/application\/declarations\//.test(request.url())) {
      list.push({ url: request.url(), body: request.postDataJSON() as unknown });
    }
  });
  return list;
}

/** The photo or signature checkbox of the declaration. */
export function declarationBox(page: Page, kind: 'photo' | 'signature'): Locator {
  return page.locator(`#rb-upload-${kind}-declaration`);
}

/** A JPEG document file of exactly n bytes (the makers of @prb/files/test-support). */
export function jpegFile(n: number, name = 'scan.jpg'): TestFile {
  return { name, mimeType: 'image/jpeg', buffer: Buffer.from(J(600, 800, n)) };
}

/**
 * The number of rows of application_file, application_draft, audit_event and audit_change of the
 * drive database whose JSON text contains `text` (as the superuser; the text is a parameter).
 */
export async function rowsWith(code: string, text: string): Promise<Record<string, number>> {
  const admin = readState()?.env.PRB_E2E_ADMIN_URL;
  if (admin === undefined || admin === '') throw new Error('PRB_E2E_ADMIN_URL is not set');
  const url = new URL(admin);
  url.pathname = `/prb_drive_${code}`;
  const client = new pg.Client({ connectionString: url.toString() });
  client.on('error', () => undefined);
  await client.connect();
  try {
    const result = await client.query<Record<string, string>>(
      'select (select count(*) from public.application_file t where row_to_json(t)::text like $1) as application_file, (select count(*) from public.application_draft t where row_to_json(t)::text like $1) as application_draft, (select count(*) from public.audit_event t where row_to_json(t)::text like $1) as audit_event, (select count(*) from public.audit_change t where row_to_json(t)::text like $1) as audit_change',
      [`%${text}%`],
    );
    const row = result.rows[0] ?? {};
    return Object.fromEntries(Object.entries(row).map(([table, n]) => [table, Number(n)]));
  } finally {
    await client.end();
  }
}
