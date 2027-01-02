// The virus scan and the staff read link (R1-173): with FILES_SCAN=required, only a file with the
// tag NO_THREATS_FOUND gives a link. The tests write the tag with the root login of the store, as
// GuardDuty does in AWS. A refusal writes 1 audit event and 1 warn line with 1 word for the result.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { objectStore, wrapStore } from './files-world.js';
import {
  L,
  useHelpdeskWorld,
  type HFile,
  type HelpdeskWorld,
  type SeededFile,
  type StaffApiApp,
} from './helpdesk-world.js';
import { expectError } from './staff-world.js';

const world = useHelpdeskWorld();
const DOCUMENT = 'document.madhyamik_admit';

interface Setup {
  w: HelpdeskWorld;
  ids: Awaited<ReturnType<HelpdeskWorld['hw']>>;
  files: Record<HFile, SeededFile>;
  m: StaffApiApp;
  cookie: string;
  scans: () => number; // the tag requests of M
}

async function signedIn(mode: 'off' | 'required', name: 'SA1' | 'PU1' = 'SA1'): Promise<Setup> {
  const w = world();
  const ids = await w.hw();
  const files = await w.files(ids);
  const { m, cookie } = await w.signedIn(name, await w.admin({ FILES_SCAN: mode }));
  let scans = 0;
  wrapStore(m, (store) => ({
    ...store,
    scanOf: (key, options) => {
      scans += 1;
      return store.scanOf(key, options);
    },
  }));
  return { w, ids, files, m, cookie, scans: () => scans };
}

function tag(file: SeededFile, value: string): Promise<void> {
  return objectStore().tagObject(file.objectKey, { GuardDutyMalwareScanStatus: value });
}

function refusedWith(res: request.Response, status: number, code: string): void {
  expectError(res, status, code);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.text).not.toContain('url');
  expect(res.text).not.toContain('X-Amz-');
}

function linesOf(m: StaffApiApp, event: string): Record<string, unknown>[] {
  return m.logs.lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((line) => line.event === event);
}

