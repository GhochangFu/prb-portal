// The world W25 of the helpdesk tests of the admin group (R1-25): the files world of R1-15 (the
// candidate group, the store S and FILES_S3_* in process.env), the drives kpsi26 and wbpc26 (state
// ready, real drive databases; kpsi26 has the document madhyamik_admit) and the registry row wbps26
// (state creating), and the admin app M with the staff accounts of the test-case file (P16) and the
// clock at T0. The admin app has the key ring of the candidate world (the key k1). HW (the accounts
// H1 to H6 and their summary rows) is a seed of the test. Before each test: no staff row and no
// summary row (as the superuser with no trigger, a test reset). The rows of the seed (accounts,
// staff) are audited as 'test.seed'; the audit helpers of the world count only the rows of the
// test, so a test takes its counts after the seed.
// The profiles of HW (the Aadhaar of H1 with k1, of H3 with k9: profiles()) and the files of H1 and
// H2 (rows of the drive databases and objects of S: files()) are the part of HW that the detail
// and the link routes read. closedDrive() adds kpc26 (ready, its port closed) with a row of H2.
import { ADMIN_LOGIN_DRIVE_MIGRATION } from '@prb/db';
import { randomBytes } from 'node:crypto';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { J, PDF, sha } from '@prb/files/test-support';
import {
  activeGrantsOf,
  createStaffPasswordHasher,
  loadArgon2Params,
  revokeGrant,
  type StaffPasswordHasher,
} from '@prb/staff';
import { adminTestEnv, testPassword } from '@prb/testing';
import { driveDb, withAdmin } from '@prb/test-world';
import type { Kysely } from 'kysely';
import request from 'supertest';
import { afterAll, afterEach, beforeEach } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import type { Row } from './account-world.js';
import { seedSummary } from './applications-world.js';
import { testDrive, useAdminDriveLogin } from './draft-world.js';
import { rootPut, useFilesWorld } from './files-world.js';
import { LogCapture } from './helpers.js';
import { AA3, type ProfileWorld } from './profile-world.js';
import { stepOf } from './staff-totp.js';
import {
  CONSOLE_ORIGIN,
  IPA,
  SEEDS,
  UA,
  loginStaff,
  seedStaffAccount,
  type ApiApp as StaffApiApp,
  type Seeded,
  type Server,
  type StaffAccountSeed,
} from './staff-world.js';

export type { StaffApiApp, Seeded };
export { CONSOLE_ORIGIN, IPA, UA };

const CENTRAL = 'prb_central';
const ACCOUNT_T0 = Date.parse('2026-12-08T10:00:00.000Z');

// T0 of the test-case file (15:30 IST).
export const T0 = Date.parse('2026-12-16T10:00:00.000Z');
export const SEARCH = '/admin/v1/helpdesk/search';
export const CANDIDATES = '/admin/v1/helpdesk/candidates';
export const HELPDESK_DRIVES = ['kpsi26', 'wbpc26'] as const;
// The password of each candidate of the world (new for each test process).
export const CANDIDATE_PASSWORD = testPassword('candidate');

// The ISO text of T0 − seconds.
export function before(seconds: number): string {
  return new Date(T0 - seconds * 1000).toISOString();
}

export type HName = 'H1' | 'H2' | 'H3' | 'H4' | 'H5' | 'H6';

export interface HAccount {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
}

// The accounts of HW, in the order of the seed (the registration numbers WBPRB26R0000001 to
// WBPRB26R0000006).
export const HW: Record<HName, HAccount> = {
  H1: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876543210',
    email: 'ananya.mondal@example.com',
  },
  H2: {
    name: 'SHAIKH RAHMAN',
    dateOfBirth: '1999-01-15',
    mobile: '9830000002',
    email: 's.rahman@example.com',
  },
  H3: {
    name: 'রহিম শেখ'.normalize('NFC'),
    dateOfBirth: '1998-05-02',
    mobile: '9876500013',
    email: 'rahim.bn@example.com',
  },
  H4: {
    name: 'RAHIM SHEIKH',
    dateOfBirth: '1998-05-02',
    mobile: '9876500014',
    email: 'rahim.sheikh@example.com',
  },
  H5: {
    name: 'KARIM SHEIKH',
    dateOfBirth: '1998-05-02',
    mobile: '9876500015',
    email: 'karim@example.com',
  },
  H6: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-15',
    mobile: '9876500016',
    email: 'ananya.m2@example.com',
  },
};

