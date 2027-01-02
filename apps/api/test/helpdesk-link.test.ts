// The staff read link of the helpdesk (R1-25, design §12.1, owner OQ10): GET
// /admin/v1/helpdesk/candidates/:candidateId/files/:driveCode/:slot/link gives a signed GET link
// that expires after 60 s, only for a checked file of the candidate in a ready drive of the scope.
// A document is a download. Each link writes 1 audit event; a refused or failed request writes
// none. The store has no public address. These tests have no virus scan (helpdesk-scan.test.ts
// has it, R1-173).
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { fileRows, objectStore, setSigningClock } from './files-world.js';
import {
  G,
  CLOSED_DRIVE,
  L,
  call,
  linkPath,
  useHelpdeskWorld,
  type HFile,
  type HelpdeskWorld,
  type SeededFile,
  type StaffApiApp,
} from './helpdesk-world.js';
import { expectError } from './staff-world.js';
import { useStaffLocks } from './staff-lock-world.js';

const world = useHelpdeskWorld();
const locks = useStaffLocks();

interface FileLink {
  slot: string;
  url: string;
  expiresAt: string;
}

function linkOf(res: request.Response): FileLink {
  expect(res.status, res.text).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.body as FileLink;
}

// The status, the type, the disposition and the bytes of a GET of the url.
async function fetchFile(
  url: string,
  init?: RequestInit,
): Promise<{ status: number; type: string | null; disposition: string | null; bytes: Buffer }> {
  const res = await fetch(url, init);
  return {
    status: res.status,
    type: res.headers.get('content-type'),
    disposition: res.headers.get('content-disposition'),
    bytes: Buffer.from(await res.arrayBuffer()),
  };
}

// The value of X-Amz-Date of a link as a time.
function amzDate(url: URL): number {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(
    url.searchParams.get('X-Amz-Date') ?? '',
  );
  if (match === null) throw new Error('no X-Amz-Date');
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  return Date.UTC(year ?? 0, (month ?? 1) - 1, day, hour, minute, second);
}

interface Setup {
  w: HelpdeskWorld;
  ids: Awaited<ReturnType<HelpdeskWorld['hw']>>;
  files: Record<HFile, SeededFile>;
  m: StaffApiApp;
  cookie: string;
}

async function signedIn(name: 'SA1' | 'PU1'): Promise<Setup> {
  const w = world();
  const ids = await w.hw();
  const files = await w.files(ids);
  const { m, cookie } = await w.signedIn(name);
  return { w, ids, files, m, cookie };
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return Buffer.from(a).equals(Buffer.from(b));
}

