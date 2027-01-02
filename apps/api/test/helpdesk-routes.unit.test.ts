// The 3 routes of the helpdesk (R1-25, design §10, §16) and the staff read link, unit part: the
// route table with the markers (StaffRouteCheck of a module with only the helpdesk controller),
// and fileLink of the service with doubles of the databases and of the store: the drive read with
// no open transaction, the time limit, the virus scan (R1-173), the store errors, the options of the signed link and the
// audit value (planner decisions P7, P9; lead rulings of Task 8).
import { DiscoveryModule } from '@nestjs/core';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants.js';
import { Test } from '@nestjs/testing';
import { ConfigError } from '@prb/config';
import { FileStorageError, type FilesScan } from '@prb/files';
import { readDashboardDrives } from '@prb/summary';
import { findAccountContacts } from '@prb/accounts';
import { withAudit } from '@prb/audit';
import type { Logger } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DriveConnectionsHolder } from '../src/application/drive-connections.provider.js';
import type { FileStoreHolder } from '../src/application/file-store.provider.js';
import { readCheckedFiles, type FileRow } from '../src/application/file.store.js';
import type { AuditAction } from '../src/audit/request-audit.js';
import { HELPDESK_DRIVE_TIMEOUT_MS } from '../src/helpdesk/files-read.js';
import { HelpdeskController } from '../src/helpdesk/helpdesk.controller.js';
import {
  HELPDESK_SCAN_TIMEOUT_MS,
  HelpdeskService,
  type HelpdeskCall,
} from '../src/helpdesk/helpdesk.service.js';
import type { HelpdeskProfileReader } from '../src/helpdesk/profile-read.js';
import { StaffRouteCheck, routeProblems } from '../src/staff/route-check.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';

const H1_ID = '7d0c4a52-2f1e-4a8b-9c3d-5e6f7a8b9c0d';
const REQUEST_ID = '5f0e0b8e-7c1a-4d2b-8e3f-9a0b1c2d3e4f';
const KEY = 'files/kpsi26/abcdefghijklmnopqrstuvwxyz';
const SIGNED_URL = 'http://store.test/prb-files/files/kpsi26/abc?X-Amz-Expires=60';
const EXPIRES_AT = new Date('2026-12-16T10:01:00.000Z');

// The state of the transaction double: open while fn runs; commits counts the ends with no
// error; values holds the audit value of each commit.
const audit = vi.hoisted(
  (): { open: boolean; commits: number; values: unknown[]; actions: string[] } => ({
    open: false,
    commits: 0,
    values: [],
    actions: [],
  }),
);

vi.mock('@prb/audit', async (original) => ({
  ...(await original<typeof import('@prb/audit')>()),
  withAudit: vi.fn(
    async (
      _db: unknown,
      context: { action: string },
      fn: (trx: unknown) => Promise<unknown>,
      options: { newValue?: (result: unknown) => unknown } = {},
    ) => {
      audit.open = true;
      try {
        const result = await fn({});
        audit.values.push(options.newValue?.(result));
        audit.actions.push(context.action);
        audit.commits += 1;
        return result;
      } finally {
        audit.open = false;
      }
    },
  ),
}));
vi.mock('../src/application/file.store.js', () => ({
  readCheckedFiles: vi.fn(() => Promise.resolve([])),
}));
vi.mock('@prb/summary', async (original) => ({
  ...(await original<typeof import('@prb/summary')>()),
  readDashboardDrives: vi.fn(() =>
    Promise.resolve([
      { driveCode: 'kpsi26', calculatedAt: null },
      { driveCode: 'wbpc26', calculatedAt: null },
    ]),
  ),
  // H1 has 1 visible application in kpsi26.
  readCandidateApplications: vi.fn(() =>
    Promise.resolve([
      {
        driveCode: 'kpsi26',
        applicationNo: 'KS26000001',
        applicationState: 'submitted',
        paymentState: 'not_required',
        changedAt: new Date('2026-12-15T10:00:00.000Z'),
      },
    ]),
  ),
}));
vi.mock('@prb/accounts', async (original) => ({
  ...(await original<typeof import('@prb/accounts')>()),
  findAccountContacts: vi.fn(() => Promise.resolve([{ id: H1_ID }])),
}));

