// The access checks of the file routes (R1-15): each route needs the session of a candidate, each
// POST needs the Origin of the portal, and no route is public. No log line and no span has a key,
// a link, a checksum or bytes of a file (L10).
import { randomUUID } from 'node:crypto';
import { Reflector } from '@nestjs/core';
import { F1, F2, sha } from '@prb/files/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ApplicationFilesController } from '../src/application/application-files.controller.js';
import { IS_PUBLIC } from '../src/common/public.decorator.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import { eventsOf, expectError, type ApiApp } from './account-world.js';
import { call } from './draft-world.js';
import {
  FILES,
  P1,
  T1,
  confirm,
  expectNoFileSecret,
  expectNothingWritten,
  fileRows,
  link,
  linkOf,
  logTexts,
  objectStore,
  putFile,
  readLink,
  rootPut,
  setClock,
  stopStore,
  up,
  useFilesWorld,
  withDraft,
  type UploadLink,
} from './files-world.js';

const world = useFilesWorld();

const DBW = 'wbp_cons_2024';
const EVIL = 'https://evil.example';
const STAFF_COOKIE = '__Host-prb_staff';

// The standard keys of a log line of the logger of the API: the base, the level, the time, the
// message, and the trace fields of the active span.
const LOG_KEYS = ['group', 'level', 'msg', 'time'];
const TRACE_KEYS = ['span_id', 'trace_flags', 'trace_id'];

// The key of the url of a link (the path after the bucket).
function keyOf(L: UploadLink): string {
  return new URL(L.url).pathname.split('/').slice(2).join('/');
}

// LINK, then PUTF of the same file: the link.
async function linkAndPut(
  c: ApiApp,
  cookie: string,
  slot: string,
  file: Uint8Array,
): Promise<UploadLink> {
  const L = linkOf(await link(c, cookie, DBW, slot, file));
  const put = await putFile(L, file);
  expect(put.status).toBe(200);
  return L;
}

// The 3 routes of the files: the link, the confirm of a pending upload, the read link of photo.
function threeRoutes(
  c: ApiApp,
  uploadId: string,
  options: { cookie?: string; origin?: string } = {},
): Promise<request.Response>[] {
  const body = { slot: 'photo', contentType: 'image/jpeg', sizeBytes: F2.length, sha256: sha(F2) };
  return [
    call(c, 'post', FILES(DBW), { ...options, body }),
    call(c, 'post', `${FILES(DBW)}/${uploadId}/confirm`, { ...options, body: { version: 2 } }),
    call(c, 'get', `${FILES(DBW)}/photo/link`, options),
  ];
}

// An answer with no link.
function expectNoLink(res: request.Response, name: string): void {
  expect(res.body, name).not.toHaveProperty('url');
  expect(res.text.toLowerCase(), name).not.toContain('x-amz-');
}