// The Aadhaar number of H1 (stored with k1) and of H3 (stored, then its key ID set to k9).
export const H1_AADHAAR = '234567890124';
export const H3_AADHAAR = AA3;
// The drive that is ready but does not answer (TC-R1-25-41).
export const CLOSED_DRIVE = 'kpc26';

// The files of HW (the test-case file): FP, FS, FD (H1, kpsi26, checked), FP0 (replaced), FR
// (refused), FPW (H1, wbpc26, pending) and FP2 (H2, wbpc26, checked).
export type HFile = 'FP' | 'FS' | 'FD' | 'FP0' | 'FR' | 'FPW' | 'FP2';

interface FileSeed {
  candidate: HName;
  driveCode: string;
  slot: string;
  bytes: () => Uint8Array;
  contentType: string;
  state: 'pending' | 'checked' | 'refused' | 'replaced';
  checkedAt: string | null;
}

// The checked_at of the files (the issued_at is 60 s earlier).
export const FILE_SEEDS: Record<HFile, FileSeed> = {
  FP0: {
    candidate: 'H1',
    driveCode: 'kpsi26',
    slot: 'photo',
    bytes: () => J(138, 177, 30000, 2),
    contentType: 'image/jpeg',
    state: 'replaced',
    checkedAt: before(100000),
  },
  FR: {
    candidate: 'H1',
    driveCode: 'kpsi26',
    slot: 'photo',
    bytes: () => J(138, 177, 31000, 3),
    contentType: 'image/jpeg',
    state: 'refused',
    checkedAt: null,
  },
  FP: {
    candidate: 'H1',
    driveCode: 'kpsi26',
    slot: 'photo',
    bytes: () => J(138, 177, 38211),
    contentType: 'image/jpeg',
    state: 'checked',
    checkedAt: before(90000),
  },
  FS: {
    candidate: 'H1',
    driveCode: 'kpsi26',
    slot: 'signature',
    bytes: () => J(350, 90, 20480),
    contentType: 'image/jpeg',
    state: 'checked',
    checkedAt: before(89900),
  },
  FD: {
    candidate: 'H1',
    driveCode: 'kpsi26',
    slot: 'document.madhyamik_admit',
    bytes: () => PDF(204800),
    contentType: 'application/pdf',
    state: 'checked',
    checkedAt: before(89800),
  },
  FPW: {
    candidate: 'H1',
    driveCode: 'wbpc26',
    slot: 'photo',
    bytes: () => J(138, 177, 36000, 4),
    contentType: 'image/jpeg',
    state: 'pending',
    checkedAt: null,
  },
  FP2: {
    candidate: 'H2',
    driveCode: 'wbpc26',
    slot: 'photo',
    bytes: () => J(138, 177, 35000, 5),
    contentType: 'image/jpeg',
    state: 'checked',
    checkedAt: before(5000),
  },
};

// The values of a seeded file of HW.
export interface SeededFile {
  id: string; // application_file.id as text
  objectKey: string;
  bytes: Uint8Array;
}

const UPLOAD_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

// A new upload ID (26 characters of a-z and 2-7, the form of R1-15).
function uploadId(): string {
  return Array.from(randomBytes(26), (byte) => UPLOAD_ID_ALPHABET[byte % 32]).join('');
}

export type HelpdeskStaff = 'SA1' | 'PA1' | 'PA2' | 'PU1' | 'PU4' | 'PU6' | 'PU7' | 'VO1';

