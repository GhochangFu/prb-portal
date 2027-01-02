// The services of the admin console tests (planner decision D14), in a process of their own: the
// setup project (services.setup.ts) starts this file with Node.js, and the teardown project
// (services.teardown.ts) stops it with SIGTERM. The process starts PostgreSQL of @prb/test-world
// in state A with the drives kpc26, kpsi26 and wbpc26 (ready), the registry rows wbps26 (creating)
// and wbx26 (failed), a Redis of its own, the admin group M (api/app) with the settings S7 and a
// clock that the tests can fix, the forwarder to M (the ADMIN_API_URL of the console server, with
// an optional fault) and the control server (control.ts is its client). When all services are
// ready, the process writes the state file (state.ts) with the URLs, STAFF_TOTP_KEY and the 2 log
// file paths (the values PRB_E2E_*). No value goes to a file of the repository.
// R1-29: the process also records the 4 drives of drives/ (version 1) and the versions 2
// (`corrigendum()`) and 3 (`thirdVersion()`) of kp_cons_2024 with the migration login, as the
// command `drive-config record` does, and M gets the fake port of the applications with `APPS`.
// Their registry rows have the state failed until a test calls drivesWorld() (world.ts). The control
// server does the store steps of the publish (the fake port is in this process).
// R1-108: the control server also runs the recorder 1 time with its own login, and makes a drive
// database with the command of the operator.
import { execFile } from 'node:child_process';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { createWriteStream } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { openDatabase, parseConnectionUrl, withAudit, type ActorRole } from '@prb/audit';
import {
  DEFAULT_DRIVES_ROOT,
  readDriveFiles,
  recordDriveConfig,
  type DriveFileSet,
} from '@prb/drive-config';
import {
  approveVersion,
  listVersions,
  planPublish,
  prepareVersion,
  publishFirst,
  type CentralTables,
  type Trx,
} from '@prb/drive-config/publish';
import { listPublicDrives, readConfigVersion } from '@prb/drive-config/read';
import { openRecorder, type RunResult } from '@prb/drive-config/recorder';
import {
  CODE,
  corrigendum,
  editedVersionFiles,
  fakeApplicationSource,
  recheckTestApplications,
  runRecheck,
  seatMatrixEdit,
  seatSingleObcEdit,
  thirdVersion,
  type JsonObject,
  type TreeDrive,
} from '@prb/drive-config/test-support';
import { startAuditWorld } from '@prb/test-world';
import { adminTestEnv, startObjectStore, startOwnRedis } from '@prb/testing';
import { createApp, loadApiConfig } from 'api/app';
import { applicationSourceModule } from 'api/application-source';
import type { Kysely } from 'kysely';
import {
  API_PORT,
  BASE_HIGHEST,
  CONFIG_DRIVES,
  CONTROL_PORT,
  E2E_ORIGIN,
  FILES_ORIGIN,
  FILES_PORT,
  TAP_PORT,
} from './ports.ts';
import { STATE_FILE, consoleLogFile, type ServicesState } from './state.ts';

const CENTRAL = 'prb_central';
// The drives of E of the test-case file.
const READY_DRIVES = ['kpc26', 'kpsi26', 'wbpc26'];
const UNREADY_DRIVES = [
  ['wbps26', 'creating'],
  ['wbx26', 'failed'],
] as const;
// The drives of state A of the test world that are not in E: state failed, so that the list of
// the ready drives is the list of E.
const OTHER_DRIVES = ['drive_a', 'drive_b'];
// The actor and the reason of each record of the services.
const RECORD_ACTOR = 'staff-0001';
const RECORD_REASON = 'R1-29 console e2e seed';
// The address of the actor context of a store step (the tests run on this computer).
const STEP_IP = '127.0.0.1';
// The command line tool of @prb/db (`create-drive`), which the build of the packages makes.
const DB_CLI = fileURLToPath(new URL('../../../../packages/db/dist/cli.js', import.meta.url));
// The code that only the technical team makes from files (the setting of the recorder).
const RESERVED_DRIVE_CODES = ['efr_rifleman_2027'];
const runFile = promisify(execFile);