function fileRow(id: string, slot: string, contentType: string): FileRow {
  return {
    id,
    uploadId: 'abcdefghijklmnopqrstuvwxyz',
    slot,
    objectKey: KEY,
    contentType,
    sizeBytes: 1000,
    sha256: '0'.repeat(64),
    state: 'checked',
    checkedAt: new Date('2026-12-15T05:00:00.000Z'),
  } as unknown as FileRow;
}

interface Doubles {
  service: HelpdeskService;
  warn: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
  presignGet: ReturnType<typeof vi.fn>;
  scanOf: ReturnType<typeof vi.fn>;
  openAtScan: boolean[];
  openAtGet: boolean[];
  openAtSign: boolean[];
}

function serviceWith(
  options: {
    get?: () => Promise<unknown>;
    store?: () => { store: unknown; config: unknown };
    scan?: FilesScan;
    scanOf?: (key: string, options: { signal: AbortSignal }) => Promise<unknown>;
  } = {},
): Doubles {
  const openAtGet: boolean[] = [];
  const openAtSign: boolean[] = [];
  const presignGet = vi.fn(() => {
    openAtSign.push(audit.open);
    return Promise.resolve({ url: SIGNED_URL, expiresAt: EXPIRES_AT });
  });
  const openAtScan: boolean[] = [];
  const scanOf = vi.fn((key: string, settings: { signal: AbortSignal }) => {
    openAtScan.push(audit.open);
    return options.scanOf?.(key, settings) ?? Promise.resolve({ result: 'clean' });
  });
  const runtime = { db: {} } as unknown as StaffRuntime;
  const warn = vi.fn();
  const error = vi.fn();
  const logger = { error, warn, info: vi.fn() } as unknown as Logger;
  const profiles = {} as unknown as HelpdeskProfileReader;
  const drives = {
    get: vi.fn(() => {
      openAtGet.push(audit.open);
      return options.get?.() ?? Promise.resolve({});
    }),
  } as unknown as DriveConnectionsHolder;
  const files = {
    get: vi.fn(options.store ?? (() => ({ store: { presignGet, scanOf }, config: {} }))),
  } as unknown as FileStoreHolder;
  return {
    service: new HelpdeskService(runtime, logger, profiles, drives, files, options.scan ?? 'off'),
    warn,
    error,
    presignGet,
    scanOf,
    openAtScan,
    openAtGet,
    openAtSign,
  };
}

function callOfSA1(): HelpdeskCall {
  return {
    actor: { id: '0b5a1c3e-1111-4222-8333-444455556666', role: 'super_admin' },
    grants: [],
    auditOf: (action: AuditAction) => ({
      ...action,
      actorId: 'sa1',
      actorRole: 'super_admin',
      ip: null,
    }),
    requestId: REQUEST_ID,
  } as unknown as HelpdeskCall;
}

