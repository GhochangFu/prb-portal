// The upload link of a file of the draft (R1-15): a signed PUT link for 1 key that the server
// chooses, a pending row and an audit event in the drive database, and no call to the store.
import { F1, J, PDF, sha } from '@prb/files/test-support';
import { describe, expect, it } from 'vitest';
import { UUID_V4 } from './helpers.js';
import {
  P1,
  P4,
  P7,
  SVC_MSP,
  SVC_N,
  T1,
  cand,
  draftRow,
  driveChanges,
  driveEvents,
  expectNothingWritten,
  fileDrive,
  fileRows,
  link,
  linkOf,
  objectExists,
  objectStore,
  putFile,
  saveSection,
  setClock,
  setSigningClock,
  startStore,
  stopStore,
  useFilesWorld,
  withDraft,
  type UploadLink,
} from './files-world.js';

const world = useFilesWorld();

const DBW = 'wbp_cons_2024';
const DOCS = 't_docs_2024';
const KEY_PATH = /^\/([^/]+)\/(files\/wbp_cons_2024\/([a-z2-7]{26}))$/;

// The values of the X-Amz-Date of a link (yyyymmddThhmmssZ) as a time.
function amzDate(url: URL): number {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(
    url.searchParams.get('X-Amz-Date') ?? '',
  );
  if (match === null) throw new Error('no X-Amz-Date');
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  return Date.UTC(year ?? 0, (month ?? 1) - 1, day, hour, minute, second);
}

// The key of the url of a link.
function keyOf(L: UploadLink): string {
  const match = KEY_PATH.exec(new URL(L.url).pathname);
  if (match?.[2] === undefined) throw new Error(`no key in ${new URL(L.url).pathname}`);
  return match[2];
}

// An error answer with exactly error and requestId.
function expectCode(res: { status: number; body: unknown; headers: unknown }, status: number) {
  expect(res.status).toBe(status);
  const body = res.body as { error: string; requestId: string };
  expect(Object.keys(body).sort()).toEqual(['error', 'requestId']);
  expect(body.requestId).toMatch(UUID_V4);
  return body.error;
}