type App = Awaited<ReturnType<typeof createApp>>;
// R1-45 (planner decision P10): the notifier of the staff runtime and 1 job that it gets.
type StaffNotifier = ReturnType<
  NonNullable<NonNullable<NonNullable<Parameters<typeof createApp>[1]>['staff']>['notifier']>
>;
type NotifyInput = Parameters<StaffNotifier['enqueue']>[0];
// The template of the code of the staff password reset.
const RESET_TEMPLATE = 'otp_staff_password_reset_email';

// A fault of the forwarder: it answers the next request with the method and the path (the path
// with or without the query) with the status and the body, and does not send it to M.
export interface Fault {
  method: string;
  path: string;
  status: number;
  body: string;
}

// R1-108: the result of 1 run of the recorder.
export interface RecorderRun {
  kind: RunResult['kind'];
  // Only when the kind is done.
  state?: string;
  code?: string | null;
}

// R1-108: a drive of the public list, with the names and the dates of its published version.
export interface PublicDriveAnswer {
  driveCode: string;
  version: number;
  names: { en: string; bn: string };
  opensAt: string;
  closesAt: string;
}

// The values that some operations add to the answer.
export interface ControlValues {
  code?: string;
  run?: RecorderRun;
  drives?: PublicDriveAnswer[];
}

// The operations of the control server (POST /control, JSON). Each answer has nowMs: the time of
// the clock of M.
export type ControlOp =
  | { op: 'now' }
  | { op: 'clock'; fixedMs: number | null }
  | { op: 'm-stop' }
  | { op: 'm-start'; env?: Record<string, string> }
  | { op: 'redis-stop' }
  | { op: 'redis-start' }
  | ({ op: 'fault' } & Fault)
  | { op: 'fault-clear' }
  // R1-29: 1 store step of the publish of a version, with the staff member as the actor (as the
  // write routes of M do). A refusal of the store is an error of the operation.
  | {
      op: 'drive-step';
      step: DriveStep;
      driveCode: string;
      version: number;
      actorId: string;
      actorRole: ActorRole;
    }
  // R1-29: records the next version of a drive: its v1 files with the edit of the name.
  | { op: 'drive-record'; driveCode: string; version: number; edit: EditName }
  // R1-29: the fake port gives 1 more application for the drive: a copy of A-0001 with the ID,
  // after the applications of the reset (a new marker of the re-check, TC-R1-29-86).
  | { op: 'app-add'; driveCode: string; applicationId: string }
  // R1-55: the fake port gives `count` copies of A-0001 for the drive, with the IDs B-00001 …
  // (5 digits), in place of the applications of the reset (`GX`: count 2500). reset gives back
  // the applications of the reset.
  | { op: 'app-copies'; driveCode: string; count: number }
  // R1-45: the answer also has `code`, the code of the last job of the reset template to the
  // e-mail (the recorder notifier of M). Only the test process gets the code.
  | { op: 'reset-code'; email: string }
  // R1-108: the recorder takes at most 1 request, with the login prb_recorder. The answer has `run`.
  | { op: 'recorder-run' }
  // R1-108: the operator step `create-drive <code>`. A drive that exists is an error.
  | { op: 'create-drive'; code: string }
  // R1-108: the drives of the public list. The answer has `drives`.
  | { op: 'public-drives' }
  // R1-173: the result tag of the virus scan of a file, as AWS writes it. The root login of the
  // store stays in this process.
  | { op: 'file-scan'; key: string; value: string }
  // The real clock, no fault, Redis running, M running with the default settings.
  | { op: 'reset' };

export type DriveStep = 'prepare' | 'approve' | 'publish';
// The edited versions that a test can record: K2F of the test-case file (the corrigendum v2 with
// the label of the field category, the edit window, and the e-Sahaj charge changed), and SM2 of
// R1-11 (version 1 with the posts and the seat matrix of SM1). R1-55: K2A, version 1 with the age
// band g_mf at maxYears 29 (the edit k2a of apps/api/test/drive-publish-recheck.test.ts): the
// re-check gives 2 not-eligible entries (A-0003, A-0005) and 0 fee entries. R1-89: SO2, version 1
// with the posts and the single-form seat matrix of SO1.
export type EditName = 'K2F' | 'SM2' | 'K2A' | 'SO2';