// The staff accounts of the test-case file (P16). PU7: its only grant is revoked after the seed.
const STAFF_SEEDS: Record<HelpdeskStaff, Omit<StaffAccountSeed, 'password'>> = {
  SA1: SEEDS.SA1,
  PA1: { ...SEEDS.PA1, name: 'ANITA ROY' },
  PA2: {
    email: 'pa2@prb.example.test',
    name: 'MOUSUMI SEN',
    role: 'prb_admin',
    enrolled: true,
    grants: [],
    mustChange: true,
  },
  PU1: { ...SEEDS.PU1, name: 'BIKASH SAHA' },
  PU4: {
    email: 'pu4@prb.example.test',
    name: 'MOUMITA SEN',
    role: 'prb_user',
    enrolled: true,
    grants: [{ code: 'duplicate.check', driveCode: null }],
  },
  PU6: {
    email: 'pu6@prb.example.test',
    name: 'SUMAN BERA',
    role: 'prb_user',
    enrolled: true,
    grants: [{ code: 'helpdesk.search', driveCode: 'wbpc26' }],
  },
  PU7: {
    email: 'pu7@prb.example.test',
    name: 'TAPAN KAR',
    role: 'prb_user',
    enrolled: true,
    grants: [{ code: 'helpdesk.search', driveCode: 'kpsi26' }],
  },
  VO1: SEEDS.VO1,
};

// The account IDs of HW.
export type HIds = Record<HName, string>;

export interface SendOptions {
  cookie?: string;
  body?: unknown;
  // A raw body text with the type application/json (a body that is not JSON, a key 2 times).
  raw?: string;
  query?: string; // the text after the path, with its '?'
  origin?: string | null; // default CONSOLE_ORIGIN; null sends no Origin
  headers?: Record<string, string>;
}

export interface HelpdeskWorld extends ProfileWorld {
  // HW: the accounts H1 to H6 (in this order) and their summary rows.
  hw(): Promise<HIds>;
  // 1 more account (for example H7 of TC-R1-25-26).
  candidate(input: HAccount): Promise<string>;
  // The profiles of HW: H1 (FULL with H1_AADHAAR, k1) and H3 (FULL with H3_AADHAAR, then the key
  // ID k9, not in the ring). H2, H4, H5 and H6 have no profile row. Gives the session cookie of H1
  // on the candidate app (the newest app of c()).
  profiles(ids: HIds): Promise<{ h1Cookie: string }>;
  // The files of HW: the rows in the drive databases and (for each row) the object in S.
  files(ids: HIds): Promise<Record<HFile, SeededFile>>;
  // kpc26 in drive_database (ready, 127.0.0.1 port 1) and its summary row of H2 (KC26000001).
  closedDrive(ids: HIds): Promise<void>;
  staff(name: HelpdeskStaff): Promise<Seeded>;
  // M with the settings of the world, these changes and the clock T0.
  admin(env?: Record<string, string>): Promise<StaffApiApp>;
  // The account, signed in on m (default: a new M).
  signedIn(
    name: HelpdeskStaff,
    m?: StaffApiApp,
  ): Promise<{ m: StaffApiApp; seeded: Seeded; cookie: string }>;
  // The audit counts of prb_central and of the 2 drive databases (rows of this test only for
  // prb_central; all rows for a drive database).
  counts(): Promise<Record<string, number>>;
  helpdeskEvents(): Promise<Row[]>; // the audit_event rows helpdesk.* of the test, ordered by id
}

function ignore(): void {
  // The error of a close of an app that did not start.
}

function sender(server: Server): StaffApiApp['send'] {
  return (method, path, options = {}) => {
    let call = request(server)
      [method](path)
      .set('X-Forwarded-For', options.ip ?? IPA)
      .set('User-Agent', UA);
    if (options.cookie !== undefined) call = call.set('Cookie', options.cookie);
    const origin = options.origin === undefined ? CONSOLE_ORIGIN : options.origin;
    if (origin !== null) call = call.set('Origin', origin);
    for (const [name, value] of Object.entries(options.headers ?? {})) call = call.set(name, value);
    return options.body === undefined ? call : call.send(options.body as object);
  };
}

// S(X, body): POST SEARCH with the JSON body (or the raw text), the Origin of the console.
export function S(
  m: StaffApiApp,
  cookie: string | undefined,
  body: unknown,
  options: Omit<SendOptions, 'cookie' | 'body'> = {},
): Promise<request.Response> {
  let call = request(m.server)
    .post(`${SEARCH}${options.query ?? ''}`)
    .set('X-Forwarded-For', IPA)
    .set('User-Agent', UA);
  const origin = options.origin === undefined ? CONSOLE_ORIGIN : options.origin;
  if (origin !== null) call = call.set('Origin', origin);
  if (cookie !== undefined) call = call.set('Cookie', cookie);
  for (const [name, value] of Object.entries(options.headers ?? {})) call = call.set(name, value);
  if (options.raw !== undefined) {
    return call.set('Content-Type', 'application/json').send(options.raw);
  }
  return body === undefined ? call : call.send(body as object);
}

