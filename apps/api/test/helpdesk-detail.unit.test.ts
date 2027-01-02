// The detail of 1 candidate in the helpdesk (R1-25), unit part: the service passes the profile view
// of @prb/profile through with no change (lead decision L3), the order and the labels of the file
// items (planner decision P8), the slot of a path (planner decision P6 with pre-flight ruling F3)
// and the form of a candidate ID (planner decision P5).
import { readFile, readdir } from 'node:fs/promises';
import type { ProfileView } from '@prb/profile';
import type { Logger } from 'pino';
import { withAudit } from '@prb/audit';
import { readCandidateApplications, readDashboardDrives } from '@prb/summary';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditAction } from '../src/audit/request-audit.js';
import type { DriveConnectionsHolder } from '../src/application/drive-connections.provider.js';
import type { FileStoreHolder } from '../src/application/file-store.provider.js';
import { readCheckedFiles, type FileRow } from '../src/application/file.store.js';
import {
  CANDIDATE_ID_PATTERN,
  HELPDESK_DRIVE_TIMEOUT_MS,
  fileItemsOf,
  slotOfPath,
} from '../src/helpdesk/files-read.js';
import { HelpdeskService, type HelpdeskCall } from '../src/helpdesk/helpdesk.service.js';
import type { HelpdeskProfileReader } from '../src/helpdesk/profile-read.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';

const H1_ID = '7d0c4a52-2f1e-4a8b-9c3d-5e6f7a8b9c0d';
const REGISTERED_AT = new Date('2026-12-08T10:00:00.000Z');

// The state of the transaction double: open while fn runs; commits counts the ends of fn.
const audit = vi.hoisted((): { open: boolean; commits: number; result: unknown } => ({
  open: false,
  commits: 0,
  result: undefined,
}));

// The transaction double of withAudit: fn runs with an empty object, no database.
vi.mock('@prb/audit', async (original) => ({
  ...(await original<typeof import('@prb/audit')>()),
  withAudit: vi.fn(
    async (_db: unknown, _context: unknown, fn: (trx: unknown) => Promise<unknown>) => {
      audit.open = true;
      try {
        audit.result = await fn({});
        return audit.result;
      } finally {
        audit.open = false;
        audit.commits += 1;
      }
    },
  ),
}));
vi.mock('../src/application/file.store.js', () => ({
  readCheckedFiles: vi.fn(() => Promise.resolve([])),
}));
vi.mock('../src/application/drive-reader.js', () => ({
  readCurrentDrive: vi.fn(() => Promise.resolve({ ok: false })),
}));
vi.mock('@prb/summary', async (original) => ({
  ...(await original<typeof import('@prb/summary')>()),
  readDashboardDrives: vi.fn(() =>
    Promise.resolve([
      { driveCode: 'kpsi26', calculatedAt: null },
      { driveCode: 'wbpc26', calculatedAt: null },
    ]),
  ),
  readCandidateApplications: vi.fn(() => Promise.resolve([])),
}));
// The account has no contact change request (R1-105).
vi.mock('@prb/contact-requests', async (original) => ({
  ...(await original<typeof import('@prb/contact-requests')>()),
  requestsOf: vi.fn(() => Promise.resolve([])),
}));
vi.mock('@prb/accounts', async (original) => ({
  ...(await original<typeof import('@prb/accounts')>()),
  findAccountContacts: vi.fn(() =>
    Promise.resolve([
      {
        id: H1_ID,
        registrationNo: 'WBPRB26R0000001',
        name: 'ANANYA MONDAL',
        dateOfBirth: '2003-08-14',
        registeredAt: REGISTERED_AT,
        mobile: '9876543210',
        email: 'ananya.mondal@example.com',
      },
    ]),
  ),
}));