describe('the access checks of the file routes', () => {
  it('TC-R1-15-16 each route needs the session and the Origin', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const checked = await up(c, p1.cookie, DBW, 'photo', F1);
    expect(checked.status, checked.text).toBe(200);
    const L = await linkAndPut(c, p1.cookie, 'photo', F2);
    // A session of the staff session store of the admin group.
    const m = await w.m();
    const { sessions } = m.app.get<StaffRuntime>(STAFF_RUNTIME, { strict: false });
    const staffId = randomUUID();
    const staff = await sessions.create(staffId, await sessions.generation(staffId));
    if (staff === undefined) throw new Error('no staff session');

    await expectNothingWritten(w, async () => {
      // (a) No session cookie.
      for (const res of await Promise.all(threeRoutes(c, L.uploadId))) {
        expectError(res, 401, 'unauthorized');
        expectNoLink(res, '(a)');
      }
      // (c) The POST routes with another Origin.
      const [linkRes, confirmRes] = await Promise.all(
        threeRoutes(c, L.uploadId, { cookie: p1.cookie, origin: EVIL }).slice(0, 2),
      );
      for (const res of [linkRes, confirmRes]) {
        if (res === undefined) throw new Error('no answer');
        expectError(res, 403, 'forbidden');
        expectNoLink(res, '(c)');
      }
      // (d) A session of the admin console.
      const staffCookie = `${STAFF_COOKIE}=${staff.token}`;
      for (const res of await Promise.all(threeRoutes(c, L.uploadId, { cookie: staffCookie }))) {
        expectError(res, 401, 'unauthorized');
        expectNoLink(res, '(d)');
      }
      // (d) The cookie of P1 on the routes of the admin group: no file route there.
      for (const res of await Promise.all(threeRoutes(m, L.uploadId, { cookie: p1.cookie }))) {
        expect(res.status).toBe(404);
        expectNoLink(res, '(d) admin group');
      }
      // (b) The session of P1 after its idle end.
      setClock(w, new Date(Date.parse(T1) + 1801_000).toISOString());
      for (const res of await Promise.all(threeRoutes(c, L.uploadId, { cookie: p1.cookie }))) {
        expectError(res, 401, 'unauthorized');
        expectNoLink(res, '(b)');
      }
    });
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['checked', 'pending']);

    // No route of the controller is public.
    const reflector = new Reflector();
    const proto = ApplicationFilesController.prototype as unknown as Record<string, unknown>;
    const handlers = Object.getOwnPropertyNames(proto).filter((name) => name !== 'constructor');
    expect(handlers.sort()).toEqual(['confirm', 'issue', 'readLink']);
    for (const name of handlers) {
      const handler = proto[name] as () => unknown;
      expect(
        reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
          handler,
          ApplicationFilesController,
        ]),
        name,
      ).toBeUndefined();
    }
  });

  // The last test of the file: the first PUT after the restart of the store is slow.
  it('TC-R1-15-17 no log line and no span has a key, a link, a checksum or file bytes', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);

    // The link, the PUT and the confirm.
    const L1 = await linkAndPut(c, p1.cookie, 'photo', F1);
    const added = await confirm(c, p1.cookie, DBW, L1.uploadId, 1);
    expect(added.status, added.text).toBe(200);
    // A refusal: other bytes at the key.
    const L2 = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));
    await rootPut(keyOf(L2), F2, 'image/jpeg');
    const refused = await confirm(c, p1.cookie, DBW, L2.uploadId, 2);
    expect(refused.status, refused.text).toBe(422);
    // The read link.
    const read = await readLink(c, p1.cookie, DBW, 'photo');
    expect(read.status, read.text).toBe(200);
    const readUrl = (read.body as { url: string }).url;
    expect((await fetch(readUrl)).status).toBe(200);
    // A storage error.
    const L3 = await linkAndPut(c, p1.cookie, 'photo', F2);
    await stopStore();
    expectError(await confirm(c, p1.cookie, DBW, L3.uploadId, 2), 503, 'storage_unavailable');

    // The line file_link_issued: the standard keys and exactly these values.
    const issued = eventsOf(c, 'file_link_issued');
    expect(issued).toHaveLength(3);
    for (const [index, L] of [L1, L2, L3].entries()) {
      const line = issued[index] ?? {};
      const keys = Object.keys(line);
      for (const key of LOG_KEYS) expect(keys).toContain(key);
      expect(
        keys.filter((key) => !LOG_KEYS.includes(key) && !TRACE_KEYS.includes(key)).sort(),
      ).toEqual(['accountId', 'driveCode', 'event', 'requestId', 'slot', 'uploadId']);
      expect(line).toMatchObject({
        event: 'file_link_issued',
        accountId: p1.id,
        driveCode: DBW,
        slot: 'photo',
        uploadId: L.uploadId,
      });
    }
    expect(eventsOf(c, 'file_checked')).toHaveLength(1);
    expect(eventsOf(c, 'file_refused')).toHaveLength(1);
    expect(eventsOf(c, 'file_storage_unavailable')).toHaveLength(1);

    // The check of each log line and each span attribute (the world runs it again after the test).
    const { lines, spans } = logTexts();
    expect(lines.length).toBeGreaterThan(0);
    expect(spans.length).toBeGreaterThan(0);
    expectNoFileSecret(lines, spans);
    // A route path has "application/files/" (not a key); a key starts with "files/".
    expect(lines.some((line) => line.includes(`application/files/${L1.uploadId}/confirm`))).toBe(
      true,
    );
    const keys = (await fileRows(DBW, p1.id)).map((row) => String(row.object_key));
    expect(keys).toHaveLength(3);
    for (const key of keys) expect(key.startsWith(`files/${DBW}/`)).toBe(true);
    // The check finds a key, a link, the store with a path, a checksum and bytes of a file.
    const host = new URL(objectStore().endpoint).host;
    const part = Buffer.from(F1.subarray(0, 16));
    for (const secret of [
      `{"key":"${keys[0] ?? ''}"}`,
      L1.url,
      readUrl,
      `${host}/x`,
      sha(F1),
      part.toString('base64'),
      part.toString('hex'),
    ]) {
      expect(() => {
        expectNoFileSecret([secret], []);
      }).toThrow();
      expect(() => {
        expectNoFileSecret([], [secret]);
      }).toThrow();
    }
  });
});