const EDITS: Record<EditName, (config: JsonObject) => void> = {
  K2F: (config) => {
    editOf(corrigendum())(config);
    const rules = config.rules as JsonObject;
    const fields = (rules.form as JsonObject).fields as JsonObject[];
    const category = fields.find((field) => field.id === 'category');
    if (category === undefined) throw new Error('no field category');
    category.label = { en: 'Social category', bn: 'সামাজিক শ্রেণি' };
    (config.editWindow as JsonObject).maxEdits = 2;
    (config.esahaj as JsonObject).chargePaise = 2500;
    // The loader needs the same charge in the e-Sahaj channel of each fee row.
    for (const row of (rules.fee as JsonObject).rows as JsonObject[]) {
      (row.channels as JsonObject).esahaj = 2500;
    }
  },
  SM2: seatMatrixEdit,
  K2A: (config) => {
    const age = (config.rules as JsonObject).age as JsonObject;
    const band = (age.bands as JsonObject[]).find((entry) => entry.id === 'g_mf');
    if (band === undefined) throw new Error('no age band g_mf');
    band.maxYears = 29;
  },
  SO2: seatSingleObcEdit,
};

function editOf(drive: TreeDrive): (config: JsonObject) => void {
  const { edit } = drive;
  if (edit === undefined) throw new Error('the test version has no edit');
  return edit;
}

// The files of a version at the start: v1 of drives/, or the version 2 or 3 of kp_cons_2024.
async function baseFiles(code: string, version: number): Promise<DriveFileSet> {
  if (version === 1) {
    const files = await readDriveFiles(
      join(DEFAULT_DRIVES_ROOT, code, 'v1.json'),
      DEFAULT_DRIVES_ROOT,
    );
    if (!files.ok) throw new Error(`no files for ${code}: ${files.code}`);
    return files.files;
  }
  const drive = version === 2 ? corrigendum() : thirdVersion();
  return editedVersionFiles({
    root: DEFAULT_DRIVES_ROOT,
    driveCode: code,
    version,
    edit: editOf(drive),
  });
}

function listen(server: ReturnType<typeof createServer>, port: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
}

function closeServer(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => {
      resolve();
    });
  });
}

