// The checks of a confirm (R1-15, planner decision P6): the API reads the stored object and checks
// its size, its checksum, its type (from the bytes), that it can be read, and its pixel size, with
// the limits of the slot of the version of the draft. Each case: a link for the declared values,
// then the test writes the stored bytes with the root keys of the store (ROOTPUT).
import {
  BOMB,
  F1,
  F2,
  GIF,
  HTML,
  J,
  JC,
  JP,
  JX,
  NOSOF,
  PDF,
  PNG,
  SVG,
  TRUNC,
  WEBP,
  ZIP,
  sha,
} from '@prb/files/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import {
  P1,
  P7,
  T1,
  confirm,
  draftRow,
  driveEvents,
  fileDrive,
  fileRows,
  linkOf,
  objectStore,
  printJobs,
  readDraft,
  requestLink,
  rootPut,
  setClock,
  up,
  useFilesWorld,
  withDraft,
  type UploadLink,
} from './files-world.js';
import type { ProfileWorld } from './profile-world.js';

const world = useFilesWorld();

const DBW = 'wbp_cons_2024';
const DOCS = 't_docs_2024';
const OLD = 't_sign_old_2024';
const ADMIT = 'document.madhyamik_admit';
const MB = 1024 * 1024;

// The key of the url of a link (the path after the bucket).
function keyOf(L: UploadLink): string {
  return new URL(L.url).pathname.split('/').slice(2).join('/');
}

// The declared type of a slot.
function typeOfSlot(slot: string): string {
  return slot.startsWith('document.') ? 'application/pdf' : 'image/jpeg';
}

// A link for the declared file, then ROOTPUT of the stored bytes at its key.
async function stored(
  c: ApiApp,
  cookie: string,
  code: string,
  slot: string,
  declared: Uint8Array,
  bytes: Uint8Array = declared,
): Promise<UploadLink> {
  const contentType = typeOfSlot(slot);
  const body = { slot, contentType, sizeBytes: declared.length, sha256: sha(declared) };
  const L = linkOf(await requestLink(c, cookie, code, body));
  await rootPut(keyOf(L), bytes, contentType);
  return L;
}

// CONF with the current version of the draft.
async function confirmNow(
  c: ApiApp,
  cookie: string,
  code: string,
  L: UploadLink,
): Promise<request.Response> {
  const draft = await readDraft(c, cookie, code);
  expect(draft.status, draft.text).toBe(200);
  return confirm(c, cookie, code, L.uploadId, (draft.body as { version: number }).version);
}

// A file_invalid answer: exactly error, code, params and requestId.
function expectFileInvalid(
  res: request.Response,
  code: string,
  params: Record<string, unknown>,
  label: string,
): void {
  expect(res.status, `${label} ${res.text}`).toBe(422);
  expect(res.body, label).toStrictEqual({
    error: 'file_invalid',
    code,
    params,
    requestId: res.headers['x-request-id'],
  });
}

// The state and the refusal code of the row of an upload.
async function rowOf(code: string, accountId: string, uploadId: string) {
  const row = (await fileRows(code, accountId)).find((r) => r.upload_id === uploadId);
  return [row?.state, row?.refusal_code];
}

// The application.file_refused rows of a drive: new_value of each.
async function refusals(w: ProfileWorld, code: string): Promise<unknown[]> {
  return (await driveEvents(w, code, 'application.file_refused')).map((row) => row.new_value);
}