describe('the helpdesk routes', () => {
  it('TC-R1-25-02 the 3 helpdesk routes and their markers', async () => {
    const module = await Test.createTestingModule({
      imports: [DiscoveryModule],
      controllers: [HelpdeskController],
      providers: [StaffRouteCheck, { provide: HelpdeskService, useValue: {} }],
    }).compile();
    const routes = module.get(StaffRouteCheck).routes();
    const helpdesk = routes.filter((route) => route.path.startsWith('/admin/v1/helpdesk'));
    expect(helpdesk.map((route) => `${route.method} ${route.path}`).sort()).toEqual([
      'GET /admin/v1/helpdesk/candidates/:candidateId',
      'GET /admin/v1/helpdesk/candidates/:candidateId/files/:driveCode/:slot/link',
      'POST /admin/v1/helpdesk/search',
    ]);
    const session = [{ kind: 'session', whenPasswordMustChange: false }];
    const accessOf = (method: string, path: string) =>
      helpdesk.find((route) => route.method === method && route.path === path);
    expect(accessOf('POST', '/admin/v1/helpdesk/search')?.access).toStrictEqual(session);
    expect(accessOf('GET', '/admin/v1/helpdesk/candidates/:candidateId')?.access).toStrictEqual(
      session,
    );
    expect(
      accessOf('GET', '/admin/v1/helpdesk/candidates/:candidateId/files/:driveCode/:slot/link')
        ?.access,
    ).toStrictEqual([
      {
        kind: 'permission',
        code: 'helpdesk.search',
        scope: { kind: 'drive', drive: 'driveCode' },
      },
    ]);
    for (const route of helpdesk) {
      expect(route.isPublic, route.path).toBe(false);
      expect(['PUT', 'PATCH', 'DELETE']).not.toContain(route.method);
    }
    expect(routeProblems(routes)).toEqual([]);
    const search: unknown = Object.getOwnPropertyDescriptor(
      HelpdeskController.prototype,
      'search',
    )?.value;
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, search as object)).toBe(200);
    await module.close();
  });
});