// Sends the request to M as it is (the console server already sets X-Forwarded-For).
function pipeToM(req: IncomingMessage, res: ServerResponse): void {
  const upstream = request(
    {
      hostname: '127.0.0.1',
      port: API_PORT,
      method: req.method,
      path: req.url ?? '/',
      headers: req.headers,
    },
    (answer) => {
      answer.on('error', () => {
        res.destroy();
      });
      res.writeHead(answer.statusCode ?? 502, answer.statusMessage, answer.rawHeaders);
      answer.pipe(res);
    },
  );
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.on('error', () => {
    upstream.destroy();
  });
  res.on('error', () => {
    upstream.destroy();
  });
  req.pipe(upstream);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

// Starts each service. Each stop function goes into stops, the last started first.
async function start(
  dir: string,
  stops: (() => Promise<unknown>)[],
): Promise<Record<string, string>> {
  // allSettled: a container that started is stopped also when the other did not start.
  // R1-25: the store S (SeaweedFS) of the candidate files of the helpdesk.
  const [auditStart, redisStart, filesStart] = await Promise.allSettled([
    startAuditWorld(),
    startOwnRedis(),
    // A fixed port: the console server reads FILES_S3_PUBLIC_ENDPOINT (FILES_ORIGIN) at its start.
    startObjectStore({ hostPort: FILES_PORT }),
  ]);
  if (filesStart.status === 'fulfilled') stops.unshift(() => filesStart.value.stop());
  if (redisStart.status === 'fulfilled') stops.unshift(() => redisStart.value.stop());
  if (auditStart.status === 'fulfilled') stops.unshift(() => auditStart.value.stop());
  if (auditStart.status === 'rejected') throw auditStart.reason;
  if (redisStart.status === 'rejected') throw redisStart.reason;
  if (filesStart.status === 'rejected') throw filesStart.reason;
  const audit = auditStart.value;
  const redis = redisStart.value;
  const files = filesStart.value;
  // R1-131: the browser puts the official PDF to S from the page of the console.
  await files.allowOrigin(E2E_ORIGIN);
  // M reads the settings FILES_S3_* from process.env at the first use of the store.
  Object.assign(process.env, {
    // The store of the test has an http address: the loader needs NODE_ENV=test (R1-35).
    NODE_ENV: 'test',
    FILES_S3_BUCKET: files.filesBucket,
    FILES_S3_ENDPOINT: files.endpoint,
    FILES_S3_PUBLIC_ENDPOINT: FILES_ORIGIN,
    FILES_S3_REGION: files.region,
    FILES_S3_ACCESS_KEY_ID: files.filesKeys.accessKeyId,
    FILES_S3_SECRET_ACCESS_KEY: files.filesKeys.secretAccessKey,
    // R1-25: M opens the drive databases (the files of the helpdesk detail) with the login of this
    // setting, read from process.env at the first use (drive-connections.provider.ts).
    CENTRAL_DATABASE_URL: audit.adminGroupUrl,
  });
  await audit.stateA(...READY_DRIVES);
  // The registry of E. No row goes through a trigger (a test set-up, not a change of the portal).
  await audit.guardOff(CENTRAL, async (c) => {
    for (const [code, state] of UNREADY_DRIVES) {
      await c.query(
        'insert into public.drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5) on conflict (drive_code) do update set state = excluded.state',
        [code, audit.host, audit.port, `prb_drive_${code}`, state],
      );
    }
    await c.query(
      "update public.drive_database set state = 'failed' where drive_code = any($1::text[])",
      [OTHER_DRIVES],
    );
  });

  // R1-29: the record of version 1 makes the drive database and its registry row (ready). The
  // rows are then failed, so that the drive lists of the R1-24 tests do not change.
  const record = async (files: DriveFileSet): Promise<void> => {
    const result = await recordDriveConfig({
      files,
      actor: RECORD_ACTOR,
      reason: RECORD_REASON,
      url: audit.migratorUrl,
    });
    if (!result.ok) throw new Error(`record ${files.configPath}: ${result.code}`);
  };
  for (const code of CONFIG_DRIVES) await record(await baseFiles(code, 1));
  for (let version = 2; version <= BASE_HIGHEST; version += 1) {
    await record(await baseFiles(CODE, version));
  }
  await audit.guardOff(CENTRAL, (c) =>
    c.query(
      "update public.drive_database set state = 'failed' where drive_code = any($1::text[])",
      [CONFIG_DRIVES],
    ),
  );
  const store: Kysely<CentralTables> = openDatabase<CentralTables>(
    parseConnectionUrl(audit.adminGroupUrl),
    2,
  );
  stops.unshift(() => store.destroy());
  // The fake port of M: APPS for kp_cons_2024, no application for each other drive.
  const fake = fakeApplicationSource({ [CODE]: recheckTestApplications() });
  const resetFake = (): void => {
    fake.calls.length = 0;
    fake.failNext(0);
    fake.override(null);
    for (const code of CONFIG_DRIVES)
      fake.set(code, code === CODE ? recheckTestApplications() : []);
  };

  // S7: the staff settings with new keys at each run, and the origin of the tests.
  const staffEnv = adminTestEnv();
  const baseEnv: Record<string, string> = {
    ...staffEnv,
    NODE_ENV: 'test',
    API_GROUP: 'admin',
    PORT: String(API_PORT),
    TRUST_PROXY_HOPS: '1',
    CONSOLE_ORIGIN: E2E_ORIGIN,
    CENTRAL_DATABASE_URL: audit.adminGroupUrl,
    REDIS_URL: redis.url,
    LOG_LEVEL: 'info',
  };
  // R1-68: the drive connections of M (DriveConnectionsHolder of the hold module) read
  // CENTRAL_DATABASE_URL of the process environment, not of the settings of createApp.
  process.env.CENTRAL_DATABASE_URL = audit.adminGroupUrl;
  const apiLog = join(dir, 'api.log');
  await writeFile(apiLog, '');

  // The clock of M: the real clock, or a fixed time.
  let fixedMs: number | null = null;
  const now = (): Date => new Date(fixedMs ?? Date.now());

  // R1-45: the recorder of the jobs of M (no worker runs). Each job also goes to the queue.
  const jobs: NotifyInput[] = [];
  const recordJobs = (inner: StaffNotifier): StaffNotifier => ({
    enqueue(input) {
      jobs.push(input);
      return inner.enqueue(input);
    },
  });
  let answer: ControlValues = {};

  let m: App | undefined;
  let mOverrides: Record<string, string> = {};
  const startM = async (overrides: Record<string, string>): Promise<void> => {
    const app = await createApp(loadApiConfig({ ...baseEnv, ...overrides, NODE_ENV: 'test' }), {
      logStream: createWriteStream(apiLog, { flags: 'a' }),
      staff: { now, notifier: recordJobs },
      signals: false,
      modules: [applicationSourceModule(fake)],
    });
    await app.listen(API_PORT, '127.0.0.1');
    m = app;
    mOverrides = overrides;
  };
  const stopM = async (): Promise<void> => {
    const app = m;
    m = undefined;
    if (app !== undefined) await app.close();
  };
  await startM({});
  stops.unshift(stopM);

  let redisStopped = false;
  let fault: Fault | undefined;

  // 1 store step in withAudit with the staff member as the actor. A refusal throws.
  const step = async <T extends { ok: boolean }>(
    op: Extract<ControlOp, { op: 'drive-step' }>,
    action: string,
    fn: (trx: Trx) => Promise<T>,
  ): Promise<T> =>
    withAudit(
      store,
      {
        actorId: op.actorId,
        actorRole: op.actorRole,
        action,
        objectType: 'drive_config',
        objectId: `${op.driveCode}/${String(op.version)}`,
        ip: STEP_IP,
      },
      async (trx) => {
        const result = await fn(trx);
        if (!result.ok) throw new Error(`${action} refused: ${JSON.stringify(result)}`);
        return result;
      },
      { isolationLevel: 'read committed' },
    );

  // The steps of the publish, with the store functions that M uses.
  const driveStep = async (op: Extract<ControlOp, { op: 'drive-step' }>): Promise<void> => {
    const { driveCode, version, actorId } = op;
    if (op.step === 'prepare') {
      await step(op, 'drive_config.prepared', (trx) =>
        prepareVersion(trx, { driveCode, version, actorId, now: now() }),
      );
      return;
    }
    if (op.step === 'approve') {
      const listed = await listVersions(store, driveCode);
      if (!listed.ok) throw new Error(`versions of ${driveCode}: ${listed.code}`);
      const entry = listed.versions.find((one) => one.version === version);
      if (entry === undefined) throw new Error(`no version ${driveCode} ${String(version)}`);
      await step(op, 'drive_config.approved', (trx) =>
        approveVersion(trx, {
          driveCode,
          version,
          actorId,
          contentHash: entry.contentHash,
          now: now(),
        }),
      );
      return;
    }
    const plan = await planPublish(store, { driveCode, version });
    if (!plan.ok) throw new Error(`publish plan refused: ${plan.code}`);
    if (plan.kind === 'first') {
      await step(op, 'drive_config.published', (trx) =>
        publishFirst(trx, { driveCode, version, actorId, now: now() }),
      );
      return;
    }
    const made = await runRecheck(store, (fn) => step(op, 'drive_config.published', fn), fake, {
      driveCode,
      version,
      actorId,
      now: now(),
    });
    if (!made.ok) throw new Error(`re-check refused: ${made.code}`);
  };

  // R1-108: 1 run of the recorder. Its log lines go to the log of the services.
  const recorderRun = async (): Promise<RecorderRun> => {
    const recorder = await openRecorder(
      { databaseUrl: audit.recorderUrl, reservedDriveCodes: new Set(RESERVED_DRIVE_CODES) },
      {
        log: (line) => {
          process.stdout.write(`${JSON.stringify(line)}\n`);
        },
      },
    );
    try {
      const run = await recorder.runOnce();
      return run.kind === 'done'
        ? { kind: run.kind, state: run.state, code: run.code }
        : { kind: run.kind };
    } finally {
      await recorder.close();
    }
  };

  const publicDrives = async (): Promise<PublicDriveAnswer[]> => {
    const drives: PublicDriveAnswer[] = [];
    for (const { driveCode, version } of await listPublicDrives(store)) {
      const read = await readConfigVersion(store, driveCode, version);
      if (!read.ok) throw new Error(`read ${driveCode} ${String(version)}: ${read.code}`);
      const { names, opensAt, closesAt } = read.facts;
      drives.push({ driveCode, version, names, opensAt, closesAt });
    }
    return drives;
  };

  // The forwarder: ADMIN_API_URL of the console server.
  const tap = createServer((req, res) => {
    const url = req.url ?? '/';
    const current = fault;
    if (
      current !== undefined &&
      current.method === req.method &&
      (current.path === url || current.path === url.split('?')[0])
    ) {
      fault = undefined;
      req.resume();
      res.writeHead(current.status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(current.body);
      return;
    }
    pipeToM(req, res);
  });
  await listen(tap, TAP_PORT);
  stops.unshift(() => closeServer(tap));

  const handle = async (op: ControlOp): Promise<void> => {
    switch (op.op) {
      case 'now':
        return;
      case 'clock':
        fixedMs = op.fixedMs;
        return;
      case 'm-stop':
        await stopM();
        return;
      case 'm-start':
        await stopM();
        await startM(op.env ?? {});
        return;
      case 'file-scan':
        await files.tagObject(op.key, { GuardDutyMalwareScanStatus: op.value });
        return;
      case 'redis-stop':
        redisStopped = true;
        await redis.stopServer();
        return;
      case 'redis-start':
        await redis.startServer();
        redisStopped = false;
        return;
      case 'fault':
        fault = { method: op.method, path: op.path, status: op.status, body: op.body };
        return;
      case 'fault-clear':
        fault = undefined;
        return;
      case 'drive-step':
        await driveStep(op);
        return;
      case 'app-add': {
        const base = op.driveCode === CODE ? recheckTestApplications() : [];
        const [first] = recheckTestApplications();
        if (first === undefined) throw new Error('no test application');
        fake.set(op.driveCode, [...base, { ...first, applicationId: op.applicationId }]);
        return;
      }
      case 'app-copies': {
        const [first] = recheckTestApplications();
        if (first === undefined) throw new Error('no test application');
        fake.set(
          op.driveCode,
          Array.from({ length: op.count }, (_, index) => ({
            ...first,
            applicationId: `B-${String(index + 1).padStart(5, '0')}`,
          })),
        );
        return;
      }
      case 'drive-record':
        await record(
          editedVersionFiles({
            root: DEFAULT_DRIVES_ROOT,
            driveCode: op.driveCode,
            version: op.version,
            edit: EDITS[op.edit],
          }),
        );
        return;
      case 'reset-code': {
        const code = jobs
          .filter((job) => job.templateCode === RESET_TEMPLATE && job.recipient === op.email)
          .at(-1)?.variables.code;
        if (code === undefined) throw new Error('no reset job for the e-mail');
        answer = { code };
        return;
      }
      case 'recorder-run':
        answer = { run: await recorderRun() };
        return;
      case 'create-drive':
        await runFile(process.execPath, [DB_CLI, 'create-drive', op.code], {
          env: { NODE_ENV: 'test', MIGRATION_DATABASE_URL: audit.migratorUrl },
        });
        return;
      case 'public-drives':
        answer = { drives: await publicDrives() };
        return;
      case 'reset':
        jobs.length = 0;
        fixedMs = null;
        fault = undefined;
        resetFake();
        if (redisStopped) {
          await redis.startServer();
          redisStopped = false;
        }
        if (m === undefined || Object.keys(mOverrides).length > 0) {
          await stopM();
          await startM({});
        }
        return;
    }
  };

  // The control server: 1 operation at a time.
  let queue: Promise<unknown> = Promise.resolve();
  const control = createServer((req, res) => {
    const run = async (): Promise<void> => {
      try {
        if (req.method !== 'POST' || req.url !== '/control') {
          res.writeHead(404).end();
          return;
        }
        const op = JSON.parse(await readBody(req)) as ControlOp;
        answer = {};
        await handle(op);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ nowMs: now().getTime(), ...answer }));
      } catch (error) {
        res.writeHead(500, { 'content-type': 'text/plain' });
        res.end(error instanceof Error ? error.message : String(error));
      }
    };
    queue = queue.then(run, run);
  });
  await listen(control, CONTROL_PORT);
  stops.unshift(() => closeServer(control));

  const centralAdmin = new URL(audit.adminUrl);
  centralAdmin.pathname = `/${CENTRAL}`;
  return {
    PRB_E2E_ADMIN_URL: centralAdmin.toString(),
    PRB_E2E_APP_URL: audit.appUrl,
    PRB_E2E_REDIS_URL: redis.url,
    PRB_E2E_TOTP_KEY: staffEnv.STAFF_TOTP_KEY,
    // R1-25: the key ring of M, so that the helpdesk world stores the Aadhaar numbers that M reads.
    PRB_E2E_AADHAAR_KEYS: staffEnv.AADHAAR_ENC_KEYS,
    PRB_E2E_AADHAAR_ACTIVE_KEY_ID: staffEnv.AADHAAR_ENC_ACTIVE_KEY_ID,
    // R1-25 Task 12: the settings FILES_S3_* of M, so that the helpdesk world puts the objects of
    // the checked files into S, and TC-R1-25-58 looks for their values in the logs.
    PRB_E2E_FILES_BUCKET: files.filesBucket,
    PRB_E2E_FILES_ENDPOINT: files.endpoint,
    PRB_E2E_FILES_PUBLIC_ENDPOINT: FILES_ORIGIN,
    PRB_E2E_FILES_REGION: files.region,
    PRB_E2E_FILES_ACCESS_KEY_ID: files.filesKeys.accessKeyId,
    PRB_E2E_FILES_SECRET_ACCESS_KEY: files.filesKeys.secretAccessKey,
    PRB_E2E_CONTROL_URL: `http://127.0.0.1:${String(CONTROL_PORT)}/control`,
    PRB_E2E_API_LOG: apiLog,
    PRB_E2E_CONSOLE_LOG: consoleLogFile(),
  };
}

