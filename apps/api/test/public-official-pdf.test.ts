// The public side of the official PDF (R1-131): its facts in the list of the advertisements, and the
// route that gives a short signed link. Neither shows a key, a checksum or a person.
import { seedPublishStaff } from '@prb/drive-config/test-support';
import type { PublicAdvertisementsResponse } from '@prb/eligibility';
import { newObjectKey, newUploadId } from '@prb/files';
import { PDF, sha } from '@prb/files/test-support';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FileStoreHolder } from '../src/application/file-store.provider.js';
import { eventsOf, expectError, type ApiApp } from './account-world.js';
import { publishDb, setClock } from './drive-list-world.js';
import { C0U, C3, clearCache } from './public-drives-world.js';
import { useSubmitWorld } from './submit-world.js';

const ADS = '/candidate/v1/public/advertisements';
const CODE = 'kp_cons_2024';
const FILE = PDF(4000);

const world = useSubmitWorld();
let objects: StartedObjectStore;
const saved = new Map<string, string | undefined>();

function setEnv(name: string, value: string): void {
  if (!saved.has(name)) saved.set(name, process.env[name]);
  process.env[name] = value;
}

beforeAll(async () => {
  objects = await startObjectStore();
});

beforeEach(async () => {
  setEnv('FILES_S3_BUCKET', objects.filesBucket);
  setEnv('FILES_S3_ENDPOINT', objects.endpoint);
  setEnv('FILES_S3_PUBLIC_ENDPOINT', objects.endpoint);
  setEnv('FILES_S3_REGION', objects.region);
  setEnv('FILES_S3_ACCESS_KEY_ID', objects.filesKeys.accessKeyId);
  setEnv('FILES_S3_SECRET_ACCESS_KEY', objects.filesKeys.secretAccessKey);
  await world().pg.guardOff('prb_central', (c) => c.query('delete from public.drive_official_pdf'));
});

afterAll(async () => {
  for (const [name, value] of saved) {
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  }
  await objects.stop();
});

/** A PDF of the drive in the store and in the table. */
async function seedPdf(
  driveCode: string,
  state: 'waiting' | 'public' | 'removed',
): Promise<string> {
  const at = new Date(C0U);
  const staff = await seedPublishStaff(publishDb(), at);
  const uploadId = newUploadId();
  const key = newObjectKey(driveCode);
  const { store } = new FileStoreHolder().get();
  const link = await store.presignPut({
    key,
    contentType: 'application/pdf',
    sizeBytes: FILE.length,
    sha256: sha(FILE),
  });
  const put = await fetch(link.url, { method: 'PUT', body: FILE, headers: link.headers });
  expect(put.status).toBe(200);
  const approved = state === 'public';
  const removed = state === 'removed';
  await world().pg.guardOff('prb_central', (c) =>
    c.query(
      'insert into public.drive_official_pdf (drive_code, upload_id, object_key, size_bytes, sha256, state, uploaded_by, issued_at, checked_at, approved_by, approved_at, ended_by, ended_at, end_reason) values ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10, $11, $12, $13)',
      [
        driveCode,
        uploadId,
        key,
        FILE.length,
        sha(FILE),
        state,
        staff.preparer,
        at,
        approved ? staff.approver : null,
        approved ? at : null,
        removed ? staff.approver : null,
        removed ? at : null,
        removed ? 'HIDDEN reason' : null,
      ],
    ),
  );
  return uploadId;
}

const get = (c: ApiApp, path: string, ip?: string): Promise<request.Response> =>
  c.send('get', path, { origin: null, ...(ip === undefined ? {} : { ip }) });
const open = (c: ApiApp, code: string, ip?: string): Promise<request.Response> =>
  get(c, `${ADS}/${code}/official-pdf`, ip);

describe('R1-131 the public official PDF', () => {
  it('TC-R1-131-20 the facts of the public PDF only', async () => {
    const w = world();
    setClock(w, C3);
    await seedPdf('wbp_si_2024', 'waiting');
    await seedPdf('wbp_cons_2024', 'removed');
    const uploadId = await seedPdf(CODE, 'public');
    const c = await w.c();
    await clearCache(c);
    const list = await get(c, ADS);
    const { advertisements } = list.body as PublicAdvertisementsResponse;
    const found = Object.fromEntries(advertisements.map((ad) => [ad.driveCode, ad.officialPdf]));
    expect(found).toEqual({
      kp_si_2023: null,
      wbp_si_2024: null,
      wbp_cons_2024: null,
      [CODE]: { sizeBytes: FILE.length, publishedAt: C0U },
    });
    for (const text of ['files/', uploadId, sha(FILE), 'HIDDEN']) {
      expect(list.text).not.toContain(text);
    }
  });

  it('TC-R1-131-22 a link with a short life gives the file, with no cookie', async () => {
    const w = world();
    setClock(w, C3);
    await seedPdf(CODE, 'public');
    const c = await w.c();
    await clearCache(c);
    const res = await open(c, CODE);
    expect(res.status, res.text).toBe(200);
    expect(Object.keys(res.body as object).sort()).toEqual(['expiresAt', 'url']);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['set-cookie']).toBeUndefined();
    const { url } = res.body as { url: string };
    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('60');
    const file = await fetch(url);
    expect(sha(new Uint8Array(await file.arrayBuffer()))).toBe(sha(FILE));
    expect(file.headers.get('content-disposition')).toBe(`attachment; filename="${CODE}.pdf"`);
    expect(file.headers.get('content-type')).toBe('application/pdf');
  });

  it('TC-R1-131-23 no public PDF: 404 with the same body for each cause', async () => {
    const w = world();
    setClock(w, C3);
    await seedPdf('wbp_si_2024', 'waiting');
    await seedPdf('wbp_cons_2024', 'removed');
    // A drive with a public PDF that has no published version.
    await w.pg.guardOff('prb_central', (client) =>
      client.query(
        "insert into public.drive_database (drive_code, host, port, database_name, state) values ('t_hidden', 'localhost', 5432, 'prb_drive_t_hidden', 'ready') on conflict do nothing",
      ),
    );
    await seedPdf('t_hidden', 'public');
    const c = await w.c();
    await clearCache(c);
    for (const code of [
      'wbp_si_2024',
      'wbp_cons_2024',
      'kp_si_2023',
      't_hidden',
      'no_drive',
      "x'--",
      '__proto__',
    ]) {
      expectError(await open(c, encodeURIComponent(code)), 404, 'file_not_found');
    }
  });

  it('TC-R1-131-24 the limit of 1 address, and store settings that are not correct', async () => {
    const w = world();
    setClock(w, C3);
    await seedPdf(CODE, 'public');
    const c = await w.c();
    await clearCache(c);
    let last = await open(c, CODE, '203.0.113.77');
    for (let n = 0; n < 200 && last.status === 200; n += 1)
      last = await open(c, CODE, '203.0.113.77');
    expectError(last, 429, 'too_many_requests');

    setEnv('FILES_S3_BUCKET', '');
    const bad = await w.c();
    const res = await open(bad, CODE);
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ error: 'storage_unavailable' });
    expect(res.text).not.toContain('FILES_');
    expect(eventsOf(bad, 'public_pdf_storage_unavailable')).toHaveLength(1);
    expect((await bad.send('post', `${ADS}/${CODE}/official-pdf`)).status).toBe(404);
  });
});
