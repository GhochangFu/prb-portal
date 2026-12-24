// R1-35 (docs/discovery/00-summary.md §5, point 8; design §16.1): a signed read link opens only the
// file that it was made for, and a file that did not pass the checks has no read link.
import { F1, F2 } from '@prb/files/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { expectError } from './account-world.js';
import {
  P1,
  P7,
  T1,
  confirm,
  expectNothingWritten,
  fileRows,
  link,
  linkOf,
  objectExists,
  objectStore,
  putFile,
  readLink,
  rootPut,
  setClock,
  up,
  useFilesWorld,
  withDraft,
} from './files-world.js';

const world = useFilesWorld();

const DBW = 'wbp_cons_2024';

// The url of the answer of a read link.
function urlOf(res: request.Response): string {
  expect(res.status, res.text).toBe(200);
  return (res.body as { url: string }).url;
}

// The key of a link (the path after the bucket).
function keyOf(url: string): string {
  return new URL(url).pathname.split('/').slice(2).join('/');
}

async function bytesOf(url: string): Promise<{ status: number; bytes: Buffer }> {
  const res = await fetch(url);
  return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
}

describe('the read link of a file', () => {
  it('TC-R1-35-11 the signed link of candidate A does not open the file of candidate B', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const a = await withDraft(w, c, P1);
    const b = await withDraft(w, c, P7);
    expect((await up(c, a.cookie, DBW, 'photo', F1)).status).toBe(200);
    expect((await up(c, b.cookie, DBW, 'photo', F2)).status).toBe(200);
    const urlA = urlOf(await readLink(c, a.cookie, DBW, 'photo'));
    const urlB = urlOf(await readLink(c, b.cookie, DBW, 'photo'));
    const keyB = String((await fileRows(DBW, b.id))[0]?.object_key);
    expect(keyOf(urlB)).toBe(keyB);
    expect(keyOf(urlA)).not.toBe(keyB);
    expect(await objectExists(keyB)).toBe(true);

    // The signature of the link of A with the key of the file of B.
    const moved = new URL(urlA);
    moved.pathname = `/${objectStore().filesBucket}/${keyB}`;
    const refused = await bytesOf(moved.toString());
    expect(refused.status).toBe(403);
    expect(refused.bytes.includes(Buffer.from(F2).subarray(0, 64))).toBe(false);

    // The links that are not changed.
    const ownA = await bytesOf(urlA);
    expect(ownA.status).toBe(200);
    expect(ownA.bytes.equals(Buffer.from(F1))).toBe(true);
    const ownB = await bytesOf(urlB);
    expect(ownB.status).toBe(200);
    expect(ownB.bytes.equals(Buffer.from(F2))).toBe(true);
  });

  it('TC-R1-35-12 an upload that is not confirmed or was refused has no read link', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const expectNoLink = (): Promise<void> =>
      expectNothingWritten(w, async () => {
        expectError(await readLink(c, p1.cookie, DBW, 'photo'), 404, 'file_not_found');
      });
    const states = async (): Promise<unknown[]> =>
      (await fileRows(DBW, p1.id)).map((row) => row.state);

    // Not confirmed: before the upload, and with the object in the store.
    const pending = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));
    await expectNoLink();
    expect((await putFile(pending, F1)).status).toBe(200);
    expect(await objectExists(keyOf(pending.url))).toBe(true);
    expect(await states()).toEqual(['pending']);
    await expectNoLink();

    // Refused: the object in the store is not the file of the request.
    const wrong = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));
    await rootPut(keyOf(wrong.url), F2, 'image/jpeg');
    const res = await confirm(c, p1.cookie, DBW, wrong.uploadId, 1);
    expect(res.status, res.text).toBe(422);
    expect(res.body).toMatchObject({ error: 'file_invalid', code: 'checksum_mismatch' });
    expect(await states()).toEqual(['pending', 'refused']);
    await expectNoLink();

    // The control: after the confirm of the first upload the same request gives the link.
    const confirmed = await confirm(c, p1.cookie, DBW, pending.uploadId, 1);
    expect(confirmed.status, confirmed.text).toBe(200);
    const url = urlOf(await readLink(c, p1.cookie, DBW, 'photo'));
    expect(keyOf(url)).toBe(keyOf(pending.url));
    expect((await bytesOf(url)).status).toBe(200);
  });
});