async function stopAll(stops: (() => Promise<unknown>)[]): Promise<void> {
  for (const stop of stops.splice(0)) {
    try {
      await stop();
    } catch (error) {
      process.stderr.write(`stop failed: ${String(error)}\n`);
    }
  }
}

async function main(): Promise<void> {
  const dir = process.argv[2];
  if (dir === undefined) throw new Error('usage: node services.ts <temporary directory>');
  const stops: (() => Promise<unknown>)[] = [];
  let stopping = false;
  const stop = (code: number): void => {
    if (stopping) return;
    stopping = true;
    void stopAll(stops)
      .then(() => rm(STATE_FILE, { force: true }))
      .finally(() => process.exit(code));
  };
  process.on('SIGTERM', () => {
    stop(0);
  });
  process.on('SIGINT', () => {
    stop(0);
  });
  try {
    const env = await start(dir, stops);
    const state: ServicesState = { pid: process.pid, dir, env };
    // Write, then rename: a reader never sees a part of the file. Only this user can read it.
    const part = `${STATE_FILE}.${String(process.pid)}`;
    await writeFile(part, JSON.stringify(state), { mode: 0o600 });
    await rename(part, STATE_FILE);
    process.stdout.write('services ready\n');
  } catch (error) {
    process.stderr.write(
      `start failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    stop(1);
  }
}

void main();