// The view of H1 with 1 more key in personal and 1 more section (the fields of R1-61).
function viewOfH1(): ProfileView {
  return {
    version: 5,
    personal: {
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      gender: 'female',
      category: 'OBC',
      maritalStatus: 'unmarried',
    },
    contact: { mobile: '9876543210', email: 'ananya.mondal@example.com' },
    aadhaar: { last4: '0124' },
    address: null,
    education: [],
    languages: [],
    completeSections: ['personal', 'contact'],
    extra: { religion: 'x' },
  } as unknown as ProfileView;
}

function serviceWith(
  view: ProfileView,
  get: (driveCode: string) => Promise<unknown> = () => Promise.resolve({}),
): { service: HelpdeskService; warn: ReturnType<typeof vi.fn> } {
  const runtime = { db: {}, now: () => REGISTERED_AT } as unknown as StaffRuntime;
  const warn = vi.fn();
  const logger = { error: vi.fn(), warn, info: vi.fn() } as unknown as Logger;
  const profiles = { read: vi.fn(() => Promise.resolve(view)) } as unknown as HelpdeskProfileReader;
  const drives = { get: vi.fn(get) } as unknown as DriveConnectionsHolder;
  // The detail reads no file store (the link of Task 8 does).
  const files = {} as unknown as FileStoreHolder;
  return { service: new HelpdeskService(runtime, logger, profiles, drives, files, 'off'), warn };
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
    requestId: '3f2a1b0c-0000-4000-8000-000000000001',
  } as unknown as HelpdeskCall;
}

function fileRow(slot: string, contentType: string, sizeBytes: number, at: string): FileRow {
  return {
    id: '1',
    candidateId: H1_ID,
    uploadId: 'abcdefghijklmnopqrstuvwxyz',
    slot,
    objectKey: 'files/kpsi26/abcdefghijklmnopqrstuvwxyz',
    contentType,
    sizeBytes,
    sha256: 'x'.repeat(43) + '=',
    configVersion: 1,
    state: 'checked',
    refusalCode: null,
    issuedAt: new Date(at),
    checkedAt: new Date(at),
    printState: 'none',
  };
}

const MODULE = new URL('../src/helpdesk/', import.meta.url);

describe('the profile of the helpdesk detail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('TC-R1-25-10 the service passes the profile view through with no change', async () => {
    const view = viewOfH1();
    const detail = await serviceWith(view).service.candidate(callOfSA1(), H1_ID);
    expect(detail.profile).toStrictEqual(viewOfH1());
    expect(Object.keys(detail.profile)).toEqual(Object.keys(viewOfH1()));
    expect((detail.profile.personal as Record<string, unknown>).maritalStatus).toBe('unmarried');
    expect((detail.profile as unknown as Record<string, unknown>).extra).toStrictEqual({
      religion: 'x',
    });
    expect(detail).toStrictEqual({
      candidateId: H1_ID,
      registrationNo: 'WBPRB26R0000001',
      registeredAt: REGISTERED_AT.toISOString(),
      profile: view,
      applications: [],
      contactRequests: [],
    });
    // The module copies no profile key by name.
    const names = (await readdir(MODULE)).filter((name) => name.endsWith('.ts'));
    expect(names).toContain('profile-read.ts');
    for (const name of names) {
      const text = await readFile(new URL(name, MODULE), 'utf8');
      for (const key of [
        'fatherName',
        'motherName',
        'completeSections',
        'communicationSameAsPermanent',
      ]) {
        expect(text.includes(key), `${name}: ${key}`).toBe(false);
      }
    }
  });
});