describe('the staff read link (unit)', () => {
  beforeEach(() => {
    audit.open = false;
    audit.commits = 0;
    audit.values = [];
    audit.actions = [];
    vi.mocked(readCheckedFiles).mockResolvedValue([
      fileRow('11', 'photo', 'image/jpeg'),
      fileRow('12', 'document.madhyamik_admit', 'application/pdf'),
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('TC-R1-25-46 (unit) a document is a download with the type of its row, a photo shows inline', async () => {
    const { service, presignGet } = serviceWith();
    const document = await service.fileLink(callOfSA1(), {
      candidateId: H1_ID,
      driveCode: 'kpsi26',
      slot: 'document.madhyamik_admit',
    });
    expect(document).toStrictEqual({
      slot: 'document.madhyamik_admit',
      url: SIGNED_URL,
      expiresAt: EXPIRES_AT.toISOString(),
    });
    const photo = await service.fileLink(callOfSA1(), {
      candidateId: H1_ID,
      driveCode: 'kpsi26',
      slot: 'photo',
    });
    expect(photo.slot).toBe('photo');
    expect(presignGet.mock.calls).toEqual([
      [KEY, { attachment: true, contentType: 'application/pdf' }],
      [KEY, { contentType: 'image/jpeg' }],
    ]);
  });

  it('TC-R1-25-53 (unit) the audit value has the drive, the slot and the file ID; the link is made in the transaction', async () => {
    const { service, openAtGet, openAtSign } = serviceWith();
    await service.fileLink(callOfSA1(), {
      candidateId: H1_ID,
      driveCode: 'kpsi26',
      slot: 'document.madhyamik_admit',
    });
    expect(audit.commits).toBe(1);
    expect(audit.values).toStrictEqual([
      { driveCode: 'kpsi26', slot: 'document.madhyamik_admit', fileId: '12' },
    ]);
    // The drive database is read with no open central transaction; the link is signed in it.
    expect(openAtGet).toEqual([false]);
    expect(openAtSign).toEqual([true]);
  });

  it('TC-R1-25-47 (unit) no ready drive, no account or no checked file: 404 and no event', async () => {
    const { service } = serviceWith();
    const target = { candidateId: H1_ID, driveCode: 'kpsi26', slot: 'signature' };
    await expect(service.fileLink(callOfSA1(), target)).rejects.toMatchObject({
      status: 404,
      code: 'file_not_found',
    });
    await expect(
      service.fileLink(callOfSA1(), { ...target, driveCode: 'wbps26' }),
    ).rejects.toMatchObject({ status: 404, code: 'drive_not_found' });
    vi.mocked(findAccountContacts).mockResolvedValueOnce([]);
    await expect(service.fileLink(callOfSA1(), { ...target, slot: 'photo' })).rejects.toMatchObject(
      { status: 404, code: 'file_not_found' },
    );
    // A prb_admin has no drive in the scope (lead decision L1).
    await expect(
      service.fileLink(
        { ...callOfSA1(), actor: { id: 'pa1', role: 'prb_admin' } } as unknown as HelpdeskCall,
        { ...target, slot: 'photo' },
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(vi.mocked(readDashboardDrives)).toHaveBeenCalled();
    expect(audit.commits).toBe(0);
  });

  it('TC-R1-25-50 (unit) a drive that does not answer in time gives 503 drive_unavailable, 1 warn line, no event', async () => {
    vi.useFakeTimers();
    const { service, warn, presignGet } = serviceWith({ get: () => new Promise(() => undefined) });
    const pending = service
      .fileLink(callOfSA1(), { candidateId: H1_ID, driveCode: 'kpsi26', slot: 'photo' })
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(HELPDESK_DRIVE_TIMEOUT_MS);
    const error = await pending;
    expect(error).toMatchObject({
      status: 503,
      code: 'drive_unavailable',
      retryAfterSeconds: 30,
    });
    expect(warn.mock.calls.map(([fields]) => fields as unknown)).toStrictEqual([
      {
        event: 'helpdesk_drive_unavailable',
        driveCode: 'kpsi26',
        requestId: REQUEST_ID,
        errorName: 'DriveTimeoutError',
      },
    ]);
    expect(presignGet).not.toHaveBeenCalled();
    expect(audit.commits).toBe(0);
  });

  it('TC-R1-25-50 (unit) a bad setting or a store error gives 503 storage_unavailable, 1 warn line, no event', async () => {
    for (const failure of [
      new ConfigError(['FILES_S3_ENDPOINT']),
      new FileStorageError(new Error('x')),
    ]) {
      const { service, warn, error } = serviceWith({
        store: () => {
          throw failure;
        },
      });
      await expect(
        service.fileLink(callOfSA1(), { candidateId: H1_ID, driveCode: 'kpsi26', slot: 'photo' }),
      ).rejects.toMatchObject({ status: 503, code: 'storage_unavailable', retryAfterSeconds: 30 });
      expect(warn.mock.calls.map(([fields]) => fields as unknown)).toStrictEqual([
        { event: 'helpdesk_storage_unavailable', errorName: failure.name, requestId: REQUEST_ID },
      ]);
      expect(error).not.toHaveBeenCalled();
    }
    expect(audit.commits).toBe(0);
  });

  it('TC-R1-25-55 (unit) another error gives 500 and 1 error line with no value', async () => {
    vi.mocked(readCheckedFiles).mockRejectedValueOnce(new Error('relation x'));
    const { service, error } = serviceWith();
    await expect(
      service.fileLink(callOfSA1(), { candidateId: H1_ID, driveCode: 'kpsi26', slot: 'photo' }),
    ).rejects.toMatchObject({ status: 500 });
    // A drive error that is not a connection error is not a 503.
    expect(error).toHaveBeenCalledTimes(1);
    const fields = error.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(Object.keys(fields).sort()).toEqual(
      ['accountId', 'errorName', 'event', 'requestId'].sort(),
    );
    expect(audit.commits).toBe(0);
  });

  const PHOTO = { candidateId: H1_ID, driveCode: 'kpsi26', slot: 'photo' };
  const fieldsOf = (log: ReturnType<typeof vi.fn>) =>
    log.mock.calls.map(([fields]) => fields as unknown);

  it('TC-R1-173-09 (unit) off: no tag request, and the event of today', async () => {
    const { service, scanOf } = serviceWith();
    await service.fileLink(callOfSA1(), PHOTO);
    expect(scanOf).not.toHaveBeenCalled();
    expect(audit.values).toStrictEqual([{ driveCode: 'kpsi26', slot: 'photo', fileId: '11' }]);
  });

  it('TC-R1-173-15 (unit) the scan runs with no open transaction, and the link is for the version that was checked', async () => {
    const { service, scanOf, openAtScan, openAtSign, presignGet } = serviceWith({
      scan: 'required',
      scanOf: () => Promise.resolve({ result: 'clean', versionId: 'v-1' }),
    });
    const link = await service.fileLink(callOfSA1(), PHOTO);
    expect(link.url).toBe(SIGNED_URL);
    expect(scanOf).toHaveBeenCalledTimes(1);
    expect(scanOf.mock.calls[0]?.[0]).toBe(KEY);
    expect(openAtScan).toEqual([false]);
    expect(openAtSign).toEqual([true]);
    expect(presignGet.mock.calls).toEqual([[KEY, { contentType: 'image/jpeg', versionId: 'v-1' }]]);
    expect(audit.actions).toEqual(['helpdesk.file_link_issued']);
    expect(audit.values).toStrictEqual([
      { driveCode: 'kpsi26', slot: 'photo', fileId: '11', scan: 'clean' },
    ]);
  });

  it('TC-R1-173-15 (unit) no event of the refusal: 500 and no link', async () => {
    const { service, presignGet, error } = serviceWith({
      scan: 'required',
      scanOf: () => Promise.resolve({ result: 'threat' }),
    });
    vi.mocked(withAudit).mockRejectedValueOnce(new Error('no event'));
    await expect(service.fileLink(callOfSA1(), PHOTO)).rejects.toMatchObject({ status: 500 });
    expect(presignGet).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-173-14 (unit) the tag request fails: 503, no link, 1 event and 1 warn line with the name of the error', async () => {
    const cause = new Error('no right');
    cause.name = 'AccessDenied';
    const { service, warn, presignGet } = serviceWith({
      scan: 'required',
      scanOf: () => Promise.reject(new FileStorageError(cause)),
    });
    await expect(service.fileLink(callOfSA1(), PHOTO)).rejects.toMatchObject({
      status: 503,
      code: 'storage_unavailable',
      retryAfterSeconds: 30,
    });
    expect(presignGet).not.toHaveBeenCalled();
    expect(audit.actions).toEqual(['helpdesk.file_link_refused']);
    expect(audit.values).toStrictEqual([
      { driveCode: 'kpsi26', slot: 'photo', fileId: '11', scan: 'unreadable' },
    ]);
    expect(fieldsOf(warn)).toStrictEqual([
      {
        event: 'helpdesk_scan_unreadable',
        errorName: 'FileStorageError',
        errorCode: 'AccessDenied',
        requestId: REQUEST_ID,
      },
    ]);
  });

  it('TC-R1-173-14 (unit) no answer for 3 seconds: the request is stopped, 503 and no link', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const { service, warn, presignGet } = serviceWith({
      scan: 'required',
      scanOf: (_key, options) => {
        signal = options.signal;
        return new Promise(() => undefined);
      },
    });
    const pending = service.fileLink(callOfSA1(), PHOTO).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(HELPDESK_SCAN_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toMatchObject({ status: 503, code: 'storage_unavailable' });
    expect(HELPDESK_SCAN_TIMEOUT_MS).toBe(3000);
    expect(signal?.aborted).toBe(true);
    expect(presignGet).not.toHaveBeenCalled();
    expect(audit.actions).toEqual(['helpdesk.file_link_refused']);
    expect(fieldsOf(warn)).toStrictEqual([
      { event: 'helpdesk_scan_unreadable', errorName: 'ScanTimeoutError', requestId: REQUEST_ID },
    ]);
  });

  it('TC-R1-173-14 (unit) a bad setting of the store: the answer of today, no event', async () => {
    const { service, warn } = serviceWith({
      scan: 'required',
      store: () => {
        throw new ConfigError(['FILES_S3_ENDPOINT']);
      },
    });
    await expect(service.fileLink(callOfSA1(), PHOTO)).rejects.toMatchObject({
      status: 503,
      code: 'storage_unavailable',
    });
    expect(audit.commits).toBe(0);
    expect(fieldsOf(warn)).toStrictEqual([
      { event: 'helpdesk_storage_unavailable', errorName: 'ConfigError', requestId: REQUEST_ID },
    ]);
  });
});
