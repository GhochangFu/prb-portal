// The world of the file tests of the candidate group (R1-15): the draft world of R1-14 with 1 S3
// store (SeaweedFS) for each test file. The world sets the settings FILES_S3_* in process.env (the
// file store holder of the API reads them at its first use, planner decision P8) and restores the
// old values after the file. Before each test it removes each application_file row of each drive
// database (as the superuser with no trigger, a test reset). After each test it starts the store
// again when a test stopped it, and it checks that no log line and no span of the test has a key,
// a link, a checksum or bytes of a file (TC-R1-15-17). The apps get the telemetry memory of the
// world. After each change of the service clock, log in again.
import {
  DeleteObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createFileStore, loadFilesConfig, type FileStore, type FilesConfig } from '@prb/files';
import { sniffType } from '@prb/files/pure';
import { sha } from '@prb/files/test-support';
import { createTelemetryMemory } from '@prb/telemetry';
import { MIGRATOR, driveDb, withLogin } from '@prb/test-world';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { Queue, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import type request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { FILE_STORE } from '../src/application/tokens.js';
import type { ApiApp, Row } from './account-world.js';
import {
  APP,
  call,
  driveDatabases,
  readDraft,
  seedVersion,
  testDrive,
  useDraftWorld,
} from './draft-world.js';
import type { ProfileWorld } from './profile-world.js';
import { spanText } from './telemetry/hit.js';

export {
  EDU_B,
  EDU_W,
  P1,
  P4,
  P7,
  SVC_N,
  T1,
  cand,
  driveChanges,
  driveEvents,
  draftRow,
  expectNothingWritten,
  readDraft,
  saveSection,
  setClock,
  start,
  testDrive,
  withDraft,
} from './draft-world.js';

// The route of the upload links of a drive.
export function FILES(code: string): string {
  return `${APP(code)}/files`;
}

// SVC-MSP of the test-case file.
export const SVC_MSP = {
  service_group: 'N',
  nco: false,
  msp: true,
  msp_from: '2021-06-01',
  msp_to: '2023-06-01',
};

// The upload link of an answer (UL).
export interface UploadLink {
  uploadId: string;
  slot: string;
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

type JsonObject = Record<string, unknown>;

// The uploads of t_upload_2024 (version 1). Version 2 has photo.maxKb 60.
function uploadsOf(photoMaxKb: number): JsonObject {
  return {
    photo: {
      contentTypes: ['image/jpeg'],
      minKb: 10,
      maxKb: photoMaxKb,
      widthPx: 138,
      heightPx: 177,
    },
    signature: { contentTypes: ['image/jpeg'], minKb: 10, maxKb: 30, widthPx: 350, heightPx: 90 },
    documents: { contentTypes: ['application/pdf'], minKb: 100, maxKb: 300 },
  };
}

// The 4 documents of t_docs_2024.
const DOCUMENTS = [
  { id: 'madhyamik_admit', label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' } },
  {
    id: 'caste_cert',
    label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
    requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
  },
  {
    id: 'msp_cert',
    label: { en: 'MSP certificate', bn: 'এমএসপি শংসাপত্র' },
    requiredIf: { op: 'is_true', field: 'msp' },
  },
  {
    id: 'exsm_cert',
    label: {
      en: 'Ex-serviceman discharge certificate',
      bn: 'প্রাক্তন সেনাকর্মীর ডিসচার্জ শংসাপত্র',
    },
    requiredIf: { op: 'eq', field: 'service_group', value: 'E' },
    contentTypes: ['application/pdf', 'image/jpeg'],
    minKb: 50,
    maxKb: 500,
  },
];

// The edits of the synthetic drives of the test-case file (a copy of wbp_cons_2024 v1).
export const FILE_DRIVES = {
  t_upload_2024: (config: JsonObject) => {
    config.uploads = uploadsOf(50);
  },
  t_sign_old_2024: (config: JsonObject) => {
    const uploads = uploadsOf(50);
    uploads.signature = {
      contentTypes: ['image/jpeg'],
      minKb: 5,
      maxKb: 20,
      widthPx: 350,
      heightPx: 63,
    };
    config.uploads = uploads;
  },
  t_docs_2024: (config: JsonObject) => {
    (config.rules as JsonObject).documents = JSON.parse(JSON.stringify(DOCUMENTS)) as unknown;
  },
} as const;

export type FileDrive = keyof typeof FILE_DRIVES;

// A synthetic drive of the test-case file, recorded as version 1 (state ready).
export function fileDrive(w: ProfileWorld, code: FileDrive): Promise<void> {
  return testDrive(w, code, FILE_DRIVES[code]);
}

// Version 2 of t_upload_2024 (photo maxKb 60), recorded and published as the current version.
export function uploadVersion2(w: ProfileWorld): Promise<void> {
  return seedVersion(w, {
    code: 't_upload_2024',
    version: 2,
    edit: (config) => {
      config.uploads = uploadsOf(60);
    },
  });
}

// The state of the test file: the store, its root client, and the values of the running test.
let objects: StartedObjectStore | undefined;
let root: S3Client | undefined;
let stopped = false;
let running: ProfileWorld | undefined;
// The apps of the running test (their log lines), and the checksums and files that the test sent.
const apps: ApiApp[] = [];
const sentShas = new Set<string>();
const sentFiles: Uint8Array[] = [];

function store(): StartedObjectStore {
  if (objects === undefined) throw new Error('the files world did not start');
  return objects;
}

function worldNow(): ProfileWorld {
  if (running === undefined) throw new Error('the files world runs only in a test');
  return running;
}

// The S3 store of the test file.
export function objectStore(): StartedObjectStore {
  return store();
}

// The settings of the file store of the API.
function filesEnv(s: StartedObjectStore): Record<string, string> {
  return {
    FILES_S3_BUCKET: s.filesBucket,
    // The default is 60 (R1-167); the tests of the limit use fewer links.
    UPLOAD_LINKS_PER_HOUR: '20',
    FILES_S3_ENDPOINT: s.endpoint,
    FILES_S3_PUBLIC_ENDPOINT: s.endpoint,
    FILES_S3_REGION: s.region,
    FILES_S3_ACCESS_KEY_ID: s.filesKeys.accessKeyId,
    FILES_S3_SECRET_ACCESS_KEY: s.filesKeys.secretAccessKey,
  };
}

// The settings FILES_S3_* of the store of the world (for the environment of a worker).
export function filesSettings(): Record<string, string> {
  return filesEnv(store());
}

// The settings of the world as a FilesConfig. The store of the test has an http address (R1-35).
export function filesConfig(): FilesConfig {
  return loadFilesConfig({ ...filesEnv(store()), NODE_ENV: 'test' });
}

// The content type of a test file: the type of its bytes.
function typeOf(file: Uint8Array): string {
  const type = sniffType(file);
  return type === 'unknown' ? 'application/octet-stream' : type;
}

// POST FILES(code) with a body of the test (TC-R1-15-09 to -12).
export function requestLink(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  body: unknown,
  headers?: Record<string, string>,
): Promise<request.Response> {
  if (typeof body === 'object' && body !== null && 'sha256' in body) {
    const value = body.sha256;
    if (typeof value === 'string' && value.length > 0) sentShas.add(value);
  }
  return call(c, 'post', FILES(code), {
    ...(cookie === undefined ? {} : { cookie }),
    body,
    ...(headers === undefined ? {} : { headers }),
  });
}

// LINK(P, d, slot, f) of the test-case file.
export function link(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  slot: string,
  file: Uint8Array,
  headers?: Record<string, string>,
): Promise<request.Response> {
  sentFiles.push(file);
  const body = { slot, contentType: typeOf(file), sizeBytes: file.length, sha256: sha(file) };
  return requestLink(c, cookie, code, body, headers);
}

// The link of a 201 answer.
export function linkOf(res: request.Response): UploadLink {
  expect(res.status, res.text).toBe(201);
  return res.body as UploadLink;
}

// PUTF(L, f): an HTTP PUT of the bytes to L.url with L.headers (a header here replaces one of L).
export function putFile(
  L: UploadLink,
  bytes: Uint8Array,
  headers?: Record<string, string>,
): Promise<Response> {
  sentFiles.push(bytes);
  return fetch(L.url, { method: 'PUT', body: bytes, headers: { ...L.headers, ...headers } });
}

// CONF(P, d, id, v).
export function confirm(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  uploadId: string,
  version: unknown,
): Promise<request.Response> {
  return call(c, 'post', `${FILES(code)}/${uploadId}/confirm`, {
    ...(cookie === undefined ? {} : { cookie }),
    body: { version },
  });
}

// UP(P, d, slot, f): LINK, PUTF, then CONF with the current draft version. The answer of CONF.
export async function up(
  c: ApiApp,
  cookie: string,
  code: string,
  slot: string,
  file: Uint8Array,
): Promise<request.Response> {
  const L = linkOf(await link(c, cookie, code, slot, file));
  const put = await putFile(L, file);
  expect(put.status).toBe(200);
  const draft = await readDraft(c, cookie, code);
  expect(draft.status, draft.text).toBe(200);
  return confirm(c, cookie, code, L.uploadId, (draft.body as { version: number }).version);
}

// GET FILES(code)/<slot>/link.
export function readLink(
  c: ApiApp,
  cookie: string | undefined,
  code: string,
  slot: string,
): Promise<request.Response> {
  return call(c, 'get', `${FILES(code)}/${slot}/link`, cookie === undefined ? {} : { cookie });
}

function rootClient(): S3Client {
  if (root === undefined) throw new Error('the files world did not start');
  return root;
}

// ROOTPUT(key, bytes): the bytes at the key with the root keys of the store.
export async function rootPut(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
  sentFiles.push(bytes);
  await rootClient().send(
    new PutObjectCommand({
      Bucket: store().filesBucket,
      Key: key,
      Body: bytes,
      ContentType: contentType,
    }),
  );
}

// The store has an object at the key (HeadObject with the root keys).
// The key and the ETag (a digest of the bytes) of each object of the files bucket.
export async function objectList(): Promise<string[]> {
  const listed = await rootClient().send(new ListObjectsV2Command({ Bucket: store().filesBucket }));
  if (listed.IsTruncated === true) throw new Error('more than 1 page of objects');
  return (listed.Contents ?? []).map(({ Key, ETag }) => `${Key ?? ''} ${ETag ?? ''}`).sort();
}

export async function objectExists(key: string): Promise<boolean> {
  try {
    await rootClient().send(new HeadObjectCommand({ Bucket: store().filesBucket, Key: key }));
    return true;
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return false;
    throw error;
  }
}

// The application_file rows of an account in a drive database, as prb_migrator, ordered by id.
export function fileRows(code: string, accountId: string): Promise<Row[]> {
  return withLogin(worldNow().pg, MIGRATOR, driveDb(code), async (c) => {
    const result = await c.query<Row>(
      'select * from application_file where candidate_id = $1 order by id',
      [accountId],
    );
    return result.rows;
  });
}

// The jobs of the queue file-print with the prefix of the world.
export async function printJobs(): Promise<Job[]> {
  const w = worldNow();
  const connection = new Redis(w.rq.url, { maxRetriesPerRequest: null });
  const queue = new Queue('file-print', { connection, prefix: w.queuePrefix });
  try {
    return await queue.getJobs();
  } finally {
    await queue.close();
    connection.disconnect();
  }
}

interface StoreHolder {
  use(value: { store: FileStore; config: FilesConfig }): void;
}

// Gives the app a file store whose signing clock is the time `now` (planner decision P8).
export function setSigningClock(c: ApiApp, now: Date): void {
  const holder = c.app.get<StoreHolder>(FILE_STORE, { strict: false });
  const config = filesConfig();
  holder.use({ store: createFileStore(config, { now: () => now }), config });
}

// Gives the app the file store of the settings of the world, changed by wrap (for example, a
// store that counts or holds the calls of a confirm).
export function wrapStore(c: ApiApp, wrap: (store: FileStore) => FileStore): void {
  const holder = c.app.get<StoreHolder>(FILE_STORE, { strict: false });
  const config = filesConfig();
  holder.use({ store: wrap(createFileStore(config)), config });
}

// docker stop of the store (the data stays). The world starts it again after the test.
export async function stopStore(): Promise<void> {
  stopped = true;
  await store().stopServer();
}

// docker start of the store. startServer waits only for an answer of the store; just after a
// restart the store can still answer a write with 500. So this waits until a PUT of a probe
// object succeeds (R1-17 item gate R5): a later test that uploads does not depend on the order.
export async function startStore(): Promise<void> {
  const s = store();
  await s.startServer();
  const client = new S3Client({
    endpoint: s.endpoint,
    region: s.region,
    credentials: s.rootKeys,
    forcePathStyle: true,
  });
  try {
    const deadline = Date.now() + 60_000;
    for (;;) {
      const written = await client
        .send(new PutObjectCommand({ Bucket: s.filesBucket, Key: 'probe/ready', Body: 'ready' }))
        .then(
          () => true,
          () => false,
        );
      if (written) break;
      if (Date.now() > deadline) throw new Error('the store accepts no write after a restart');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await client.send(new DeleteObjectCommand({ Bucket: s.filesBucket, Key: 'probe/ready' }));
  } finally {
    client.destroy();
  }
  stopped = false;
}

// The texts that a log line or a span must not have (TC-R1-15-17): the form of a key (the path of
// a route, for example /application/files/<id>/confirm, is not a key), a part of a signed link,
// the host of the store with a path, a checksum of the test, or 16 bytes of a test file.
export function expectNoFileSecret(lines: readonly string[], spans: readonly string[]): void {
  const host = new URL(store().endpoint).host;
  const patterns: [string, RegExp][] = [
    ['a key', /(?<!application\/(?:edit\/)?)files\//],
    ['a print key', /print\//],
    ['a part of a link', /X-Amz-/i],
    ['the store with a path', new RegExp(`${host.replace(/[.]/g, '\\.')}/`)],
  ];
  const secrets: string[] = [...sentShas];
  for (const file of sentFiles) {
    for (const at of [0, Math.floor(file.length / 2), Math.max(0, file.length - 16)]) {
      const part = Buffer.from(file.subarray(at, at + 16));
      if (part.length < 16) continue;
      secrets.push(part.toString('base64'), part.toString('hex'));
    }
  }
  const texts: [string, string][] = [
    ...lines.map((line, i): [string, string] => [`log line ${String(i)}`, line]),
    ...spans.map((span, i): [string, string] => [`span ${String(i)}`, span]),
  ];
  for (const [where, text] of texts) {
    for (const [name, pattern] of patterns) {
      expect(pattern.test(text), `${where} has ${name}`).toBe(false);
    }
    secrets.forEach((secret, index) => {
      expect(text.includes(secret), `${where} has the secret ${String(index)}`).toBe(false);
    });
  }
}

// The memory of the spans of the apps of the test file.
const memory = createTelemetryMemory();

// The log lines of the apps of the running test, and the text of each span of the test file.
export function logTexts(): { lines: string[]; spans: string[] } {
  return { lines: apps.flatMap((app) => app.logs.lines), spans: memory.spans.map(spanText) };
}

/** The text without the route name `earlier-documents/` (R1-172): the line of the start that names
 *  the route is not the key `documents/…` of a file. */
export function withoutRouteName(text: string): string {
  return text.replaceAll('/application/earlier-documents/', '/application/');
}

// Registers the hooks of the test file (see useDraftWorld).
export function useFilesWorld(options: { queueRedis?: 'own' | 'same' } = {}): () => ProfileWorld {
  const saved: Record<string, string | undefined> = {};
  const world = useDraftWorld({ telemetry: { memory }, ...options });

  beforeAll(async () => {
    objects = await startObjectStore();
    const s = objects;
    root = new S3Client({
      endpoint: s.endpoint,
      region: s.region,
      credentials: s.rootKeys,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    for (const [name, value] of Object.entries(filesEnv(s))) {
      saved[name] = process.env[name];
      process.env[name] = value;
    }
  }, 180_000);

  afterAll(async () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    }
    root?.destroy();
    await objects?.stop();
    objects = undefined;
    root = undefined;
  });

  beforeEach(async () => {
    const w = world();
    running = w;
    apps.length = 0;
    sentShas.clear();
    sentFiles.length = 0;
    // The apps of the test: their log lines go to the check after the test.
    const make = w.c.bind(w);
    w.c = async (options) => {
      const app = await make(options);
      apps.push(app);
      return app;
    };
    for (const database of await driveDatabases(w)) {
      await w.pg.guardOff(database, async (c) => {
        await c.query('delete from public.application_file');
      });
    }
  });

  afterEach(async () => {
    if (stopped) await startStore();
    const { lines, spans } = logTexts();
    expectNoFileSecret(lines, spans);
    running = undefined;
  });

  return world;
}
