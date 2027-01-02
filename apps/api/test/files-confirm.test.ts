// The confirm of an upload (R1-15): the API checks the stored object, records the file, adds 1 to
// the draft version in the same transaction, and adds the print job of a photo or a signature.
import { ENCRYPTED_PDF, F1, F2, PDF, sha } from '@prb/files/test-support';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { PrintQueueHolder } from '../src/application/print-queue.provider.js';
import { PRINT_QUEUE } from '../src/application/tokens.js';
import type { ApiApp } from './account-world.js';
import { eventsOf, expectError } from './account-world.js';
import { call } from './draft-world.js';
import {
  FILES,
  P1,
  P7,
  T1,
  confirm,
  draftRow,
  driveEvents,
  expectNothingWritten,
  fileDrive,
  fileRows,
  link,
  linkOf,
  objectStore,
  printJobs,
  putFile,
  readDraft,
  requestLink,
  rootPut,
  setClock,
  start,
  startStore,
  stopStore,
  up,
  useFilesWorld,
  withDraft,
  type UploadLink,
} from './files-world.js';

const world = useFilesWorld();

const DBW = 'wbp_cons_2024';
const DOCS = 't_docs_2024';
// The columns of a row of application_file (migration 0008): no name and no content of a file.
const FILE_COLUMNS = [
  'candidate_id',
  'checked_at',
  'config_version',
  'content_type',
  'id',
  'issued_at',
  'object_key',
  'print_key',
  'print_sha256',
  'print_size_bytes',
  'print_state',
  'refusal_code',
  'sha256',
  'size_bytes',
  'slot',
  'state',
  'upload_id',
];

// The key of the url of a link (the path after the bucket).
function keyOf(L: UploadLink): string {
  return new URL(L.url).pathname.split('/').slice(2).join('/');
}

// A file_invalid answer: exactly error, code, params and requestId.
function expectFileInvalid(
  res: request.Response,
  code: string,
  params: Record<string, unknown> = {},
): void {
  expect(res.status, res.text).toBe(422);
  expect(res.body).toStrictEqual({
    error: 'file_invalid',
    code,
    params,
    requestId: res.headers['x-request-id'],
  });
}

// LINK, then PUTF of the same file: the link.
async function linkAndPut(
  c: ApiApp,
  cookie: string,
  code: string,
  slot: string,
  file: Uint8Array,
): Promise<UploadLink> {
  const L = linkOf(await link(c, cookie, code, slot, file));
  const put = await putFile(L, file);
  expect(put.status).toBe(200);
  return L;
}

// The version of the draft of an answer.
function versionOf(res: request.Response): number {
  return (res.body as { version: number }).version;
}