describe('the staff read link', () => {
  it('TC-R1-25-44 a link of the photo for PU1: 60 s, the type of the photo, the bytes of FP', async () => {
    const { w, ids, files, m, cookie } = await signedIn('PU1');
    const before = Date.now();
    const res = await L(m, cookie, ids.H1, 'kpsi26', 'photo');
    const after = Date.now();
    const link = linkOf(res);
    expect(Object.keys(link).sort()).toEqual(['expiresAt', 'slot', 'url']);
    expect(link.slot).toBe('photo');
    const url = new URL(link.url);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('60');
    expect(url.searchParams.get('response-content-type')).toBe('image/jpeg');
    expect(url.searchParams.get('response-content-disposition')).toBeNull();
    const signedAt = amzDate(url);
    expect(signedAt).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000);
    expect(signedAt).toBeLessThanOrEqual(after);
    expect(link.expiresAt).toBe(new Date(signedAt + 60_000).toISOString());

    const got = await fetchFile(link.url);
    expect(got.status).toBe(200);
    expect(got.type).toBe('image/jpeg');
    expect(sameBytes(got.bytes, files.FP.bytes)).toBe(true);
    expect((await w.helpdeskEvents()).map((row) => row.action)).toEqual([
      'helpdesk.file_link_issued',
    ]);
    // No log line of M has a key, an upload ID, a part of the link or the link.
    for (const line of m.logs.lines) {
      for (const secret of [
        ...Object.values(files).flatMap((file) => [file.objectKey, file.objectKey.split('/')[2]]),
        'X-Amz-',
        link.url,
      ]) {
        expect(line.includes(secret ?? 'no secret')).toBe(false);
      }
    }
  });

  it('TC-R1-116-41 (helpdesk) the detail and a file of a candidate with a staff lock are as before', async () => {
    const { w, ids, m, cookie } = await signedIn('PU1');
    const before = await G(m, cookie, ids.H1);
    expect(before.status, before.text).toBe(200);
    await locks.lock(w, ids.H1);
    const after = await G(m, cookie, ids.H1);
    expect(after.body).toStrictEqual(before.body);
    // Only the super admin sees the lock (owner question 4).
    expect(after.text).not.toMatch(/lock/i);
    expect(linkOf(await L(m, cookie, ids.H1, 'kpsi26', 'photo')).slot).toBe('photo');
  });

  it('TC-R1-25-45 the link works until its end, only for GET, only as signed', async () => {
    const { ids, files, m, cookie } = await signedIn('SA1');
    // The signing clock of the store of M (whole seconds, as X-Amz-Date).
    const second = () => Math.floor(Date.now() / 1000) * 1000;

    // Signed 55 s ago: the link still works; it expires exactly 60 s after its signing time.
    const signedAt = second() - 55_000;
    setSigningClock(m, new Date(signedAt));
    const near = linkOf(await L(m, cookie, ids.H1, 'kpsi26', 'signature'));
    const nearUrl = new URL(near.url);
    expect(nearUrl.searchParams.get('X-Amz-Expires')).toBe('60');
    expect(amzDate(nearUrl)).toBe(signedAt);
    expect(near.expiresAt).toBe(new Date(signedAt + 60_000).toISOString());
    const atEnd = await fetchFile(near.url);
    expect(atEnd.status).toBe(200);
    expect(sameBytes(atEnd.bytes, files.FS.bytes)).toBe(true);

    // Signed 61 s ago: expired.
    setSigningClock(m, new Date(second() - 61_000));
    const old = linkOf(await L(m, cookie, ids.H1, 'kpsi26', 'signature'));
    expect((await fetchFile(old.url)).status).toBe(403);

    // A fresh link (signed now): each 403 below comes only from the signature.
    setSigningClock(m, new Date(second()));
    const U = linkOf(await L(m, cookie, ids.H1, 'kpsi26', 'signature'));
    // A PUT of 10 bytes: 403, the object keeps its bytes.
    const put = await fetch(U.url, { method: 'PUT', body: new Uint8Array(10) });
    expect(put.status).toBe(403);
    // The key of FP in the link of FS.
    const changedKey = U.url.replace(files.FS.objectKey, files.FP.objectKey);
    expect(changedKey).not.toBe(U.url);
    expect((await fetchFile(changedKey)).status).toBe(403);
    // A longer expiry.
    const longer = new URL(U.url);
    longer.searchParams.set('X-Amz-Expires', '600');
    expect((await fetchFile(longer.toString())).status).toBe(403);
    // The link itself works, and the object still has the bytes of FS.
    const now = await fetchFile(U.url);
    expect(now.status).toBe(200);
    expect(sameBytes(now.bytes, files.FS.bytes)).toBe(true);
  });

  it('TC-R1-25-46 a document is a download (attachment, signed) with the type application/pdf', async () => {
    const { ids, files, m, cookie } = await signedIn('SA1');
    const link = linkOf(await L(m, cookie, ids.H1, 'kpsi26', 'document.madhyamik_admit'));
    expect(link.slot).toBe('document.madhyamik_admit');
    const url = new URL(link.url);
    expect(url.searchParams.get('response-content-disposition')).toBe('attachment');
    expect(url.searchParams.get('response-content-type')).toBe('application/pdf');
    const got = await fetchFile(link.url);
    expect(got.status).toBe(200);
    expect(got.disposition?.startsWith('attachment')).toBe(true);
    expect(got.type).toBe('application/pdf');
    expect(sameBytes(got.bytes, files.FD.bytes)).toBe(true);
    // The disposition is a part of the signature: inline is refused.
    const inline = new URL(link.url);
    inline.searchParams.set('response-content-disposition', 'inline');
    expect((await fetchFile(inline.toString())).status).toBe(403);
    const removed = new URL(link.url);
    removed.searchParams.delete('response-content-disposition');
    expect((await fetchFile(removed.toString())).status).toBe(403);
  });

  it('TC-R1-25-47 the path does not choose a file of another candidate, a state or a bad form', async () => {
    const { w, ids, m, cookie } = await signedIn('SA1');
    const before = await w.counts();
    const cases: [string, string, string, number, string][] = [
      [ids.H6, 'kpsi26', 'photo', 404, 'file_not_found'],
      [ids.H1, 'wbpc26', 'photo', 404, 'file_not_found'],
      [ids.H1, 'kpsi26', 'document.caste_cert', 404, 'file_not_found'],
      [ids.H1, 'kpsi26', 'video', 404, 'slot_not_found'],
      [ids.H1, 'kpsi26', 'Photo', 404, 'slot_not_found'],
      // Test-case edit (Task 7): parseSlot reads document.Caste as a document: no such row.
      [ids.H1, 'kpsi26', 'document.Caste', 404, 'file_not_found'],
      [ids.H1, 'kpsi26', 'photo%2F..%2Fsignature', 400, 'bad_request'],
      [ids.H1, 'wbps26', 'photo', 404, 'drive_not_found'],
      [ids.H1, 'zz99', 'photo', 404, 'drive_not_found'],
      [ids.H1, 'KPSI26', 'photo', 400, 'bad_request'],
      ['abc', 'kpsi26', 'photo', 400, 'bad_request'],
      ['11111111-1111-4111-8111-111111111111', 'kpsi26', 'photo', 404, 'file_not_found'],
    ];
    for (const [candidate, driveCode, slot, status, error] of cases) {
      const res = await L(m, cookie, candidate, driveCode, slot);
      expectError(res, status, error);
      expect(res.text, `${driveCode} ${slot}`).not.toContain('url');
    }
    // A query parameter: 400.
    expectError(
      await call(m, 'get', `${linkPath(ids.H1, 'kpsi26', 'photo')}?download=1`, { cookie }),
      400,
      'bad_request',
    );
    expect(await w.counts()).toStrictEqual(before);
    expect(await w.helpdeskEvents()).toEqual([]);
  });

  it('TC-R1-25-47 (deleted) no link when the application of the candidate in the drive is deleted', async () => {
    const { w, ids, files, m, cookie } = await signedIn('SA1');
    // As the copy job of R1-04 (a test change, no trigger runs): the summary row of H1 in kpsi26
    // is deleted (a deleted row has no candidate ID); its checked files stay in the drive database.
    await w.pg.guardOff('prb_central', async (c) => {
      await c.query(
        "update public.candidate_summary set deleted = true, candidate_id = null where drive_code = 'kpsi26' and candidate_id = $1",
        [ids.H1],
      );
    });
    expect(await fileRows('kpsi26', ids.H1)).toHaveLength(5);
    const before = await w.counts();
    const random = await L(m, cookie, '11111111-1111-4111-8111-111111111111', 'kpsi26', 'photo');
    expectError(random, 404, 'file_not_found');
    for (const slot of ['photo', 'signature', 'document.madhyamik_admit']) {
      const res = await L(m, cookie, ids.H1, 'kpsi26', slot);
      // The same answer as for an unknown candidate.
      expectError(res, 404, 'file_not_found');
      expect(res.text).not.toContain(files.FP.objectKey);
    }
    expect(await w.counts()).toStrictEqual(before);
    expect(await w.helpdeskEvents()).toEqual([]);
  });

  it('TC-R1-25-48 no object of the store is public', async () => {
    const { files } = await signedIn('SA1');
    const { endpoint, filesBucket } = objectStore();
    const object = `${endpoint}/${filesBucket}/${files.FP.objectKey}`;
    const answers: [Awaited<ReturnType<typeof fetchFile>>, string | null][] = [
      [await fetchFile(object), files.FP.objectKey],
      [
        await fetchFile(object, { headers: { Authorization: 'AWS anonymous:x' } }),
        files.FP.objectKey,
      ],
      [await fetchFile(`${endpoint}/${filesBucket}`), null],
      [await fetchFile(`${endpoint}/${filesBucket}?list-type=2`), null],
    ];
    for (const [answer, asked] of answers) {
      expect(answer.status).toBe(403);
      expect(answer.bytes.includes(Buffer.from(files.FP.bytes))).toBe(false);
      // The error text of the store may repeat the key of the request; no other key is in it.
      const text = answer.bytes.toString('utf8');
      for (const file of Object.values(files)) {
        if (file.objectKey !== asked) expect(text.includes(file.objectKey)).toBe(false);
      }
    }
  });

  it('TC-R1-25-49 2 links of the same file: 2 urls, 2 events with 2 request IDs, no row change', async () => {
    const { w, ids, files, m, cookie } = await signedIn('PU1');
    const rows = await fileRows('kpsi26', ids.H1);
    // 2 signing times 1 s apart (the signing clock of the store; X-Amz-Date has whole seconds).
    const T = Math.floor(Date.now() / 1000) * 1000 - 2000;
    setSigningClock(m, new Date(T));
    const first = await L(m, cookie, ids.H1, 'kpsi26', 'photo');
    setSigningClock(m, new Date(T + 1000));
    const second = await L(m, cookie, ids.H1, 'kpsi26', 'photo');
    const [a, b] = [linkOf(first), linkOf(second)];
    expect(a.url).not.toBe(b.url);
    for (const link of [a, b]) {
      expect(Date.parse(link.expiresAt)).toBeGreaterThan(Date.now());
      const got = await fetchFile(link.url);
      expect(got.status).toBe(200);
      expect(sameBytes(got.bytes, files.FP.bytes)).toBe(true);
    }
    const events = await w.helpdeskEvents();
    expect(events.map((row) => row.action)).toEqual([
      'helpdesk.file_link_issued',
      'helpdesk.file_link_issued',
    ]);
    expect(events.map((row) => row.request_id)).toEqual([
      first.headers['x-request-id'],
      second.headers['x-request-id'],
    ]);
    expect(events[0]?.request_id).not.toBe(events[1]?.request_id);
    expect(await fileRows('kpsi26', ids.H1)).toStrictEqual(rows);
  });

  it('TC-R1-25-50 a drive that does not answer gives 503 drive_unavailable with Retry-After, no event', async () => {
    const { w, ids, m, cookie } = await signedIn('SA1');
    await w.closedDrive(ids);
    const before = await w.counts();
    const startedAt = Date.now();
    const res = await L(m, cookie, ids.H2, CLOSED_DRIVE, 'photo');
    expect(Date.now() - startedAt).toBeLessThan(10_000);
    expectError(res, 503, 'drive_unavailable');
    expect(res.headers['retry-after']).toBe('30');
    expect(res.text).not.toContain('url');
    expect(await w.counts()).toStrictEqual(before);
    expect(await w.helpdeskEvents()).toEqual([]);
    const lines = m.logs.lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.event === 'helpdesk_drive_unavailable');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      driveCode: CLOSED_DRIVE,
      requestId: res.headers['x-request-id'],
    });
  });

  it('TC-R1-25-50 (storage) a bad setting of the store gives 503 storage_unavailable, no event', async () => {
    const w = world();
    const ids = await w.hw();
    await w.files(ids);
    const saved = process.env.FILES_S3_ENDPOINT;
    process.env.FILES_S3_ENDPOINT = 'not an origin';
    try {
      const { m, cookie } = await w.signedIn('SA1');
      const before = await w.counts();
      const res = await L(m, cookie, ids.H1, 'kpsi26', 'photo');
      expectError(res, 503, 'storage_unavailable');
      expect(res.headers['retry-after']).toBe('30');
      expect(await w.counts()).toStrictEqual(before);
      expect(await w.helpdeskEvents()).toEqual([]);
      const lines = m.logs.lines
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((line) => line.event === 'helpdesk_storage_unavailable');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        errorName: 'ConfigError',
        requestId: res.headers['x-request-id'],
      });
      for (const line of m.logs.lines) expect(line).not.toContain('not an origin');
    } finally {
      if (saved === undefined) Reflect.deleteProperty(process.env, 'FILES_S3_ENDPOINT');
      else process.env.FILES_S3_ENDPOINT = saved;
    }
  });
});