describe('the drive reads of the helpdesk detail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    audit.open = false;
    audit.commits = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('TC-R1-25-41 (unit) a hanging or failing drive does not hold the central transaction and gives files null', async () => {
    vi.useFakeTimers();
    const changedAt = new Date('2026-12-16T09:00:00.000Z');
    const row = (driveCode: string) => ({
      driveCode,
      applicationNo: null,
      applicationState: 'draft',
      paymentState: null,
      changedAt,
      editCount: null,
      configVersion: null,
    });
    vi.mocked(readCandidateApplications).mockResolvedValueOnce([
      row('kpsi26'),
      row('wbpc26'),
      row('zz01'),
    ]);
    vi.mocked(readDashboardDrives).mockResolvedValueOnce([
      { driveCode: 'kpsi26', calculatedAt: null },
      { driveCode: 'wbpc26', calculatedAt: null },
      { driveCode: 'zz01', calculatedAt: null },
    ]);
    vi.mocked(readCheckedFiles).mockResolvedValue([
      fileRow('photo', 'image/jpeg', 38211, '2026-12-15T05:00:00.000Z'),
    ]);
    const openAtGet: boolean[] = [];
    const { service, warn } = serviceWith(viewOfH1(), (driveCode) => {
      openAtGet.push(audit.open);
      if (driveCode === 'wbpc26') return new Promise(() => undefined); // hangs
      if (driveCode === 'zz01') return Promise.reject(new Error('any error'));
      return Promise.resolve({});
    });
    const pending = service.candidate(callOfSA1(), H1_ID);
    await vi.advanceTimersByTimeAsync(HELPDESK_DRIVE_TIMEOUT_MS);
    const detail = await pending;
    // The drives are read after the commit of the audit event (1 transaction, ended).
    expect(audit.commits).toBe(1);
    expect(openAtGet).toEqual([false, false, false]);
    expect(detail.applications.map((item) => [item.driveCode, item.files?.length ?? null])).toEqual(
      [
        ['kpsi26', 1],
        ['wbpc26', null],
        ['zz01', null],
      ],
    );
    // The failing drive ends first, the hanging drive at the time limit.
    expect(warn.mock.calls.map(([fields]) => fields as Record<string, unknown>)).toEqual([
      {
        event: 'helpdesk_drive_unavailable',
        driveCode: 'zz01',
        requestId: callOfSA1().requestId,
        errorName: 'Error',
      },
      {
        event: 'helpdesk_drive_unavailable',
        driveCode: 'wbpc26',
        requestId: callOfSA1().requestId,
        errorName: 'DriveTimeoutError',
      },
    ]);
    // The audit value: the drive codes of the answer.
    const options = vi.mocked(withAudit).mock.calls[0]?.[3] as
      { newValue?: (detail: unknown) => unknown } | undefined;
    expect(options?.newValue?.(audit.result)).toStrictEqual({
      drives: detail.applications.map((item) => item.driveCode),
    });
    expect(detail.applications.map((item) => item.driveCode)).toEqual(['kpsi26', 'wbpc26', 'zz01']);
  });
});