describe('the confirm of an upload', () => {
  it('TC-R1-15-11 refuses a body of another form', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const L = await linkAndPut(c, p1.cookie, DBW, 'photo', F1);
    const good = { slot: 'photo', contentType: 'image/jpeg', sizeBytes: 38211, sha256: sha(F1) };
    const noSha = { slot: good.slot, contentType: good.contentType, sizeBytes: good.sizeBytes };
    // 42 'A', then 'B' (low bits set) and '=': 32 bytes, but not the canonical base64.
    const notCanonical = `${'A'.repeat(42)}B=`;
    const linkBodies: [string, unknown][] = [
      ['[]', []],
      ['no sha256', noSha],
      ['an extra key', { ...good, key: 'x' }],
      ['sizeBytes text', { ...good, sizeBytes: '38211' }],
      ['sizeBytes 38211.5', { ...good, sizeBytes: 38211.5 }],
      ['sizeBytes -1', { ...good, sizeBytes: -1 }],
      ['sha256 of 43 characters', { ...good, sha256: 'A'.repeat(43) }],
      ['sha256 not base64', { ...good, sha256: `${'!'.repeat(43)}=` }],
      ['sha256 of 31 bytes', { ...good, sha256: Buffer.alloc(31, 7).toString('base64') }],
      ['sha256 not canonical', { ...good, sha256: notCanonical }],
      ['slot of 200 characters', { ...good, slot: 'p'.repeat(200) }],
    ];
    const confirmPath = `${FILES(DBW)}/${L.uploadId}/confirm`;
    const confirmBodies: [string, unknown][] = [
      ['{"version":0}', { version: 0 }],
      ['{"version":"1"}', { version: '1' }],
      ['{"version":1,"x":1}', { version: 1, x: 1 }],
      ['{"version":1.5}', { version: 1.5 }],
      ['[]', []],
    ];
    // A body of 1025 bytes (a valid form with a padding key).
    const padded = (base: Record<string, unknown>): string => {
      const text = JSON.stringify({ ...base, pad: '' });
      return JSON.stringify({ ...base, pad: 'x'.repeat(1025 - text.length) });
    };

    await expectNothingWritten(w, async () => {
      const noBody = await call(c, 'post', FILES(DBW), { cookie: p1.cookie });
      expectError(noBody, 400, 'bad_request');
      for (const [label, body] of linkBodies) {
        const res = await requestLink(c, p1.cookie, DBW, body);
        expect(res.status, label).toBe(400);
        expectError(res, 400, 'bad_request');
      }
      const big = padded(good);
      expect(Buffer.byteLength(big)).toBe(1025);
      const tooLarge = await call(c, 'post', FILES(DBW), { cookie: p1.cookie, raw: big });
      expectError(tooLarge, 413, 'payload_too_large');

      const noConfirmBody = await call(c, 'post', confirmPath, { cookie: p1.cookie });
      expectError(noConfirmBody, 400, 'bad_request');
      for (const [label, body] of confirmBodies) {
        const res = await call(c, 'post', confirmPath, { cookie: p1.cookie, body });
        expect(res.status, label).toBe(400);
        expectError(res, 400, 'bad_request');
      }
      const bigConfirm = padded({ version: 1 });
      expect(Buffer.byteLength(bigConfirm)).toBe(1025);
      const confirmTooLarge = await call(c, 'post', confirmPath, {
        cookie: p1.cookie,
        raw: bigConfirm,
      });
      expectError(confirmTooLarge, 413, 'payload_too_large');
    });
    const rows = await fileRows(DBW, p1.id);
    expect(rows.map((row) => row.state)).toEqual(['pending']);
  });

  it('TC-R1-15-14 refuses a confirm after the close', async () => {
    const w = world();
    const closesAt = Date.parse('2024-04-05T23:59:59+05:30');
    setClock(w, new Date(closesAt - 60_000).toISOString());
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const L = await linkAndPut(c, p1.cookie, DBW, 'photo', F1);

    setClock(w, new Date(closesAt + 1000).toISOString());
    const cookie = await w.login(c, p1.mobile, p1.password);
    await expectNothingWritten(w, async () => {
      expectError(await confirm(c, cookie, DBW, L.uploadId, 1), 409, 'drive_not_open');
    });
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['pending']);
    expect(await driveEvents(w, DBW, 'application.file_added')).toEqual([]);
    expect(await printJobs()).toEqual([]);
  });

  it('TC-R1-15-20 checks and records the file and adds 1 to the draft version', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    expect((await draftRow(w, DBW, p1.id))?.version).toBe(1);
    const L = await linkAndPut(c, p1.cookie, DBW, 'photo', F1);

    const res = await confirm(c, p1.cookie, DBW, L.uploadId, 1);
    expect(res.status, res.text).toBe(200);
    expect(versionOf(res)).toBe(2);
    const files = (res.body as { files: Record<string, unknown>[] }).files;
    expect(files[0]).toMatchObject({
      slot: 'photo',
      state: 'checked',
      sizeBytes: 38211,
      contentType: 'image/jpeg',
      checkedAt: T1,
      limits: {
        contentTypes: ['image/jpeg'],
        minBytes: 10240,
        maxBytes: 51200,
        widthPx: 138,
        heightPx: 177,
      },
    });
    // The read of the draft gives the same view.
    const read = await readDraft(c, p1.cookie, DBW);
    expect(read.body).toStrictEqual(res.body);

    const rows = await fileRows(DBW, p1.id);
    expect(rows).toHaveLength(1);
    const row = rows[0] ?? {};
    // The row has only the key, the size, the type and the checksum of the file.
    expect(Object.keys(row).sort()).toEqual(FILE_COLUMNS);
    expect(row).toMatchObject({
      upload_id: L.uploadId,
      object_key: keyOf(L),
      content_type: 'image/jpeg',
      size_bytes: 38211,
      sha256: sha(F1),
      state: 'checked',
      refusal_code: null,
      print_state: 'none',
      print_key: null,
    });
    expect((row.checked_at as Date).toISOString()).toBe(T1);
    const draft = await draftRow(w, DBW, p1.id);
    expect(draft?.version).toBe(2);
    expect((draft?.updated_at as Date).toISOString()).toBe(T1);

    const events = await driveEvents(w, DBW, 'application.file_added');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_role: 'candidate',
      actor_id: p1.id,
      object_type: 'application_file',
      object_id: p1.id,
      old_value: null,
    });
    expect(events[0]?.new_value).toStrictEqual({
      slot: 'photo',
      uploadId: L.uploadId,
      contentType: 'image/jpeg',
      sizeBytes: 38211,
      sha256: sha(F1),
    });

    const jobs = await printJobs();
    expect(jobs).toHaveLength(1);
    const fileId = String(row.id);
    expect(jobs[0]?.name).toBe('print-copy');
    expect(jobs[0]?.data).toStrictEqual({ driveCode: 'wbp_cons_2024', fileId });
    expect(jobs[0]?.id).toBe(`print-wbp_cons_2024-${fileId}`);
    expect(jobs[0]?.opts).toMatchObject({
      attempts: 5,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
    });

    const checked = eventsOf(c, 'file_checked');
    expect(checked).toHaveLength(1);
    expect(checked[0]).toMatchObject({
      accountId: p1.id,
      driveCode: DBW,
      slot: 'photo',
      uploadId: L.uploadId,
      result: 'added',
    });

    // A second photo replaces the first: the old row is replaced, the version is 3.
    const second = await up(c, p1.cookie, DBW, 'photo', F2);
    expect(second.status, second.text).toBe(200);
    expect(versionOf(second)).toBe(3);
    const after = await fileRows(DBW, p1.id);
    expect(after.map((r) => r.state)).toEqual(['replaced', 'checked']);
    const added = await driveEvents(w, DBW, 'application.file_added');
    expect(added).toHaveLength(2);
    expect(added[1]?.old_value).toStrictEqual({ uploadId: L.uploadId });
  });

  it('TC-R1-15-26 a confirm before the upload can be tried again', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const L = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));

    await expectNothingWritten(w, async () => {
      expectFileInvalid(await confirm(c, p1.cookie, DBW, L.uploadId, 1), 'file_missing');
    });
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['pending']);
    expect(await driveEvents(w, DBW, 'application.file_refused')).toEqual([]);

    expect((await putFile(L, F1)).status).toBe(200);
    const res = await confirm(c, p1.cookie, DBW, L.uploadId, 1);
    expect(res.status, res.text).toBe(200);
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['checked']);
  });

  it('TC-R1-15-27 an upload ID of another candidate or drive is not found', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const p7 = await withDraft(w, c, P7);
    const started = await start(c, p1.cookie, DOCS);
    expect(started.status, started.text).toBe(201);
    const L1 = await linkAndPut(c, p1.cookie, DBW, 'photo', F1);

    await expectNothingWritten(w, async () => {
      // (a) another candidate
      expectError(await confirm(c, p7.cookie, DBW, L1.uploadId, 1), 404, 'upload_not_found');
      // (b) an ID with no row
      const none = 'a'.repeat(26);
      expectError(await confirm(c, p1.cookie, DBW, none, 1), 404, 'upload_not_found');
      // (c) not the form of an ID
      const path = encodeURIComponent('../x');
      expectError(await confirm(c, p1.cookie, DBW, path, 1), 404, 'upload_not_found');
      // (d) the right ID in another drive
      expectError(await confirm(c, p1.cookie, DOCS, L1.uploadId, 1), 404, 'upload_not_found');
    });
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['pending']);

    // (e) a refused upload ID: the stored code, no new row and no new audit row.
    const L2 = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));
    await rootPut(keyOf(L2), F2, 'image/jpeg');
    expectFileInvalid(await confirm(c, p1.cookie, DBW, L2.uploadId, 1), 'checksum_mismatch');
    await expectNothingWritten(w, async () => {
      expectFileInvalid(await confirm(c, p1.cookie, DBW, L2.uploadId, 1), 'checksum_mismatch');
    });
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['pending', 'refused']);
  });

  it('TC-R1-174-20, 21 a PDF that needs a password is refused; a copy that opens is accepted', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p7 = await withDraft(w, c, P7, DOCS);
    const slot = 'document.madhyamik_admit';
    const locked = ENCRYPTED_PDF(6, 'user', 150_000);
    const L = await linkAndPut(c, p7.cookie, DOCS, slot, locked);
    expectFileInvalid(await confirm(c, p7.cookie, DOCS, L.uploadId, 1), 'password_protected');
    // The same confirm again: the stored code, no write.
    await expectNothingWritten(w, async () => {
      expectFileInvalid(await confirm(c, p7.cookie, DOCS, L.uploadId, 1), 'password_protected');
    });
    expect(await fileRows(DOCS, p7.id)).toMatchObject([
      { slot, state: 'refused', refusal_code: 'password_protected' },
    ]);
    const events = await driveEvents(w, DOCS, 'application.file_refused');
    expect(events.map((event) => event.new_value)).toEqual([
      { slot, uploadId: L.uploadId, code: 'password_protected' },
    ]);
    expect(
      eventsOf(c, 'file_refused').map((line) => [line.slot, line.uploadId, line.code]),
    ).toContainEqual([slot, L.uploadId, 'password_protected']);

    // The refusal did not change the draft. A PDF that only limits print and copy is accepted.
    const next = await linkAndPut(c, p7.cookie, DOCS, slot, ENCRYPTED_PDF(6, 'owner', 150_000));
    const res = await confirm(c, p7.cookie, DOCS, next.uploadId, 1);
    expect(res.status, res.text).toBe(200);
    expect((await fileRows(DOCS, p7.id)).map((row) => row.state)).toEqual(['refused', 'checked']);
  });

  it('TC-R1-15-28 a confirm after 1800 s is refused', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const L = await linkAndPut(c, p1.cookie, DBW, 'photo', F1);
    const L2 = await linkAndPut(c, p1.cookie, DBW, 'photo', F2);

    setClock(w, new Date(Date.parse(T1) + 1_800_000).toISOString());
    let cookie = await w.login(c, p1.mobile, p1.password);
    const at = await confirm(c, cookie, DBW, L.uploadId, 1);
    expect(at.status, at.text).toBe(200);

    setClock(w, new Date(Date.parse(T1) + 1_801_000).toISOString());
    cookie = await w.login(c, p1.mobile, p1.password);
    await expectNothingWritten(w, async () => {
      expectError(await confirm(c, cookie, DBW, L2.uploadId, 2), 409, 'upload_expired');
    });
    const rows = await fileRows(DBW, p1.id);
    expect(rows.map((row) => [row.upload_id, row.state])).toEqual([
      [L.uploadId, 'checked'],
      [L2.uploadId, 'pending'],
    ]);
    expect(await driveEvents(w, DBW, 'application.file_added')).toHaveLength(1);
  });

  it('TC-R1-15-28 after 1800 s a checked, replaced or refused upload still gives its answer', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    // L0 checked at T1, then replaced by L at T1 + 1800 s. L3 refused at T1.
    const L0 = await linkAndPut(c, p1.cookie, DBW, 'photo', F1);
    expect((await confirm(c, p1.cookie, DBW, L0.uploadId, 1)).status).toBe(200);
    const L = await linkAndPut(c, p1.cookie, DBW, 'photo', F2);
    const L3 = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));
    await rootPut(keyOf(L3), F2, 'image/jpeg');
    expectFileInvalid(await confirm(c, p1.cookie, DBW, L3.uploadId, 2), 'checksum_mismatch');

    setClock(w, new Date(Date.parse(T1) + 1_800_000).toISOString());
    let cookie = await w.login(c, p1.mobile, p1.password);
    const at = await confirm(c, cookie, DBW, L.uploadId, 2);
    expect(at.status, at.text).toBe(200);
    expect(versionOf(at)).toBe(3);

    setClock(w, new Date(Date.parse(T1) + 3_700_000).toISOString());
    cookie = await w.login(c, p1.mobile, p1.password);
    await expectNothingWritten(w, async () => {
      const checked = await confirm(c, cookie, DBW, L.uploadId, 3);
      expect(checked.status, checked.text).toBe(200);
      expect(versionOf(checked)).toBe(3);
      const replaced = await confirm(c, cookie, DBW, L0.uploadId, 3);
      expect(replaced.status, replaced.text).toBe(200);
      expect(versionOf(replaced)).toBe(3);
      expectFileInvalid(await confirm(c, cookie, DBW, L3.uploadId, 3), 'checksum_mismatch');
    });
    const rows = await fileRows(DBW, p1.id);
    expect(rows.map((row) => [row.upload_id, row.state])).toEqual([
      [L0.uploadId, 'replaced'],
      [L.uploadId, 'checked'],
      [L3.uploadId, 'refused'],
    ]);
  });

  it('TC-R1-15-47 a document gets no print job', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p7 = await withDraft(w, c, P7, DOCS);

    const res = await up(c, p7.cookie, DOCS, 'document.madhyamik_admit', PDF(204800));
    expect(res.status, res.text).toBe(200);
    const rows = await fileRows(DOCS, p7.id);
    expect(rows.map((row) => [row.slot, row.state, row.print_state])).toEqual([
      ['document.madhyamik_admit', 'checked', 'none'],
    ]);
    expect(await printJobs()).toEqual([]);
  });

  it('L5 print_job_not_queued: a print job that is not queued does not change the answer', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const L = await linkAndPut(c, p1.cookie, DBW, 'photo', F1);
    const prints = c.app.get<PrintQueueHolder>(PRINT_QUEUE, { strict: false });
    const add = vi.spyOn(prints, 'add').mockRejectedValue(new Error('queue down'));

    const res = await confirm(c, p1.cookie, DBW, L.uploadId, 1);
    expect(res.status, res.text).toBe(200);
    expect(versionOf(res)).toBe(2);
    expect(add).toHaveBeenCalledTimes(1);
    const rows = await fileRows(DBW, p1.id);
    expect(rows.map((row) => row.state)).toEqual(['checked']);
    const fileId = String(rows[0]?.id);
    expect(add).toHaveBeenCalledWith({ driveCode: DBW, fileId });
    expect(await printJobs()).toEqual([]);
    expect(await driveEvents(w, DBW, 'application.file_added')).toHaveLength(1);

    const lines = eventsOf(c, 'print_job_not_queued');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 40,
      accountId: p1.id,
      driveCode: DBW,
      slot: 'photo',
      uploadId: L.uploadId,
      fileId,
      errorName: 'Error',
    });
    expect(JSON.stringify(lines[0])).not.toContain('queue down');
    expect(eventsOf(c, 'file_checked')).toHaveLength(1);
  });

  it('TC-R1-15-29 a storage that does not answer gives 503', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const L = await linkAndPut(c, p1.cookie, DBW, 'photo', F1);

    await stopStore();
    await expectNothingWritten(w, async () => {
      const res = await confirm(c, p1.cookie, DBW, L.uploadId, 1);
      expectError(res, 503, 'storage_unavailable');
      expect(res.headers['retry-after']).toBe('30');
    });
    const lines = eventsOf(c, 'file_storage_unavailable');
    expect(lines).toHaveLength(1);
    expect(lines[0]?.errorName).toBe('FileStorageError');
    const host = new URL(objectStore().endpoint).host;
    const port = new URL(objectStore().endpoint).port;
    const text = JSON.stringify(lines[0]);
    expect(text).not.toContain(host);
    expect(text).not.toContain(`:${port}`);
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['pending']);

    await startStore();
    const again = await confirm(c, p1.cookie, DBW, L.uploadId, 1);
    expect(again.status, again.text).toBe(200);
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['checked']);
  });
});