// G(X, c): GET CANDIDATES/<c> (c as it is in the path: the test encodes it), the Origin of the
// console. `query`: the text after the path, with its '?'.
export function G(
  m: StaffApiApp,
  cookie: string | undefined,
  candidate: string,
  query = '',
): Promise<request.Response> {
  return m.send(
    'get',
    `${CANDIDATES}/${candidate}${query}`,
    cookie === undefined ? {} : { cookie },
  );
}

// Any method of HTTP on M, with the headers of the world (X-Forwarded-For IPA, User-Agent UA, the
// Origin of the console) and an optional cookie and JSON body.
export function call(
  m: StaffApiApp,
  method: 'get' | 'head' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  options: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<request.Response> {
  let made = request(m.server)
    [method](path)
    .set('X-Forwarded-For', IPA)
    .set('User-Agent', UA)
    .set('Origin', CONSOLE_ORIGIN);
  if (options.cookie !== undefined) made = made.set('Cookie', options.cookie);
  for (const [name, value] of Object.entries(options.headers ?? {})) made = made.set(name, value);
  return options.body === undefined ? made : made.send(options.body as object);
}

// L(X, c, d, slot): GET CANDIDATES/<c>/files/<d>/<slot>/link (each part as it is in the path: the
// test encodes it). `method`: another method (for example head).
export function L(
  m: StaffApiApp,
  cookie: string | undefined,
  candidate: string,
  driveCode: string,
  slot: string,
  options: { method?: 'get' | 'head'; headers?: Record<string, string> } = {},
): Promise<request.Response> {
  return call(m, options.method ?? 'get', linkPath(candidate, driveCode, slot), {
    ...(cookie === undefined ? {} : { cookie }),
    ...(options.headers === undefined ? {} : { headers: options.headers }),
  });
}

// The path of L.
export function linkPath(candidate: string, driveCode: string, slot: string): string {
  return `${CANDIDATES}/${candidate}/files/${driveCode}/${slot}/link`;
}

// The summary rows of HW (with the deleted row of kpsi26).
function summaryOf(ids: HIds) {
  return [
    {
      driveCode: 'kpsi26',
      applicationId: 1,
      candidateId: ids.H1,
      applicationNo: 'KS26000001',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: before(86400),
    },
    {
      driveCode: 'wbpc26',
      applicationId: -1,
      candidateId: ids.H1,
      applicationNo: null,
      state: 'draft',
      paymentState: null,
      changedAt: before(7200),
    },
    {
      driveCode: 'wbpc26',
      applicationId: 7,
      candidateId: ids.H2,
      applicationNo: 'WC26000007',
      state: 'submitted',
      paymentState: 'pending',
      changedAt: before(3600),
    },
    {
      driveCode: 'kpsi26',
      applicationId: 2,
      candidateId: ids.H3,
      applicationNo: 'KS26000002',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: before(1800),
    },
    {
      driveCode: 'kpsi26',
      applicationId: 3,
      candidateId: ids.H6,
      applicationNo: 'KS26000003',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: before(600),
    },
    {
      driveCode: 'kpsi26',
      applicationId: 9,
      candidateId: null,
      applicationNo: 'KS26000009',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: before(600),
      deleted: true,
    },
  ];
}

// The document of the drive file of kpsi26 (the test-case file).
function kpsi26Edit(config: Record<string, unknown>): void {
  (config.rules as Record<string, unknown>).documents = [
    { id: 'madhyamik_admit', label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' } },
  ];
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
export function useHelpdeskWorld(): () => HelpdeskWorld {
  const files = useFilesWorld();
  let staffDb: Kysely<unknown> | undefined;
  let hasher: StaffPasswordHasher | undefined;
  const closers: (() => Promise<unknown>)[] = [];
  let world: HelpdeskWorld | undefined;

  beforeEach(async () => {
    const base = files();
    staffDb ??= openDatabase<unknown>(parseConnectionUrl(base.pg.appUrl), 2);
    hasher ??= await createStaffPasswordHasher(loadArgon2Params({}));
    const db = staffDb;
    const staffHasher = hasher;
    // No trigger runs: a test reset, not a change of the portal. The configuration rows of the 2
    // drives go before testDrive puts version 1 in again.
    await base.pg.guardOff(CENTRAL, async (c) => {
      await c.query('delete from public.candidate_summary');
      await c.query('delete from public.drive_database where drive_code = $1', [CLOSED_DRIVE]);
      await c.query('delete from public.staff_recovery_code');
      await c.query('delete from public.staff_permission_grant');
      await c.query('delete from public.staff_account');
      const codes = [...HELPDESK_DRIVES];
      await c.query(
        'delete from public.drive_config_recheck_mark where recheck_id in (select id from public.drive_config_recheck where drive_code = any($1::text[]))',
        [codes],
      );
      await c.query(
        'delete from public.drive_config_recheck_item where recheck_id in (select id from public.drive_config_recheck where drive_code = any($1::text[]))',
        [codes],
      );
      await c.query('delete from public.drive_config_recheck where drive_code = any($1::text[])', [
        codes,
      ]);
      await c.query('delete from public.drive_config_publish where drive_code = any($1::text[])', [
        codes,
      ]);
      await c.query('delete from public.drive_config_test_set where drive_code = any($1::text[])', [
        codes,
      ]);
      await c.query('delete from public.drive_config_version where drive_code = any($1::text[])', [
        codes,
      ]);
    });
    await testDrive(base, 'kpsi26', kpsi26Edit);
    await testDrive(base, 'wbpc26');
    await base.pg.guardOff(CENTRAL, async (c) => {
      await c.query(
        "update public.drive_database set state = 'ready' where drive_code = any($1::text[])",
        [[...HELPDESK_DRIVES]],
      );
      await c.query(
        "insert into public.drive_database (drive_code, host, port, database_name, state) values ('wbps26', $1, $2, 'prb_drive_wbps26', 'creating') on conflict (drive_code) do update set state = 'creating'",
        [base.pg.host, base.pg.port],
      );
    });
    // The clock of the world is T0 of R1-25.
    base.at((T0 - ACCOUNT_T0) / 1000);
    const staffEnv: Record<string, string> = {
      ...adminTestEnv(),
      // The key ring of the candidate world: M decrypts what C encrypted (the key k1).
      AADHAAR_ENC_KEYS: base.env.AADHAAR_ENC_KEYS ?? '',
      AADHAAR_ENC_ACTIVE_KEY_ID: base.env.AADHAAR_ENC_ACTIVE_KEY_ID ?? '',
    };

    const candidate = async (input: HAccount): Promise<string> => {
      const account = await base.seedAccount({ ...input, password: CANDIDATE_PASSWORD });
      return account.id;
    };

    const extensions: Omit<HelpdeskWorld, keyof ProfileWorld> = {
      async hw() {
        const ids = {} as HIds;
        for (const name of Object.keys(HW) as HName[]) ids[name] = await candidate(HW[name]);
        await seedSummary(base, summaryOf(ids));
        return ids;
      },
      candidate,
      async profiles(ids) {
        const c = await base.c();
        const h1Cookie = await base.login(c, HW.H1.mobile, CANDIDATE_PASSWORD);
        await base.full(h1Cookie, H1_AADHAAR);
        const h3Cookie = await base.login(c, HW.H3.mobile, CANDIDATE_PASSWORD);
        await base.full(h3Cookie, H3_AADHAAR);
        // A key ID that is not in the ring of M (a test change, no trigger runs).
        await base.pg.guardOff(CENTRAL, async (pg) => {
          await pg.query(
            "update public.candidate_profile set aadhaar_key_id = 'k9' where account_id = $1",
            [ids.H3],
          );
        });
        return { h1Cookie };
      },
      async files(ids) {
        const seeded = {} as Record<HFile, SeededFile>;
        for (const name of Object.keys(FILE_SEEDS) as HFile[]) {
          const seed = FILE_SEEDS[name];
          const bytes = seed.bytes();
          const upload = uploadId();
          const objectKey = `files/${seed.driveCode}/${upload}`;
          await rootPut(objectKey, bytes, seed.contentType);
          const checkedAt =
            seed.state === 'refused' || seed.state === 'pending' ? null : seed.checkedAt;
          const issuedAt = new Date(Date.parse(seed.checkedAt ?? before(95000)) - 60_000);
          const id = await base.pg.guardOff(driveDb(seed.driveCode), async (pg) => {
            const inserted = await pg.query<{ id: string }>(
              'insert into public.application_file (candidate_id, upload_id, slot, object_key, content_type, size_bytes, sha256, config_version, state, refusal_code, issued_at, checked_at) values ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10, $11) returning id::text as id',
              [
                ids[seed.candidate],
                upload,
                seed.slot,
                objectKey,
                seed.contentType,
                bytes.length,
                sha(bytes),
                seed.state,
                seed.state === 'refused' ? 'type_mismatch' : null,
                issuedAt.toISOString(),
                checkedAt,
              ],
            );
            return inserted.rows[0]?.id ?? '';
          });
          seeded[name] = { id, objectKey, bytes };
        }
        return seeded;
      },
      async closedDrive(ids) {
        await base.pg.guardOff(CENTRAL, async (c) => {
          await c.query(
            "insert into public.drive_database (drive_code, host, port, database_name, state, schema_version) values ($1, '127.0.0.1', 1, $2, 'ready', $3) on conflict (drive_code) do update set host = excluded.host, port = excluded.port, state = excluded.state, schema_version = excluded.schema_version",
            [CLOSED_DRIVE, driveDb(CLOSED_DRIVE), ADMIN_LOGIN_DRIVE_MIGRATION],
          );
        });
        await seedSummary(base, [
          {
            driveCode: CLOSED_DRIVE,
            applicationId: 1,
            candidateId: ids.H2,
            applicationNo: 'KC26000001',
            state: 'submitted',
            paymentState: 'pending',
            changedAt: before(7200),
          },
        ]);
      },
      async staff(name) {
        const seeded = await seedStaffAccount(
          {
            db,
            hasher: staffHasher,
            totpKey: Buffer.from(staffEnv.STAFF_TOTP_KEY ?? '', 'base64'),
            now: base.now(),
          },
          { ...STAFF_SEEDS[name], password: testPassword('staff') },
        );
        if (name === 'PU7') {
          const id = seeded.account.id;
          await withAudit(
            db,
            {
              actorId: null,
              actorRole: 'system',
              action: 'test.seed',
              objectType: 'staff_account',
              objectId: id,
              ip: null,
            },
            async (trx) => {
              for (const grant of await activeGrantsOf(trx, id)) {
                await revokeGrant(trx, { id: grant.id, accountId: id, now: base.now() });
              }
            },
          );
        }
        return seeded;
      },
      async admin(env = {}) {
        const config = loadApiConfig({
          ...base.env,
          NODE_ENV: 'test',
          API_GROUP: 'admin',
          PORT: '3000',
          CENTRAL_DATABASE_URL: base.pg.adminGroupUrl,
          REDIS_URL: base.redisUrl,
          LOG_LEVEL: 'info',
          TRUST_PROXY_HOPS: '1',
          ...staffEnv,
          ...env,
        });
        const logs = new LogCapture();
        const made = await createApp(config, { logStream: logs, staff: { now: () => base.now() } });
        try {
          await made.init();
          useAdminDriveLogin(made, base.pg.adminGroupUrl);
        } catch (error) {
          await made.close().catch(ignore);
          throw error;
        }
        closers.unshift(() => made.close());
        const server = made.getHttpServer() as Server;
        return {
          app: made,
          server,
          logs,
          send: sender(server),
          runtime: () => made.get<StaffRuntime>(STAFF_RUNTIME, { strict: false }),
        };
      },
      async signedIn(name, on) {
        const seeded = await self.staff(name);
        const m = on ?? (await self.admin());
        const cookie = await loginStaff(m, seeded, stepOf(base.now().getTime()));
        return { m, seeded, cookie };
      },
      async counts() {
        const central = await base.auditCounts();
        const result: Record<string, number> = {
          'prb_central.audit_event': central.event,
          'prb_central.audit_change': central.change,
        };
        for (const code of HELPDESK_DRIVES) {
          const row = await withAdmin(base.pg, driveDb(code), async (c) => {
            const counted = await c.query<{ event: number; change: number }>(
              'select (select count(*) from audit_event)::int as event, (select count(*) from audit_change)::int as change',
            );
            return counted.rows[0];
          });
          result[`${code}.audit_event`] = row?.event ?? -1;
          result[`${code}.audit_change`] = row?.change ?? -1;
        }
        return result;
      },
      async helpdeskEvents() {
        const rows = await base.auditEvents();
        return rows.filter(
          (row) => typeof row.action === 'string' && row.action.startsWith('helpdesk.'),
        );
      },
    };
    const self: HelpdeskWorld = Object.assign(base, extensions);
    world = self;
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
    world = undefined;
  });

  afterAll(async () => {
    await staffDb?.destroy();
  });

  return () => {
    if (world === undefined) throw new Error('the helpdesk world runs only in a test');
    return world;
  };
}

// The answers of the flow of TC-R1-25-34 for 1 caller: [label, response].
export type FlowAnswers = [string, request.Response][];

// The 5 searches of the flow (1 of each kind).
export const FLOW_SEARCHES = [
  { kind: 'application_no', value: 'KS26000001' },
  { kind: 'registration_no', value: 'WBPRB26R0000001' },
  { kind: 'mobile', value: '9876543210' },
  { kind: 'email', value: 'ananya.mondal@example.com' },
  { kind: 'name_dob', value: 'RAHIM SHEIKH', dateOfBirth: '1998-05-02' },
] as const;

// The files of H1 and H2 that each caller of the flow can open (a checked file in a drive of its
// scope): [candidate, drive, slot].
export const FLOW_FILES: Record<'SA1' | 'PU1' | 'PU6', [HName, string, string][]> = {
  SA1: [
    ['H1', 'kpsi26', 'photo'],
    ['H1', 'kpsi26', 'signature'],
    ['H1', 'kpsi26', 'document.madhyamik_admit'],
    ['H2', 'wbpc26', 'photo'],
  ],
  PU1: [
    ['H1', 'kpsi26', 'photo'],
    ['H1', 'kpsi26', 'signature'],
    ['H1', 'kpsi26', 'document.madhyamik_admit'],
  ],
  PU6: [['H2', 'wbpc26', 'photo']],
};

// The flow of TC-R1-25-34 for 1 caller: 1 search of each kind, G of H1 to H6, and L of the files
// (FLOW_FILES of the caller; PA1 sends the files of SA1).
export async function flowOf(
  m: StaffApiApp,
  cookie: string,
  ids: HIds,
  files: [HName, string, string][],
): Promise<FlowAnswers> {
  const answers: FlowAnswers = [];
  for (const body of FLOW_SEARCHES) answers.push([`S ${body.kind}`, await S(m, cookie, body)]);
  for (const name of Object.keys(HW) as HName[]) {
    answers.push([`G ${name}`, await G(m, cookie, ids[name])]);
  }
  for (const [name, driveCode, slot] of files) {
    answers.push([
      `L ${name} ${driveCode} ${slot}`,
      await L(m, cookie, ids[name], driveCode, slot),
    ]);
  }
  return answers;
}

// All rows of each table of the database except audit_event, as sorted XML texts (a dump for
// "no data change"), read as the superuser.
export async function dumpOf(
  w: HelpdeskWorld,
  database: string,
): Promise<Record<string, string[]>> {
  return withAdmin(w.pg, database, async (c) => {
    const tables = await c.query<{ name: string }>(
      "select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'audit_event' order by table_name",
    );
    const dump: Record<string, string[]> = {};
    for (const { name } of tables.rows) {
      // Each row of the table as an XML text (query_to_xml with the name as a parameter).
      const rows = await c.query<{ row: string }>(
        "select unnest(xpath('/table/row', query_to_xml(format('select * from public.%I', $1::text), true, false, '')))::text as row",
        [name],
      );
      dump[name] = rows.rows.map((row) => row.row).sort();
    }
    return dump;
  });
}
