// The helpdesk world of the console e2e tests (R1-25): HW of the test-case file (the candidate
// accounts H1 to H6 and their candidate_summary rows) and the 21 accounts of TC-R1-25-31 (b). Test
// support (no test). The console e2e services have no candidate group: the accounts come from
// insertAccount of @prb/accounts in withAudit (as duplicate-world.ts), the summary rows from fixed
// inserts as the superuser (no trigger). reset() makes the start of each helpdesk test: no
// candidate, no summary row, the registration numbers start again at 1 (so H1 is WBPRB26R0000001),
// kpsi26 and wbpc26 ready, kpc26 failed, and the clock of M at T25. The search events are the
// audit events helpdesk.search of M in the running test.
// Task 11 adds the part of HW that the detail page reads: the profiles (the Aadhaar of H1 with the
// key k1 of M, of H3 with the key ID k9 that is not in the ring), the application_file rows of H1
// and H2 in the drive databases, the published configuration of kpsi26 with the document
// madhyamik_admit (open point 2 of the plan: only in the helpdesk tests, and reset() removes it, so
// the drive lists of the R1-24 and R1-29 tests do not change), kpc26 ready with its port closed,
// and an account with a long name and a long e-mail address. reset() also removes these rows,
// gives kpc26 its port back (and starts M again after a use of the closed port: M keeps 1 pool for
// each drive) and gives back the INSERT of prb_app on audit_event.
// Task 12 adds the objects of the checked files in the store S (files()) and the file link events.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { insertAccount } from '@prb/accounts';
import { withAudit } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import { publishForTest } from '@prb/drive-config/test-support';
import { createFileStore, loadFilesConfig } from '@prb/files';
import { J, PDF } from '@prb/files/test-support';
import { encryptAadhaar, loadAadhaarKeyRing, writeSection } from '@prb/profile';
import pg from 'pg';
import {
  asApp,
  clearCandidates,
  guardOff,
  SEED_CONTEXT,
  seedHash,
  setting,
} from './candidate-seed';
import { control } from './control';
import type { Row, World } from './world';

// T0 of the test-case file of R1-25 (15:30 IST).
export const T25 = Date.parse('2026-12-16T10:00:00.000Z');
export const SEARCH_ROUTE = '/helpdesk/search';
export const M_HELPDESK = '/admin/v1/helpdesk';

export type HName = 'H1' | 'H2' | 'H3' | 'H4' | 'H5' | 'H6';
export type HIds = Record<HName, string>;

export interface HAccount {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
}

// The accounts of HW, in the order of the seed (WBPRB26R0000001 to WBPRB26R0000006).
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

/** The texts that no answer to a caller with no access shows ("No candidate value"). */
export const CANDIDATE_VALUES: readonly string[] = [
  '9876543210',
  '98765 43210',
  'ananya.mondal@example.com',
  'ANANYA MONDAL',
  'Ananya Mondal',
  'ananya mondal',
  'রহিম শেখ',
  '2003-08-14',
  '14-08-2003',
  'KS26000001',
  'WBPRB26R0000001',
  '234567890124',
  'files/',
  'X-Amz-',
];

// The ISO text of T25 − seconds.
function before(seconds: number): string {
  return new Date(T25 - seconds * 1000).toISOString();
}

interface SummarySeed {
  driveCode: string;
  applicationId: number;
  candidate: HName | null;
  applicationNo: string | null;
  state: string;
  paymentState: string | null;
  changedAt: string;
  deleted?: boolean;
}

// The summary rows of HW (with the deleted row of kpsi26 that has no candidate).
const SUMMARY: readonly SummarySeed[] = [
  {
    driveCode: 'kpsi26',
    applicationId: 1,
    candidate: 'H1',
    applicationNo: 'KS26000001',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: before(86400),
  },
  {
    driveCode: 'wbpc26',
    applicationId: -1,
    candidate: 'H1',
    applicationNo: null,
    state: 'draft',
    paymentState: null,
    changedAt: before(7200),
  },
  {
    driveCode: 'wbpc26',
    applicationId: 7,
    candidate: 'H2',
    applicationNo: 'WC26000007',
    state: 'submitted',
    paymentState: 'pending',
    changedAt: before(3600),
  },
  {
    driveCode: 'kpsi26',
    applicationId: 2,
    candidate: 'H3',
    applicationNo: 'KS26000002',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: before(1800),
  },
  {
    driveCode: 'kpsi26',
    applicationId: 3,
    candidate: 'H6',
    applicationNo: 'KS26000003',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: before(600),
  },
  {
    driveCode: 'kpsi26',
    applicationId: 9,
    candidate: null,
    applicationNo: 'KS26000009',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: before(600),
    deleted: true,
  },
];

