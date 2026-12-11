// The limits of a link request (R1-15): the declared size and type against the limits of the
// slot of the version of the draft, and the limit of link requests for each candidate and drive
// (counted from the rows of application_file, with no Redis).
import { sha } from '@prb/files/test-support';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { AccountRuntime } from '../src/account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import type { ApiApp } from './account-world.js';
import {
  P1,
  P7,
  T1,
  expectNothingWritten,
  fileDrive,
  fileRows,
  readDraft,
  requestLink,
  saveSection,
  setClock,
  start,
  uploadVersion2,
  useFilesWorld,
  withDraft,
} from './files-world.js';

const world = useFilesWorld();

const DBW = 'wbp_cons_2024';
const DOCS = 't_docs_2024';
// The sha of 32 zero bytes (TC-R1-15-09).
const ZERO_SHA = sha(new Uint8Array(32));

function body(slot: string, contentType: string, sizeBytes: number) {
  return { slot, contentType, sizeBytes, sha256: ZERO_SHA };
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

// The Redis commands of the clients of the runtime of an app while fn runs.
async function redisCommands(c: ApiApp, fn: () => Promise<void>): Promise<string[]> {
  const runtime = c.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false });
  const spies = [runtime.redis, runtime.queueRedis].map((client) =>
    vi.spyOn(client, 'sendCommand'),
  );
  try {
    await fn();
    return spies.flatMap((spy, index) =>
      spy.mock.calls.map(([command]) => `${String(index)} ${command.name}`),
    );
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

describe('the limits of a link request', () => {
  it('TC-R1-15-09 checks the declared size at each boundary', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const p7 = await withDraft(w, c, P7, DOCS);

    const PHOTO = { minBytes: 10240, maxBytes: 51200 };
    const SIGNATURE = { minBytes: 10240, maxBytes: 30720 };
    const DOCUMENT = { minBytes: 102400, maxBytes: 307200 };
    const cases: [string, string, string, number, typeof PHOTO, string | null][] = [
      [p1.cookie, DBW, 'photo', 0, PHOTO, 'too_small'],
      [p1.cookie, DBW, 'photo', 10239, PHOTO, 'too_small'],
      [p1.cookie, DBW, 'photo', 10240, PHOTO, null],
      [p1.cookie, DBW, 'photo', 51200, PHOTO, null],
      [p1.cookie, DBW, 'photo', 51201, PHOTO, 'too_large'],
      [p1.cookie, DBW, 'signature', 10239, SIGNATURE, 'too_small'],
      [p1.cookie, DBW, 'signature', 10240, SIGNATURE, null],
      [p1.cookie, DBW, 'signature', 30720, SIGNATURE, null],
      [p1.cookie, DBW, 'signature', 30721, SIGNATURE, 'too_large'],
      [p7.cookie, DOCS, 'document.madhyamik_admit', 102399, DOCUMENT, 'too_small'],
      [p7.cookie, DOCS, 'document.madhyamik_admit', 102400, DOCUMENT, null],
      [p7.cookie, DOCS, 'document.madhyamik_admit', 307200, DOCUMENT, null],
      [p7.cookie, DOCS, 'document.madhyamik_admit', 307201, DOCUMENT, 'too_large'],
    ];
    for (const [cookie, code, slot, size, limits, refusal] of cases) {
      const type = slot.startsWith('document.') ? 'application/pdf' : 'image/jpeg';
      const label = `${slot} ${String(size)}`;
      if (refusal === null) {
        const res = await requestLink(c, cookie, code, body(slot, type, size));
        expect(res.status, `${label} ${res.text}`).toBe(201);
        continue;
      }
      // A refused request writes no row and no audit row.
      await expectNothingWritten(w, async () => {
        const res = await requestLink(c, cookie, code, body(slot, type, size));
        expectFileInvalid(res, refusal, { ...limits, sizeBytes: size }, label);
      });
    }
    // The exact body of photo 10239.
    const exact = await requestLink(c, p1.cookie, DBW, body('photo', 'image/jpeg', 10239));
    expect(JSON.parse(exact.text)).toStrictEqual({
      error: 'file_invalid',
      code: 'too_small',
      params: { minBytes: 10240, maxBytes: 51200, sizeBytes: 10239 },
      requestId: exact.headers['x-request-id'],
    });
    expect((await fileRows(DBW, p1.id)).map((row) => [row.slot, row.size_bytes])).toEqual([
      ['photo', 10240],
      ['photo', 51200],
      ['signature', 10240],
      ['signature', 30720],
    ]);
    expect((await fileRows(DOCS, p7.id)).map((row) => row.size_bytes)).toEqual([102400, 307200]);
  });

  it('TC-R1-15-10 accepts only the exact content type of the slot', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, DOCS);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const p7 = await withDraft(w, c, P7, DOCS);
    const started = await start(c, p1.cookie, DOCS);
    expect(started.status, started.text).toBe(201);
    const service = {
      service_group: 'E',
      service_years: 5,
      service_months: 0,
      service_days: 0,
      nco: false,
      msp: false,
    };
    const saved = await saveSection(c, p1.cookie, DOCS, 'service', 1, service);
    expect(saved.status, saved.text).toBe(200);

    await expectNothingWritten(w, async () => {
      for (const type of [
        'image/png',
        'image/jpg',
        'IMAGE/JPEG',
        'image/jpeg; charset=utf-8',
        'image/svg+xml',
        'text/html',
        'application/pdf',
        'application/octet-stream',
      ]) {
        const res = await requestLink(c, p1.cookie, DBW, body('photo', type, 20480));
        expectFileInvalid(res, 'type_not_allowed', { allowed: ['image/jpeg'] }, `photo ${type}`);
      }
      for (const type of ['image/jpeg', 'application/x-pdf']) {
        const res = await requestLink(
          c,
          p7.cookie,
          DOCS,
          body('document.madhyamik_admit', type, 204800),
        );
        expectFileInvalid(
          res,
          'type_not_allowed',
          { allowed: ['application/pdf'] },
          `madhyamik_admit ${type}`,
        );
      }
    });
    const exsm = await requestLink(
      c,
      p1.cookie,
      DOCS,
      body('document.exsm_cert', 'image/jpeg', 102400),
    );
    expect(exsm.status, exsm.text).toBe(201);
  });

  it('TC-R1-15-15 allows 20 links in 1 hour for a candidate and a drive', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const photo = body('photo', 'image/jpeg', 20480);

    // 20 requests in 10 minutes: 1 each 30 s.
    for (let index = 0; index < 20; index += 1) {
      setClock(w, new Date(Date.parse(T1) + index * 30_000).toISOString());
      const cookie = await w.login(c, p1.mobile, p1.password);
      const res = await requestLink(c, cookie, DBW, photo);
      expect(res.status, `${String(index + 1)} ${res.text}`).toBe(201);
    }

    // The 21st at T1 + 600 s: 429 until the first row is 1 hour old.
    setClock(w, new Date(Date.parse(T1) + 600_000).toISOString());
    let cookie = await w.login(c, p1.mobile, p1.password);
    await expectNothingWritten(w, async () => {
      const res = await requestLink(c, cookie, DBW, photo);
      expect(res.status, res.text).toBe(429);
      expect(res.body).toStrictEqual({
        error: 'too_many_uploads',
        requestId: res.headers['x-request-id'],
      });
      const retry = Number(res.headers['retry-after']);
      expect(retry).toBeGreaterThanOrEqual(1);
      expect(retry).toBeLessThanOrEqual(3600);
      expect(retry).toBe(3000);
    });
    expect(await fileRows(DBW, p1.id)).toHaveLength(20);

    // The 22nd at T1 + 3601 s: the first row is older than 1 hour.
    setClock(w, new Date(Date.parse(T1) + 3_601_000).toISOString());
    cookie = await w.login(c, p1.mobile, p1.password);
    // The count uses the rows of application_file: the request sends the same Redis commands as
    // a read of the draft (only the session of the login guard), so it works with no Redis for
    // the count. A stopped Redis is not possible here: the session is in Redis.
    const read = await redisCommands(c, async () => {
      expect((await readDraft(c, cookie, DBW)).status).toBe(200);
    });
    let res: request.Response | undefined;
    const linked = await redisCommands(c, async () => {
      res = await requestLink(c, cookie, DBW, photo);
    });
    expect(res?.status, res?.text).toBe(201);
    // The spies see the commands of the session.
    expect(read.length).toBeGreaterThan(0);
    expect(linked).toEqual(read);
    expect(await fileRows(DBW, p1.id)).toHaveLength(21);
  });

  it('TC-R1-15-36 uses the limits of the version of the draft', async () => {
    const w = world();
    setClock(w, T1);
    await fileDrive(w, 't_upload_2024');
    const c = await w.c();
    const p1 = await withDraft(w, c, P1, 't_upload_2024');
    await uploadVersion2(w);

    await expectNothingWritten(w, async () => {
      const res = await requestLink(
        c,
        p1.cookie,
        't_upload_2024',
        body('photo', 'image/jpeg', 55000),
      );
      expectFileInvalid(
        res,
        'too_large',
        { minBytes: 10240, maxBytes: 51200, sizeBytes: 55000 },
        'photo 55000',
      );
    });
    const view = await readDraft(c, p1.cookie, 't_upload_2024');
    expect(view.status, view.text).toBe(200);
    const uploads = (view.body as { uploads: { photo: { maxBytes: number } } }).uploads;
    expect(uploads.photo.maxBytes).toBe(51200);
  });
});