describe('the upload link', () => {
  it('TC-R1-15-07 issues a signed PUT link and records it', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const draftBefore = await draftRow(w, DBW, p1.id);

    const res = await link(c, p1.cookie, DBW, 'photo', F1, { 'User-Agent': 'tc-r1-15-07' });
    expect(res.status, res.text).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const L = linkOf(res);
    expect(Object.keys(L).sort()).toEqual([
      'expiresAt',
      'headers',
      'method',
      'slot',
      'uploadId',
      'url',
    ]);
    expect(L.uploadId).toMatch(/^[a-z2-7]{26}$/);
    expect(L.slot).toBe('photo');
    expect(L.method).toBe('PUT');

    const url = new URL(L.url);
    expect(url.origin).toBe(process.env.FILES_S3_PUBLIC_ENDPOINT);
    const path = KEY_PATH.exec(url.pathname);
    expect(path?.[1]).toBe(objectStore().filesBucket);
    expect(path?.[3]).not.toBe(L.uploadId);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    const signed = url.searchParams.get('X-Amz-SignedHeaders')?.split(';') ?? [];
    expect(signed).toEqual(
      expect.arrayContaining(['content-length', 'content-type', 'x-amz-checksum-sha256']),
    );
    expect(L.headers).toStrictEqual({
      'Content-Type': 'image/jpeg',
      'Content-Length': '38211',
      'x-amz-checksum-sha256': sha(F1),
    });
    expect(Date.parse(L.expiresAt)).toBe(amzDate(url) + 300_000);
    const key = keyOf(L);
    // No value of the candidate in the key or the link.
    const text = L.url.toLowerCase();
    for (const value of [p1.id, p1.mobile, 'ananya', 'mondal', '1995-06-15', '19950615']) {
      expect(text, value).not.toContain(value.toLowerCase());
    }

    const rows = await fileRows(DBW, p1.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      candidate_id: p1.id,
      upload_id: L.uploadId,
      slot: 'photo',
      object_key: key,
      content_type: 'image/jpeg',
      size_bytes: 38211,
      sha256: sha(F1),
      config_version: 1,
      state: 'pending',
      refusal_code: null,
      checked_at: null,
      print_state: 'none',
    });
    expect((rows[0]?.issued_at as Date).toISOString()).toBe(T1);
    expect(await draftRow(w, DBW, p1.id)).toStrictEqual(draftBefore);

    const events = await driveEvents(w, DBW, 'application.file_link_issued');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_role: 'candidate',
      actor_id: p1.id,
      object_type: 'application_file',
      object_id: p1.id,
      device: 'tc-r1-15-07',
    });
    expect(events[0]?.new_value).toStrictEqual({
      slot: 'photo',
      uploadId: L.uploadId,
      contentType: 'image/jpeg',
      sizeBytes: 38211,
    });
    const changes = await driveChanges(w, DBW, 'application_file');
    expect(changes.map((row) => row.operation)).toEqual(['INSERT']);

    // The link makes no call to the store: the same answer with the store stopped.
    await stopStore();
    const again = await link(c, p1.cookie, DBW, 'photo', F1);
    expect(again.status, again.text).toBe(201);
    expect(Object.keys(linkOf(again)).sort()).toEqual(Object.keys(L).sort());
    await startStore();
  });

  it('TC-R1-15-08 issues links for the required documents', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p7 = await withDraft(w, c, P7, DOCS);
    expect((await saveSection(c, p7.cookie, DOCS, 'personal', 1, {})).status).toBe(200);
    const saved = await saveSection(c, p7.cookie, DOCS, 'service', 2, SVC_MSP);
    expect(saved.status, saved.text).toBe(200);

    const requests: [string, Uint8Array, string][] = [
      ['signature', J(350, 90, 20480), 'image/jpeg'],
      ['document.madhyamik_admit', PDF(204800), 'application/pdf'],
      ['document.caste_cert', PDF(102400), 'application/pdf'],
      ['document.msp_cert', PDF(307200), 'application/pdf'],
    ];
    const keys: string[] = [];
    for (const [slot, file, type] of requests) {
      const res = await link(c, p7.cookie, DOCS, slot, file);
      expect(res.status, `${slot} ${res.text}`).toBe(201);
      const L = linkOf(res);
      expect(L.slot).toBe(slot);
      expect(L.headers['Content-Type']).toBe(type);
      keys.push(new URL(L.url).pathname);
    }
    expect(new Set(keys).size).toBe(4);
    const rows = await fileRows(DOCS, p7.id);
    expect(rows.map((row) => [row.slot, row.state])).toEqual(
      requests.map(([slot]) => [slot, 'pending']),
    );
    expect(await driveEvents(w, DOCS, 'application.file_link_issued')).toHaveLength(4);
  });

  it('TC-R1-15-12 refuses an unknown slot and a document that is not needed', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1, DOCS);
    const saved = await saveSection(c, p1.cookie, DOCS, 'service', 1, SVC_N);
    expect(saved.status, saved.text).toBe(200);

    await expectNothingWritten(w, async () => {
      for (const slot of ['video', 'document', 'document.zz_unknown', 'Photo']) {
        const res = await link(c, p1.cookie, DOCS, slot, PDF(102400));
        expect(expectCode(res, 404), slot).toBe('slot_not_found');
      }
      for (const slot of ['document.caste_cert', 'document.msp_cert']) {
        const res = await link(c, p1.cookie, DOCS, slot, PDF(102400));
        expect(expectCode(res, 409), slot).toBe('document_not_needed');
      }
    });
  });

  it('TC-R1-15-13 needs a draft, a ready drive and an open window', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p4 = await cand(w, c, P4);
    const p1 = await withDraft(w, c, P1);

    await expectNothingWritten(w, async () => {
      // (a) no draft
      const a = await link(c, p4.cookie, DBW, 'photo', F1);
      expect(expectCode(a, 404)).toBe('draft_not_found');
      // (b) no such drive
      const b = await link(c, p1.cookie, 'zz_none_2024', 'photo', F1);
      expect(expectCode(b, 404)).toBe('drive_not_found');
    });

    // (c) the last second of the window
    const closesAt = '2024-04-05T23:59:59+05:30';
    setClock(w, closesAt);
    let cookie = await w.login(c, p1.mobile, p1.password);
    const at = await link(c, cookie, DBW, 'photo', F1);
    expect(at.status, at.text).toBe(201);

    await expectNothingWritten(w, async () => {
      // (d) 1 second after the close
      setClock(w, new Date(Date.parse(closesAt) + 1000).toISOString());
      cookie = await w.login(c, p1.mobile, p1.password);
      const d = await link(c, cookie, DBW, 'photo', F1);
      expect(expectCode(d, 409)).toBe('drive_not_open');
      // (e) 1 second before the open
      setClock(w, new Date(Date.parse('2024-03-07T00:00:01+05:30') - 1000).toISOString());
      cookie = await w.login(c, p1.mobile, p1.password);
      const e = await link(c, cookie, DBW, 'photo', F1);
      expect(expectCode(e, 409)).toBe('drive_not_open');
    });
  });

  it('TC-R1-15-18 the storage accepts only the signed request', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const L = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));

    // (a) the signed request
    expect((await putFile(L, F1)).status).toBe(200);
    // (b) another content type
    expect((await putFile(L, F1, { 'Content-Type': 'image/png' })).status).toBe(403);
    // (c) another length
    const other = J(138, 177, 20480);
    expect((await putFile(L, other, { 'Content-Length': String(other.length) })).status).toBe(403);
    // (d) a GET of the PUT link
    expect((await fetch(L.url)).status).toBe(403);
    // (e) the query of the link on another key
    const moved = new URL(L.url);
    const otherKey = `files/${DBW}/${'a'.repeat(26)}`;
    moved.pathname = `/${objectStore().filesBucket}/${otherKey}`;
    expect((await putFile({ ...L, url: moved.toString() }, F1)).status).toBe(403);
    expect(await objectExists(otherKey)).toBe(false);
    // (f) a link that was signed 301 s ago
    setSigningClock(c, new Date(Date.now() - 301_000));
    const L2 = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));
    expect((await putFile(L2, F1)).status).toBe(403);
    expect(await objectExists(keyOf(L2))).toBe(false);
  });

  it('TC-R1-15-19 an object has no public address', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const L = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));
    expect((await putFile(L, F1)).status).toBe(200);
    const { endpoint, filesBucket } = objectStore();

    // (a) a GET of the object with no signature
    expect((await fetch(`${endpoint}/${filesBucket}/${keyOf(L)}`)).status).toBe(403);
    // (b) a list of the bucket with no signature
    expect((await fetch(`${endpoint}/${filesBucket}`)).status).toBe(403);
    expect((await fetch(`${endpoint}/${filesBucket}?list-type=2`)).status).toBe(403);
  });
});