// The Aadhaar number of H1 (stored with the key k1 of M) and of H3 (stored, then its key ID set to
// k9, a key ID that is not in the ring of M).
export const H1_AADHAAR = '234567890124';
const H3_AADHAAR = '456789012341';
// The drive that is ready but does not answer (TC-R1-25-41, -77).
export const CLOSED_DRIVE = 'kpc26';
// The port of a closed drive: nothing listens on port 1.
const CLOSED_PORT = 1;
// The document of the published configuration of kpsi26 (the test-case file).
export const MADHYAMIK = { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' };
const KPSI26 = 'kpsi26';
const FILE_DRIVES = ['kpsi26', 'wbpc26'] as const;

// The files of HW (the test-case file): FP, FS, FD (H1, kpsi26, checked), FP0 (replaced), FR
// (refused), FPW (H1, wbpc26, pending) and FP2 (H2, wbpc26, checked). Task 12: the checked files
// have the bytes of the test-case file (made at test time by @prb/files/test-support, no file in
// git) and an object in the store S with the key of the row; the other rows have random bytes of
// the size and no object. A key is new in each test (a new upload ID), so an object of an earlier
// test is never read again: reset() needs no delete in S.
interface FileSeed {
  candidate: HName;
  driveCode: (typeof FILE_DRIVES)[number];
  slot: string;
  size: number;
  contentType: 'image/jpeg' | 'application/pdf';
  state: 'pending' | 'checked' | 'refused' | 'replaced';
  checkedAt: string | null;
  bytes?: () => Uint8Array; // a checked file: the bytes of its object
}

// The bytes of the checked files, made once in each test worker.
const made = new Map<string, Uint8Array>();
function once(name: string, make: () => Uint8Array): () => Uint8Array {
  return () => {
    let bytes = made.get(name);
    if (bytes === undefined) {
      bytes = make();
      made.set(name, bytes);
    }
    return bytes;
  };
}

/** FP = J(138,177,38211), FS = J(350,90,20480), FD = PDF(204800), FP2 (H2, wbpc26). */
export const FILE_BYTES = {
  FP: once('FP', () => J(138, 177, 38211)),
  FS: once('FS', () => J(350, 90, 20480)),
  FD: once('FD', () => PDF(204800)),
  FP2: once('FP2', () => J(138, 177, 35000, 2)),
};

/** The object keys of the checked files of the last files() of this worker (TC-R1-25-58). */
export interface SeededFile {
  candidate: HName;
  driveCode: string;
  slot: string;
  objectKey: string;
}

const FILE_SEEDS: readonly FileSeed[] = [
  {
    candidate: 'H1',
    driveCode: 'kpsi26',
    slot: 'photo',
    size: 30000,
    contentType: 'image/jpeg',
    state: 'replaced',
    checkedAt: before(100000),
  },
  {
    candidate: 'H1',
    driveCode: 'kpsi26',
    slot: 'photo',
    size: 31000,
    contentType: 'image/jpeg',
    state: 'refused',
    checkedAt: null,
  },
  {
    candidate: 'H1',
    driveCode: 'kpsi26',
    slot: 'photo',
    size: 38211,
    contentType: 'image/jpeg',
    state: 'checked',
    checkedAt: before(90000),
    bytes: FILE_BYTES.FP,
  },
  {
    candidate: 'H1',
    driveCode: 'kpsi26',
    slot: 'signature',
    size: 20480,
    contentType: 'image/jpeg',
    state: 'checked',
    checkedAt: before(89900),
    bytes: FILE_BYTES.FS,
  },
  {
    candidate: 'H1',
    driveCode: 'kpsi26',
    slot: 'document.madhyamik_admit',
    size: 204800,
    contentType: 'application/pdf',
    state: 'checked',
    checkedAt: before(89800),
    bytes: FILE_BYTES.FD,
  },
  {
    candidate: 'H1',
    driveCode: 'wbpc26',
    slot: 'photo',
    size: 36000,
    contentType: 'image/jpeg',
    state: 'pending',
    checkedAt: null,
  },
  {
    candidate: 'H2',
    driveCode: 'wbpc26',
    slot: 'photo',
    size: 35000,
    contentType: 'image/jpeg',
    state: 'checked',
    checkedAt: before(5000),
    bytes: FILE_BYTES.FP2,
  },
];

const UPLOAD_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

// A new upload ID (26 characters of a-z and 2-7, the form of R1-15).
function uploadId(): string {
  return Array.from(randomBytes(26), (byte) => UPLOAD_ID_ALPHABET[byte % 32]).join('');
}

/** The account with a name of 100 characters and an e-mail address of 254 characters (TC-82). */
export const LONG: HAccount = {
  name: `${'ANANYA '.repeat(14)}MO`,
  dateOfBirth: '2001-02-03',
  mobile: '9876500082',
  email: `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(58)}.in`,
};

export interface HelpdeskE2e {
  reset(): Promise<void>;
  /** HW: the accounts H1 to H6 (in this order) and their summary rows. */
  hw(): Promise<HIds>;
  /** n accounts `PRIYA DAS`, 2000-01-01 (TC-R1-25-31), in the order of the seed. */
  priya(n: number): Promise<string[]>;
  /** The audit events helpdesk.search of the running test, in their order. */
  searchEvents(): Promise<Row[]>;
  /** The audit events helpdesk.candidate_read of the running test, in their order. */
  readEvents(): Promise<Row[]>;
  /** The audit events helpdesk.file_link_issued of the running test, in their order. */
  linkEvents(): Promise<Row[]>;
  /**
   * The profiles of HW: H1 (personal details and the Aadhaar number with the key k1 of M) and H3
   * (the same, then the key ID k9). The other accounts have no profile row.
   */
  profiles(ids: HIds): Promise<void>;
  /**
   * A permanent address in West Bengal, in the district of masterWorld, for an account of
   * `profiles` (its profile has version 2). The detail page shows the state and the district as
   * groups in the group of the address (R1-161).
   */
  address(accountId: string): Promise<void>;
  /**
   * The application_file rows of HW in the drive databases kpsi26 and wbpc26, and the object of
   * each checked file in the store S. Gives the checked files with their object keys.
   */
  files(ids: HIds): Promise<SeededFile[]>;
  /** Version 1 of kpsi26, published, with the document madhyamik_admit (P8). */
  kpsi26Config(times?: { opensAt: string; closesAt: string }): Promise<void>;
  /** kpc26 ready with its port closed, and the summary row of H2 in it (KC26000001). */
  closedDrive(ids: HIds): Promise<void>;
  /** LONG with a submitted application in kpsi26 (TC-R1-25-82). */
  long(): Promise<string>;
  /** Takes away (false) or gives back (true) the INSERT of prb_app on audit_event. */
  auditInsert(on: boolean): Promise<void>;
}

// The accounts in this order, each in its own withAudit, at the time of the clock of M.
async function insertAccounts(inputs: readonly HAccount[]): Promise<string[]> {
  const now = new Date(await control.now());
  const hash = await seedHash();
  return asApp(async (db) => {
    const ids: string[] = [];
    for (const input of inputs) {
      const id = randomUUID();
      await withAudit(db, { ...SEED_CONTEXT, objectId: id }, (trx) =>
        insertAccount(trx, { id, ...input, passwordHash: hash, now }),
      );
      ids.push(id);
    }
    return ids;
  });
}

// The summary rows, as the superuser with no trigger.
async function insertSummary(
  rows: readonly (Omit<SummarySeed, 'candidate'> & { candidateId: string | null })[],
): Promise<void> {
  await guardOff(async (c) => {
    for (const row of rows) {
      await c.query(
        'insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at, version, deleted) values ($1, $2, $3, $4, $5, $6, null, $7::timestamptz, 1, $8)',
        [
          row.driveCode,
          row.applicationId,
          row.candidateId,
          row.applicationNo,
          row.state,
          row.paymentState,
          row.changedAt,
          row.deleted ?? false,
        ],
      );
    }
  });
}

// The superuser on the drive database of the code, with no trigger, for the time of fn.
async function onDrive<T>(code: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = new URL(setting('PRB_E2E_ADMIN_URL'));
  url.pathname = `/prb_drive_${code}`;
  const client = new pg.Client({ connectionString: url.toString() });
  client.on('error', () => undefined);
  await client.connect();
  try {
    await client.query('set session_replication_role = replica');
    return await fn(client);
  } finally {
    await client.end();
  }
}

// The profile of the account: the personal section, then the Aadhaar number (2 versions).
async function writeProfile(accountId: string, aadhaar: string): Promise<void> {
  const ring = loadAadhaarKeyRing({
    AADHAAR_ENC_KEYS: setting('PRB_E2E_AADHAAR_KEYS'),
    AADHAAR_ENC_ACTIVE_KEY_ID: setting('PRB_E2E_AADHAAR_ACTIVE_KEY_ID'),
  });
  await asApp((db) =>
    withAudit(
      db,
      { ...SEED_CONTEXT, objectType: 'candidate_profile', objectId: accountId },
      async (trx) => {
        await writeSection(
          trx,
          accountId,
          0,
          {
            section: 'personal',
            values: {
              fatherName: 'SUBRATA MONDAL',
              motherName: 'MITA MONDAL',
              gender: 'female',
              category: 'UR',
              // R1-61: the legacy fields; the detail shows them through the profile view.
              maritalStatus: 'unmarried',
              husbandName: null,
              religion: null,
              religionOther: null,
              community: null,
              obcCommunity: null,
            },
          },
          new Date(),
        );
        await writeSection(
          trx,
          accountId,
          1,
          {
            section: 'aadhaar',
            value: encryptAadhaar(ring, accountId, aadhaar),
          },
          new Date(),
        );
      },
    ),
  );
}

// The configuration of kpsi26: the drive file of wbp_cons_2024 with the code and the document of
// the test-case file. readConfigVersion checks the SHA-256 of the stored text and loads it.
// times: other application times, with no edit window (R1-105: a drive that closes soon).
async function kpsi26Version(times?: {
  opensAt: string;
  closesAt: string;
}): Promise<{ content: string; hash: string }> {
  const text = await readFile(join(DEFAULT_DRIVES_ROOT, 'wbp_cons_2024', 'v1.json'), 'utf8');
  const config = JSON.parse(text) as Record<string, unknown>;
  config.driveCode = KPSI26;
  config.version = 1;
  if (times !== undefined) {
    config.opensAt = times.opensAt;
    config.closesAt = times.closesAt;
    delete config.editWindow;
  }
  const rules = config.rules as Record<string, unknown>;
  rules.version = `${KPSI26}.v1`;
  rules.documents = [{ id: 'madhyamik_admit', label: MADHYAMIK }];
  const content = JSON.stringify(config);
  return { content, hash: createHash('sha256').update(content, 'utf8').digest('hex') };
}

export function helpdeskWorld(world: World): HelpdeskE2e {
  const auditInsert = (on: boolean): Promise<void> =>
    guardOff(async (c) => {
      await (on
        ? c.query('grant insert on public.audit_event to prb_app')
        : c.query('revoke insert on public.audit_event from prb_app'));
    });
  return {
    async reset() {
      await auditInsert(true);
      const closed = await guardOff(async (c) => {
        await clearCandidates(c);
        await c.query('alter sequence public.candidate_registration_no_seq restart with 1');
        // The configuration of kpsi26 of kpsi26Config() (it has no other version in the services).
        await c.query('delete from public.drive_config_publish where drive_code = $1', [KPSI26]);
        await c.query('delete from public.drive_config_test_set where drive_code = $1', [KPSI26]);
        await c.query('delete from public.drive_config_version where drive_code = $1', [KPSI26]);
        // kpc26 gets the host and the port of kpsi26 back (the same server); clearCandidates set it
        // failed.
        const found = await c.query<{ port: number }>(
          'select port from public.drive_database where drive_code = $1',
          [CLOSED_DRIVE],
        );
        await c.query(
          'update public.drive_database set host = k.host, port = k.port from public.drive_database k where k.drive_code = $1 and public.drive_database.drive_code = $2',
          [KPSI26, CLOSED_DRIVE],
        );
        return found.rows[0]?.port === CLOSED_PORT;
      });
      for (const code of FILE_DRIVES) {
        await onDrive(code, (c) => c.query('delete from public.application_file'));
      }
      // M keeps the pool of kpc26 with the closed port: a new M opens it again.
      if (closed) await control.mStart({});
      await control.clock(T25);
    },
    async hw() {
      const names = Object.keys(HW) as HName[];
      const made = await insertAccounts(names.map((name) => HW[name]));
      const ids = Object.fromEntries(names.map((name, index) => [name, made[index]])) as HIds;
      await insertSummary(
        SUMMARY.map(({ candidate, ...row }) => ({
          ...row,
          candidateId: candidate === null ? null : ids[candidate],
        })),
      );
      return ids;
    },
    priya(n) {
      return insertAccounts(
        Array.from({ length: n }, (_, index) => ({
          name: 'PRIYA DAS',
          dateOfBirth: '2000-01-01',
          mobile: `9700000${String(index + 1).padStart(3, '0')}`,
          email: `priya${String(index + 1)}@example.com`,
        })),
      );
    },
    searchEvents: () => world.auditEvents('helpdesk.search'),
    readEvents: () => world.auditEvents('helpdesk.candidate_read'),
    linkEvents: () => world.auditEvents('helpdesk.file_link_issued'),
    async profiles(ids) {
      await writeProfile(ids.H1, H1_AADHAAR);
      await writeProfile(ids.H3, H3_AADHAAR);
      // A key ID that is not in the ring of M (a test change, no trigger runs).
      await guardOff(async (c) => {
        await c.query(
          "update public.candidate_profile set aadhaar_key_id = 'k9' where account_id = $1",
          [ids.H3],
        );
      });
    },
    async address(accountId) {
      const values = {
        permanent: {
          stateCode: 'IN-WB',
          line: '12/3 Station Road, Ushagram',
          districtCode: 'TD1',
          districtName: null,
          policeStationCode: 'TP111',
          policeStationName: null,
          postOffice: 'Ushagram',
          pinCode: '713303',
          railwayStation: 'Asansol Junction',
        },
        communicationSameAsPermanent: true,
        communication: null,
      };
      await asApp((db) =>
        withAudit(
          db,
          { ...SEED_CONTEXT, objectType: 'candidate_profile', objectId: accountId },
          async (trx) => {
            await writeSection(trx, accountId, 2, { section: 'address', values }, new Date());
          },
        ),
      );
    },
    async files(ids) {
      const store = createFileStore(
        loadFilesConfig({
          NODE_ENV: 'test',
          FILES_S3_BUCKET: setting('PRB_E2E_FILES_BUCKET'),
          FILES_S3_ENDPOINT: setting('PRB_E2E_FILES_ENDPOINT'),
          FILES_S3_PUBLIC_ENDPOINT: setting('PRB_E2E_FILES_PUBLIC_ENDPOINT'),
          FILES_S3_REGION: setting('PRB_E2E_FILES_REGION'),
          FILES_S3_ACCESS_KEY_ID: setting('PRB_E2E_FILES_ACCESS_KEY_ID'),
          FILES_S3_SECRET_ACCESS_KEY: setting('PRB_E2E_FILES_SECRET_ACCESS_KEY'),
        }),
      );
      const checked: SeededFile[] = [];
      try {
        for (const seed of FILE_SEEDS) {
          const bytes = seed.bytes?.() ?? randomBytes(seed.size);
          const upload = uploadId();
          const objectKey = `files/${seed.driveCode}/${upload}`;
          if (seed.bytes !== undefined) {
            await store.put(objectKey, bytes, seed.contentType);
            checked.push({
              candidate: seed.candidate,
              driveCode: seed.driveCode,
              slot: seed.slot,
              objectKey,
            });
          }
          const checkedAt =
            seed.state === 'refused' || seed.state === 'pending' ? null : seed.checkedAt;
          const issuedAt = new Date(Date.parse(seed.checkedAt ?? before(95000)) - 60_000);
          await onDrive(seed.driveCode, (c) =>
            c.query(
              'insert into public.application_file (candidate_id, upload_id, slot, object_key, content_type, size_bytes, sha256, config_version, state, refusal_code, issued_at, checked_at) values ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10, $11)',
              [
                ids[seed.candidate],
                upload,
                seed.slot,
                objectKey,
                seed.contentType,
                seed.size,
                createHash('sha256').update(bytes).digest('base64'),
                seed.state,
                seed.state === 'refused' ? 'type_mismatch' : null,
                issuedAt.toISOString(),
                checkedAt,
              ],
            ),
          );
        }
      } finally {
        store.close();
      }
      return checked;
    },
    async kpsi26Config(times) {
      const { content, hash } = await kpsi26Version(times);
      await guardOff(async (c) => {
        await c.query(
          'insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 1, $2, $3, $4)',
          [KPSI26, hash, content, `${KPSI26}.v1`],
        );
      });
      const now = new Date(await control.now());
      await asApp((db) => publishForTest(db, { driveCode: KPSI26, version: 1, now }));
    },
    async closedDrive(ids) {
      await guardOff(async (c) => {
        await c.query(
          "update public.drive_database set host = '127.0.0.1', port = $2, state = 'ready' where drive_code = $1",
          [CLOSED_DRIVE, CLOSED_PORT],
        );
      });
      await insertSummary([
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
    async long() {
      const [id] = await insertAccounts([LONG]);
      if (id === undefined) throw new Error('no account');
      await insertSummary([
        {
          driveCode: KPSI26,
          applicationId: 82,
          candidateId: id,
          applicationNo: 'KS26000082',
          state: 'submitted',
          paymentState: 'not_required',
          changedAt: before(300),
        },
      ]);
      return id;
    },
    auditInsert,
  };
}