describe('the file items of the helpdesk detail', () => {
  it('TC-R1-25-36 (unit) the order photo, signature, then the documents by slot, with their labels', () => {
    const labels = new Map([
      ['madhyamik_admit', { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' }],
      ['Zeta', { en: 'Zeta', bn: 'জেটা' }],
    ]);
    const rows = [
      fileRow('document.madhyamik_admit', 'application/pdf', 204800, '2026-12-15T09:00:00.000Z'),
      fileRow('signature', 'image/jpeg', 20480, '2026-12-15T08:00:00.000Z'),
      fileRow('document.caste_cert', 'application/pdf', 150000, '2026-12-15T07:00:00.000Z'),
      fileRow('document.Zeta', 'image/jpeg', 60000, '2026-12-15T06:00:00.000Z'),
      fileRow('photo', 'image/jpeg', 38211, '2026-12-15T05:00:00.000Z'),
    ];
    const items = fileItemsOf(rows, labels);
    // "C" order: capital letters before small letters.
    expect(items.map((item) => item.slot)).toEqual([
      'photo',
      'signature',
      'document.Zeta',
      'document.caste_cert',
      'document.madhyamik_admit',
    ]);
    expect(items[0]).toStrictEqual({
      slot: 'photo',
      label: { en: 'Photograph', bn: 'ছবি' },
      contentType: 'image/jpeg',
      sizeBytes: 38211,
      checkedAt: '2026-12-15T05:00:00.000Z',
    });
    expect(items[1]?.label).toStrictEqual({ en: 'Signature', bn: 'স্বাক্ষর' });
    // A document that the published configuration does not have: label null.
    expect(items[3]).toMatchObject({ slot: 'document.caste_cert', label: null });
    expect(items[4]).toStrictEqual({
      slot: 'document.madhyamik_admit',
      label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
      contentType: 'application/pdf',
      sizeBytes: 204800,
      checkedAt: '2026-12-15T09:00:00.000Z',
    });
    // The content type comes from the row (pre-flight ruling F18), never a fixed value.
    expect(items[2]?.contentType).toBe('image/jpeg');
    for (const item of items) {
      expect(Object.keys(item)).toEqual(['slot', 'label', 'contentType', 'sizeBytes', 'checkedAt']);
    }
    expect(JSON.stringify(items)).not.toContain('files/');
    expect(JSON.stringify(items)).not.toContain('abcdefghijklmnopqrstuvwxyz');
    expect(fileItemsOf([], labels)).toEqual([]);
    expect(HELPDESK_DRIVE_TIMEOUT_MS).toBe(5000);
  });
});

describe('TC-R1-25-47 (unit) slotOfPath', () => {
  it.each([
    ['photo', 'photo'],
    ['signature', 'signature'],
    ['document.madhyamik_admit', { documentId: 'madhyamik_admit' }],
    ['document.caste_cert', { documentId: 'caste_cert' }],
    // The slot rule of parseSlot of @prb/application: a capital letter is a document ID.
    ['document.Caste', { documentId: 'Caste' }],
    [`document.a${'b'.repeat(63)}`, { documentId: `a${'b'.repeat(63)}` }],
  ])('TC-R1-25-47 %j is the slot %j', (text, expected) => {
    expect(slotOfPath(text)).toStrictEqual(expected);
  });

  it.each(['video', 'Photo', 'document.', 'document.1abc', `document.a${'b'.repeat(64)}`, 'a.b'])(
    'TC-R1-25-47 %j is unknown (404 slot_not_found)',
    (text) => {
      expect(slotOfPath(text)).toBe('unknown');
    },
  );

  it.each([
    'photo/../signature',
    'photo%2F..',
    '',
    ' photo',
    'photo ',
    'document.caste-cert',
    "photo' or 1=1--",
    'ছবি',
    'photo\u0000',
  ])('TC-R1-25-47 %j is not a slot (400)', (text) => {
    expect(slotOfPath(text)).toBeNull();
  });
});

describe('TC-R1-25-22 (unit) the form of a candidate ID', () => {
  it.each([
    '7d0c4a52-2f1e-4a8b-9c3d-5e6f7a8b9c0d',
    '7D0C4A52-2F1E-4A8B-9C3D-5E6F7A8B9C0D',
    '11111111-1111-4111-8111-111111111111',
    '01890a5d-ac96-774b-bcce-b302099a8057',
  ])('TC-R1-25-22 %s has the form', (text) => {
    expect(CANDIDATE_ID_PATTERN.test(text)).toBe(true);
  });

  it.each([
    'abc',
    '00000000-0000-0000-0000-000000000000',
    '7d0c4a52-2f1e-4a8b-9c3d-5e6f7a8b9c0d ',
    ' 7d0c4a52-2f1e-4a8b-9c3d-5e6f7a8b9c0d',
    '7d0c4a522f1e4a8b9c3d5e6f7a8b9c0d',
    '7d0c4a52-2f1e-0a8b-9c3d-5e6f7a8b9c0d',
    '7d0c4a52-2f1e-4a8b-7c3d-5e6f7a8b9c0d',
    "' or 1=1--",
    '',
  ])('TC-R1-25-22 %j does not have the form', (text) => {
    expect(CANDIDATE_ID_PATTERN.test(text)).toBe(false);
  });
});