describe('the staff read link and the virus scan', () => {
  it('TC-R1-173-09 off: a link as today for each tag, and no tag request', async () => {
    const { w, ids, files, m, cookie, scans } = await signedIn('off');
    await tag(files.FP, 'THREATS_FOUND');
    const res = await L(m, cookie, ids.H1, 'kpsi26', 'photo');
    expect(res.status, res.text).toBe(200);
    expect((await fetch((res.body as { url: string }).url)).status).toBe(200);
    expect(scans()).toBe(0);
    const [event] = await w.helpdeskEvents();
    expect(event?.action).toBe('helpdesk.file_link_issued');
    expect(event?.new_value).toEqual({
      driveCode: 'kpsi26',
      slot: 'photo',
      fileId: expect.any(String) as string,
    });
  });

  it('TC-R1-173-10 required: a clean photo and a clean document open as today', async () => {
    const { w, ids, files, m, cookie, scans } = await signedIn('required', 'PU1');
    for (const [slot, file, type, disposition] of [
      ['photo', files.FP, 'image/jpeg', null],
      [DOCUMENT, files.FD, 'application/pdf', 'attachment'],
    ] as const) {
      await tag(file, 'NO_THREATS_FOUND');
      const res = await L(m, cookie, ids.H1, 'kpsi26', slot);
      expect(res.status, res.text).toBe(200);
      const url = new URL((res.body as { url: string }).url);
      expect(url.searchParams.get('X-Amz-Expires')).toBe('60');
      expect(url.searchParams.get('response-content-type')).toBe(type);
      expect(url.searchParams.get('response-content-disposition')).toBe(disposition);
      const got = await fetch(url);
      expect(got.status).toBe(200);
      expect(Buffer.from(await got.arrayBuffer()).equals(Buffer.from(file.bytes))).toBe(true);
    }
    expect(scans()).toBe(2);
    const events = await w.helpdeskEvents();
    expect(events.map((row) => [row.action, (row.new_value as { scan: string }).scan])).toEqual([
      ['helpdesk.file_link_issued', 'clean'],
      ['helpdesk.file_link_issued', 'clean'],
    ]);
    expect(linesOf(m, 'helpdesk_scan_refused')).toEqual([]);
  });

  it('TC-R1-173-11, 12, 13 and 17 required: each other result gives no link, 1 event and 1 warn line', async () => {
    const { w, ids, files, m, cookie } = await signedIn('required');
    const cases: [string | null, string, string][] = [
      [null, 'file_scan_pending', 'pending'],
      ['THREATS_FOUND', 'file_scan_threat', 'threat'],
      ['UNSUPPORTED', 'file_not_scanned', 'unsupported'],
      ['ACCESS_DENIED', 'file_not_scanned', 'access_denied'],
      ['FAILED', 'file_not_scanned', 'failed'],
      ['A_NEW_VALUE', 'file_not_scanned', 'unknown'],
      ['no_threats_found', 'file_not_scanned', 'unknown'],
    ];
    const requests: unknown[] = [];
    for (const [value, code] of cases) {
      if (value !== null) await tag(files.FP, value);
      const res = await L(m, cookie, ids.H1, 'kpsi26', 'photo');
      refusedWith(res, 409, code);
      expect(res.text).not.toContain(String(value));
      requests.push(res.headers['x-request-id']);
    }
    const events = await w.helpdeskEvents();
    expect(events.map((row) => row.action)).toEqual(cases.map(() => 'helpdesk.file_link_refused'));
    expect(events.map((row) => row.request_id)).toEqual(requests);
    for (const [index, [, , scan]] of cases.entries()) {
      expect(events[index]).toMatchObject({ object_type: 'candidate', object_id: ids.H1 });
      expect(events[index]?.new_value).toEqual({
        driveCode: 'kpsi26',
        slot: 'photo',
        fileId: expect.any(String) as string,
        scan,
      });
    }
    const lines = linesOf(m, 'helpdesk_scan_refused');
    expect(lines.map((line) => [line.scan, line.requestId])).toEqual(
      cases.map(([, , scan], index) => [scan, requests[index]]),
    );
    // No key, upload ID, link, unknown tag value or candidate in a log line or an event.
    const uploads = Object.values(files).map((file) => file.objectKey.split('/')[2] ?? '');
    for (const text of [...m.logs.lines, JSON.stringify(events.map((row) => row.new_value))]) {
      for (const secret of [...uploads, 'X-Amz-', 'A_NEW_VALUE', 'no_threats_found']) {
        expect(text.includes(secret), secret).toBe(false);
      }
    }
    for (const line of lines) expect(JSON.stringify(line)).not.toContain(ids.H1);
  });

  it('TC-R1-173-14 required: the object is not in the store: 503, no link, 1 event', async () => {
    const { w, ids, files, m, cookie } = await signedIn('required');
    wrapStore(m, (store) => ({
      ...store,
      scanOf: (key, options) => store.scanOf(`${key}-gone`, options),
    }));
    await tag(files.FP, 'NO_THREATS_FOUND');
    const res = await L(m, cookie, ids.H1, 'kpsi26', 'photo');
    refusedWith(res, 503, 'storage_unavailable');
    expect(res.headers['retry-after']).toBe('30');
    expect((await w.helpdeskEvents()).map((row) => row.new_value)).toMatchObject([
      { scan: 'unreadable' },
    ]);
    expect(linesOf(m, 'helpdesk_scan_unreadable')).toMatchObject([
      { errorName: 'FileStorageError', errorCode: 'NoSuchKey' },
    ]);
  });

  it('TC-R1-173-16 required: no right or no file gives the answer of today and no tag request', async () => {
    const { w, ids, m, cookie, scans } = await signedIn('required', 'PU1');
    for (const [candidate, driveCode, slot, status, code] of [
      [ids.H1, 'wbpc26', 'photo', 403, 'forbidden'],
      [ids.H1, 'kpsi26', 'document.caste_cert', 404, 'file_not_found'],
      ['11111111-1111-4111-8111-111111111111', 'kpsi26', 'photo', 404, 'file_not_found'],
    ] as const) {
      refusedWith(await L(m, cookie, candidate, driveCode, slot), status, code);
    }
    expect(scans()).toBe(0);
    expect(await w.helpdeskEvents()).toEqual([]);
  });
});
