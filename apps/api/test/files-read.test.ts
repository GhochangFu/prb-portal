// The read link of a file of the draft (R1-15): a signed GET link for 60 s after a permission
// check, only for a checked file of the account of the session and a slot that the saved answers
// require. The read writes nothing. The view of the draft has no key, link, upload ID or checksum.
import { F1, F2, PDF, sha } from '@prb/files/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { expectError, type ApiApp } from './account-world.js';
import { SVC_E } from './draft-world.js';
import {
  P1,
  P7,
  SVC_N,
  T1,
  expectNothingWritten,
  fileDrive,
  fileRows,
  readDraft,
  readLink,
  saveSection,
  setClock,
  setSigningClock,
  up,
  useFilesWorld,
  withDraft,
} from './files-world.js';

const world = useFilesWorld();

const DBW = 'wbp_cons_2024';
const DOCS = 't_docs_2024';
// The document of TC-R1-15-37 (50 KB to 500 KB, PDF or JPEG).
const EXSM_PDF = PDF(102400);

// The read link of an answer.
interface ReadLink {
  slot: string;
  url: string;
  expiresAt: string;
}

function readLinkOf(res: request.Response): ReadLink {
  expect(res.status, res.text).toBe(200);
  return res.body as ReadLink;
}

// The bytes and the content type of a GET of the url.
async function fetchBytes(
  url: string,
): Promise<{ status: number; type: string | null; bytes: Uint8Array }> {
  const res = await fetch(url);
  return {
    status: res.status,
    type: res.headers.get('content-type'),
    bytes: new Uint8Array(await res.arrayBuffer()),
  };
}

// The version of the draft of an answer.
function versionOf(res: request.Response): number {
  expect(res.status, res.text).toBe(200);
  return (res.body as { version: number }).version;
}

// The slot and the state of each file of a view.
function filesOf(res: request.Response): [string, string][] {
  expect(res.status, res.text).toBe(200);
  const files = (res.body as { files: { slot: string; state: string }[] }).files;
  return files.map((file) => [file.slot, file.state]);
}

// The answer of fn; fn writes nothing.
async function noWrite<T>(w: ReturnType<typeof world>, fn: () => Promise<T>): Promise<T> {
  const out: { value?: T } = {};
  await expectNothingWritten(w, async () => {
    out.value = await fn();
  });
  if (out.value === undefined) throw new Error('no answer');
  return out.value;
}

// UP of a file: 200.
async function upOk(
  c: ApiApp,
  cookie: string,
  code: string,
  slot: string,
  file: Uint8Array,
): Promise<number> {
  const res = await up(c, cookie, code, slot, file);
  return versionOf(res);
}