describe('the checks of a confirm', () => {
  it('TC-R1-15-21 checks the size at each boundary', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);

    for (const size of [10240, 51200]) {
      const L = await stored(c, p1.cookie, DBW, 'photo', J(138, 177, size));
      const res = await confirmNow(c, p1.cookie, DBW, L);
      expect(res.status, `${String(size)} ${res.text}`).toBe(200);
    }
    const version = (await draftRow(w, DBW, p1.id))?.version;
    expect(version).toBe(3);

    const cases: [number, number][] = [
      [10240, 10239],
      [51200, 51201],
    ];
    const refused: unknown[] = [];
    for (const [declared, actual] of cases) {
      const L = await stored(
        c,
        p1.cookie,
        DBW,
        'photo',
        J(138, 177, declared),
        J(138, 177, actual),
      );
      const res = await confirmNow(c, p1.cookie, DBW, L);
      expectFileInvalid(
        res,
        'size_mismatch',
        { sizeBytes: actual, expectedBytes: declared },
        String(actual),
      );
      expect(await rowOf(DBW, p1.id, L.uploadId)).toEqual(['refused', 'size_mismatch']);
      refused.push({ slot: 'photo', uploadId: L.uploadId, code: 'size_mismatch' });
    }
    expect(await refusals(w, DBW)).toStrictEqual(refused);
    expect((await draftRow(w, DBW, p1.id))?.version).toBe(version);
  });

  it('TC-R1-15-22 checks the exact pixel size', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, OLD);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const photo = { expectedWidthPx: 138, expectedHeightPx: 177 };

    const photos: [number, number, boolean][] = [
      [137, 177, false],
      [139, 177, false],
      [138, 176, false],
      [138, 178, false],
      [177, 138, false],
      [138, 177, true],
    ];
    for (const [width, height, ok] of photos) {
      const label = `photo ${String(width)} x ${String(height)}`;
      const res = await up(c, p1.cookie, DBW, 'photo', J(width, height, 20480));
      if (ok) {
        expect(res.status, `${label} ${res.text}`).toBe(200);
        continue;
      }
      expectFileInvalid(
        res,
        'wrong_dimensions',
        { widthPx: width, heightPx: height, ...photo },
        label,
      );
    }
    const wrongSignature = await up(c, p1.cookie, DBW, 'signature', J(350, 63, 10240));
    expectFileInvalid(
      wrongSignature,
      'wrong_dimensions',
      { widthPx: 350, heightPx: 63, expectedWidthPx: 350, expectedHeightPx: 90 },
      'signature 350 x 63',
    );
    const signature = await up(c, p1.cookie, DBW, 'signature', J(350, 90, 10240));
    expect(signature.status, signature.text).toBe(200);

    // The older form: 350 x 63.
    const p1Old = await withDraft(w, c, P1, OLD);
    const old = await up(c, p1Old.cookie, OLD, 'signature', J(350, 63, 10240));
    expect(old.status, old.text).toBe(200);
  });

  it('TC-R1-15-23 takes the type from the bytes', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const p7 = await withDraft(w, c, P7, DOCS);

    const photos: [string, Uint8Array][] = [
      ['PNG', PNG(138, 177, 20480)],
      ['GIF', GIF(138, 177, 20480)],
      ['WEBP', WEBP(138, 177, 20480)],
      ['PDF', PDF(20480)],
      ['SVG', SVG(20480)],
      ['HTML', HTML(20480)],
      ['ZIP', ZIP(20480)],
    ];
    for (const [label, file] of photos) {
      const L = await stored(c, p1.cookie, DBW, 'photo', file);
      const res = await confirmNow(c, p1.cookie, DBW, L);
      expectFileInvalid(res, 'wrong_type', { expected: 'image/jpeg' }, label);
      expect(await rowOf(DBW, p1.id, L.uploadId)).toEqual(['refused', 'wrong_type']);
    }
    const documents: [string, Uint8Array][] = [
      ['JPEG', J(800, 1000, 204800)],
      ['HTML', HTML(204800)],
      ['ZIP', ZIP(204800)],
    ];
    for (const [label, file] of documents) {
      const L = await stored(c, p7.cookie, DOCS, ADMIT, file);
      const res = await confirmNow(c, p7.cookie, DOCS, L);
      expectFileInvalid(res, 'wrong_type', { expected: 'application/pdf' }, label);
      expect(await rowOf(DOCS, p7.id, L.uploadId)).toEqual(['refused', 'wrong_type']);
    }
    expect(await printJobs()).toEqual([]);
  });

  it('TC-R1-15-24 refuses a file that cannot be read', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const p7 = await withDraft(w, c, P7, DOCS);

    for (const [label, file] of [
      ['TRUNC', TRUNC],
      ['NOSOF', NOSOF],
    ] as const) {
      const L = await stored(c, p1.cookie, DBW, 'photo', file);
      expectFileInvalid(await confirmNow(c, p1.cookie, DBW, L), 'unreadable', {}, label);
    }

    // BOMB: the check reads only the headers (3 runs).
    const before = process.memoryUsage().heapUsed;
    for (let run = 1; run <= 3; run += 1) {
      const L = await stored(c, p1.cookie, DBW, 'photo', BOMB);
      expectFileInvalid(
        await confirmNow(c, p1.cookie, DBW, L),
        'unreadable',
        {},
        `BOMB ${String(run)}`,
      );
    }
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(50 * MB);

    // A PDF with no %%EOF.
    const noEof = PDF(204800);
    noEof.set(new TextEncoder().encode('xxxxx'), noEof.length - 5);
    const L = await stored(c, p7.cookie, DOCS, ADMIT, noEof);
    expectFileInvalid(await confirmNow(c, p7.cookie, DOCS, L), 'unreadable', {}, 'no %%EOF');
    expect(await rowOf(DOCS, p7.id, L.uploadId)).toEqual(['refused', 'unreadable']);
    expect((await fileRows(DBW, p1.id)).map((row) => row.refusal_code)).toEqual(
      Array<string>(5).fill('unreadable'),
    );
  });

  it('TC-R1-15-25 refuses another checksum', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);

    const L = await stored(c, p1.cookie, DBW, 'photo', F1, F2);
    expectFileInvalid(await confirmNow(c, p1.cookie, DBW, L), 'checksum_mismatch', {}, 'F2');
    expect(await rowOf(DBW, p1.id, L.uploadId)).toEqual(['refused', 'checksum_mismatch']);
    expect((await draftRow(w, DBW, p1.id))?.version).toBe(1);
  });

  it('TC-R1-15-30 accepts a progressive, an EXIF and a CMYK JPEG', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);

    for (const [label, file] of [
      ['progressive', JP(138, 177, 20480)],
      ['EXIF', JX(138, 177, 20480)],
      ['CMYK', JC(138, 177, 20480)],
    ] as const) {
      const res = await up(c, p1.cookie, DBW, 'photo', file);
      expect(res.status, `${label} ${res.text}`).toBe(200);
      const files = (res.body as { files: { slot: string; contentType: string }[] }).files;
      expect(files.find((file) => file.slot === 'photo')?.contentType).toBe('image/jpeg');
    }
    const rows = await fileRows(DBW, p1.id);
    expect(rows.map((row) => [row.state, row.content_type])).toEqual([
      ['replaced', 'image/jpeg'],
      ['replaced', 'image/jpeg'],
      ['checked', 'image/jpeg'],
    ]);
  });

  it('TC-R1-15-42 a refusal has an audit event with the code and no key', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const p7 = await withDraft(w, c, P7, DOCS);

    // The refusals of TC-R1-15-21 to TC-R1-15-25, and 1 accepted file.
    const cases: [string, string, Uint8Array, Uint8Array, string][] = [
      ['photo', DBW, J(138, 177, 10240), J(138, 177, 10239), 'size_mismatch'],
      ['photo', DBW, J(137, 177, 20480), J(137, 177, 20480), 'wrong_dimensions'],
      ['photo', DBW, PNG(138, 177, 20480), PNG(138, 177, 20480), 'wrong_type'],
      ['photo', DBW, NOSOF, NOSOF, 'unreadable'],
      ['photo', DBW, F1, F2, 'checksum_mismatch'],
    ];
    const expected: unknown[] = [];
    for (const [slot, code, declared, bytes, refusal] of cases) {
      const L = await stored(c, p1.cookie, code, slot, declared, bytes);
      const res = await confirmNow(c, p1.cookie, code, L);
      expect(res.status, `${refusal} ${res.text}`).toBe(422);
      expect((res.body as { code: string }).code).toBe(refusal);
      expected.push({ slot, uploadId: L.uploadId, code: refusal });
    }
    const pdf = PDF(204800);
    const noEof = pdf.slice();
    noEof.set(new TextEncoder().encode('xxxxx'), noEof.length - 5);
    const docL = await stored(c, p7.cookie, DOCS, ADMIT, noEof);
    expect((await confirmNow(c, p7.cookie, DOCS, docL)).status).toBe(422);
    const accepted = await stored(c, p7.cookie, DOCS, ADMIT, pdf);
    expect((await confirmNow(c, p7.cookie, DOCS, accepted)).status).toBe(200);

    expect(await refusals(w, DBW)).toStrictEqual(expected);
    expect(await refusals(w, DOCS)).toStrictEqual([
      { slot: ADMIT, uploadId: docL.uploadId, code: 'unreadable' },
    ]);
    // No audit_event row of the test has a key, a part of a link or the host of the store.
    const host = new URL(objectStore().endpoint).host;
    const rows = [...(await driveEvents(w, DBW)), ...(await driveEvents(w, DOCS))];
    expect(rows.length).toBeGreaterThan(expected.length);
    for (const row of rows) {
      const text = JSON.stringify(row);
      expect(text, String(row.action)).not.toContain('files/');
      expect(text, String(row.action)).not.toContain('X-Amz-');
      expect(text, String(row.action)).not.toContain(host);
    }
  });
});