describe('the read link of a file', () => {
  it('TC-R1-15-38 gives a signed GET link for 60 s', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    await upOk(c, p1.cookie, DBW, 'photo', F1);

    const before = Date.now();
    const res = await noWrite(w, () => readLink(c, p1.cookie, DBW, 'photo'));
    const after = Date.now();
    expect(res.headers['cache-control']).toBe('no-store');
    const L = readLinkOf(res);
    expect(Object.keys(L).sort()).toEqual(['expiresAt', 'slot', 'url']);
    expect(L.slot).toBe('photo');
    const url = new URL(L.url);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('60');
    // A photo shows inline (planner decision P15).
    expect(url.searchParams.get('response-content-disposition')).toBeNull();
    const expiresAt = Date.parse(L.expiresAt);
    expect(new Date(expiresAt).toISOString()).toBe(L.expiresAt);
    expect(expiresAt).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000 + 60_000);
    expect(expiresAt).toBeLessThanOrEqual(after + 60_000);

    const got = await fetchBytes(L.url);
    expect(got.status).toBe(200);
    expect(got.type).toBe('image/jpeg');
    expect(Buffer.from(got.bytes).equals(Buffer.from(F1))).toBe(true);

    // A link signed 61 s ago has expired.
    setSigningClock(c, new Date(Date.now() - 61_000));
    const old = readLinkOf(await noWrite(w, () => readLink(c, p1.cookie, DBW, 'photo')));
    expect((await fetchBytes(old.url)).status).toBe(403);
  });

  it('TC-R1-15-39 gives a link only for a checked file of the session account', async () => {
    const w = world();
    const closesAt = Date.parse('2024-04-05T23:59:59+05:30');
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const p7 = await withDraft(w, c, P7);
    await upOk(c, p1.cookie, DBW, 'photo', F1);

    await expectNothingWritten(w, async () => {
      // (a) P7 never gets the file of P1.
      expectError(await readLink(c, p7.cookie, DBW, 'photo'), 404, 'file_not_found');
      // (b) No file of the slot.
      expectError(await readLink(c, p1.cookie, DBW, 'signature'), 404, 'file_not_found');
      // (c) Not a slot; a document that is not in the configuration.
      expectError(await readLink(c, p1.cookie, DBW, 'video'), 404, 'slot_not_found');
      expectError(await readLink(c, p1.cookie, DBW, 'document.nope'), 404, 'slot_not_found');
      // (d) No session.
      expectError(await readLink(c, undefined, DBW, 'photo'), 401, 'unauthorized');
    });

    // (e) The read works after the close.
    setClock(w, new Date(closesAt + 1000).toISOString());
    const cookie = await w.login(c, p1.mobile, p1.password);
    const res = await noWrite(w, () => readLink(c, cookie, DBW, 'photo'));
    expect(readLinkOf(res).slot).toBe('photo');
  });

  it('TC-R1-15-37 a document shows only while the answers require it', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1, DOCS);
    let version = versionOf(await saveSection(c, p1.cookie, DOCS, 'service', 1, SVC_N));

    // (a)
    expect(filesOf(await readDraft(c, p1.cookie, DOCS))).toEqual([
      ['photo', 'missing'],
      ['signature', 'missing'],
      ['document.madhyamik_admit', 'missing'],
    ]);

    // (b)
    versionOf(await saveSection(c, p1.cookie, DOCS, 'service', version, SVC_E));
    expect(filesOf(await readDraft(c, p1.cookie, DOCS))).toEqual([
      ['photo', 'missing'],
      ['signature', 'missing'],
      ['document.madhyamik_admit', 'missing'],
      ['document.exsm_cert', 'missing'],
    ]);

    // (c)
    version = await upOk(c, p1.cookie, DOCS, 'document.exsm_cert', EXSM_PDF);
    version = versionOf(await saveSection(c, p1.cookie, DOCS, 'service', version, SVC_N));
    expect(filesOf(await readDraft(c, p1.cookie, DOCS))).toEqual([
      ['photo', 'missing'],
      ['signature', 'missing'],
      ['document.madhyamik_admit', 'missing'],
    ]);
    await expectNothingWritten(w, async () => {
      const res = await readLink(c, p1.cookie, DOCS, 'document.exsm_cert');
      expectError(res, 404, 'file_not_found');
      // A document of the configuration that the answers do not require, with no file.
      expectError(await readLink(c, p1.cookie, DOCS, 'document.caste_cert'), 404, 'file_not_found');
    });
    const rows = await fileRows(DOCS, p1.id);
    expect(rows.map((row) => [row.slot, row.state])).toEqual([['document.exsm_cert', 'checked']]);

    // (d)
    versionOf(await saveSection(c, p1.cookie, DOCS, 'service', version, SVC_E));
    expect(filesOf(await readDraft(c, p1.cookie, DOCS))).toEqual([
      ['photo', 'missing'],
      ['signature', 'missing'],
      ['document.madhyamik_admit', 'missing'],
      ['document.exsm_cert', 'checked'],
    ]);
    // The link of a document is a download (planner decision P15).
    const L = readLinkOf(await readLink(c, p1.cookie, DOCS, 'document.exsm_cert'));
    expect(new URL(L.url).searchParams.get('response-content-disposition')).toBe('attachment');
    const got = await fetchBytes(L.url);
    expect(got.status).toBe(200);
    expect(got.type).toBe('application/pdf');
    expect(Buffer.from(got.bytes).equals(Buffer.from(EXSM_PDF))).toBe(true);
  });

  it('TC-R1-15-40 the draft view has no key, link, upload ID or checksum', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    // The state after TC-R1-15-31: F1, then F2 replaces it.
    await upOk(c, p1.cookie, DBW, 'photo', F1);
    await upOk(c, p1.cookie, DBW, 'photo', F2);
    const rows = await fileRows(DBW, p1.id);
    expect(rows.map((row) => row.state)).toEqual(['replaced', 'checked']);

    const res = await readDraft(c, p1.cookie, DBW);
    expect(res.status, res.text).toBe(200);
    const text = res.text;
    expect(text).not.toContain('files/');
    expect(text.toLowerCase()).not.toContain('x-amz-');
    for (const row of rows) {
      expect(text).not.toContain(String(row.upload_id));
      expect(text).not.toContain(String(row.object_key));
    }
    expect(text).not.toContain(sha(F1));
    expect(text).not.toContain(sha(F2));
    expect(filesOf(res)).toContainEqual(['photo', 'checked']);
  });
});
