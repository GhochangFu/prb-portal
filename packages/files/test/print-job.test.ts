// The print copy job and the sweep on their own (R1-15, Task 11): a real PostgreSQL (drive_a,
// all migrations), a real S3 store and the job functions with no queue. apps/worker/test runs the
// same code through Redis and the worker.
import { openAuditDatabases, type AuditLogger } from '@prb/audit';
import { startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadFilesConfig, type FilesConfig } from '../src/config.js';
import { readJpegSize } from '../src/jpeg-size.js';
import { newObjectKey } from '../src/keys.js';
import { createFileStore, type FileStore } from '../src/store.js';
import {
  PERMANENT_PRINT_ERRORS,
  PrintJobError,
  isPermanentPrintError,
  parsePrintJobData,
  runPrintCopy,
  runPrintSweep,
} from '../src/jobs/index.js';
import { J, PNG, sha } from '../src/test-support/index.js';

const DRIVE = 'drive_a';
const DATABASE = 'prb_drive_drive_a';

let world: AuditWorld;
let objects: StartedObjectStore;
let config: FilesConfig;
let store: FileStore;
let root: FileStore;
let baseline = '0';

beforeAll(async () => {
  [world, objects] = await Promise.all([startAuditWorld(), startObjectStore()]);
  await world.stateA();
  config = loadFilesConfig({
    NODE_ENV: 'test',
    FILES_S3_BUCKET: objects.filesBucket,
    FILES_S3_ENDPOINT: objects.endpoint,
    FILES_S3_PUBLIC_ENDPOINT: objects.endpoint,
    FILES_S3_REGION: objects.region,
    FILES_S3_ACCESS_KEY_ID: objects.filesKeys.accessKeyId,
    FILES_S3_SECRET_ACCESS_KEY: objects.filesKeys.secretAccessKey,
  });
  store = createFileStore(config, { requestTimeoutMs: 5000, maxAttempts: 1 });
  root = createFileStore({ ...config, s3: { ...config.s3, ...objects.rootKeys } });
});

afterAll(async () => {
  store.close();
  root.close();
  await world.stop();
  await objects.stop();
});

beforeEach(async () => {
  await world.guardOff(DATABASE, (c) => c.query('delete from application_file'));
  baseline = await withAdmin(world, DATABASE, async (c) => {
    const r = await c.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from audit_event',
    );
    return r.rows[0]?.id ?? '0';
  });
});

interface Lines {
  info: Record<string, unknown>[];
  error: Record<string, unknown>[];
  logger: AuditLogger;
}

function lines(): Lines {
  const l: Lines = {
    info: [],
    error: [],
    logger: {
      info: (fields) => void l.info.push(fields as Record<string, unknown>),
      error: (fields) => void l.error.push(fields as Record<string, unknown>),
    },
  };
  return l;
}

let counter = 0;

async function insertRow(
  slot: string,
  bytes: Uint8Array,
  options: { state?: string; printState?: string; put?: boolean } = {},
): Promise<string> {
  counter += 1;
  const key = newObjectKey(DRIVE);
  if (options.put !== false) await root.put(key, bytes, 'image/jpeg');
  const printState = options.printState ?? 'none';
  const printKey = printState === 'made' ? `print/${DRIVE}/${key.slice(-26)}` : null;
  const result = await world.guardOff(DATABASE, (c) =>
    c.query<{ id: string }>(
      'insert into application_file (candidate_id, upload_id, slot, object_key, content_type, size_bytes, sha256, config_version, state, issued_at, checked_at, print_key, print_size_bytes, print_sha256, print_state) values ($1, $2, $3, $4, $5, $6, $7, 1, $8, now(), now(), $9, $10, $11, $12) returning id::text as id',
      [
        `cand-${String(counter)}`,
        key.slice(-26),
        slot,
        key,
        slot.startsWith('document') ? 'application/pdf' : 'image/jpeg',
        bytes.length,
        sha(bytes),
        options.state ?? 'checked',
        printKey,
        printKey === null ? null : 10,
        printKey === null ? null : sha(bytes),
        printState,
      ],
    ),
  );
  return result.rows[0]?.id ?? '';
}

async function stateOf(id: string): Promise<{ print_state: string; print_key: string | null }> {
  return withAdmin(world, DATABASE, async (c) => {
    const r = await c.query<{ print_state: string; print_key: string | null }>(
      'select print_state, print_key from application_file where id = $1::bigint',
      [id],
    );
    return r.rows[0] ?? { print_state: '', print_key: null };
  });
}

async function actions(): Promise<string[]> {
  return withAdmin(world, DATABASE, async (c) => {
    const r = await c.query<{ action: string }>(
      "select action from audit_event where id > $1::bigint and action like 'application.file_print%' order by id",
      [baseline],
    );
    return r.rows.map((x) => x.action);
  });
}

async function lastCode(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error instanceof PrintJobError ? error.code : error;
  }
  return undefined;
}

function deps(l: Lines, s: FileStore = store) {
  return { centralDatabaseUrl: world.appUrl, store: s, logger: l.logger };
}

const RUN = { jobId: 'job-1', lastAttempt: false };

// A store whose read fails with an error that is not a store error.
function odd(): FileStore {
  return { ...store, read: () => Promise.reject(new Error('odd failure')) };
}

describe('parsePrintJobData', () => {
  it('accepts exactly a drive code and a text of digits', () => {
    expect(parsePrintJobData({ driveCode: DRIVE, fileId: '12' })).toEqual({
      driveCode: DRIVE,
      fileId: '12',
    });
    for (const bad of [
      null,
      [],
      {},
      { driveCode: DRIVE, fileId: 12 },
      { driveCode: DRIVE, fileId: '' },
      { driveCode: DRIVE, fileId: '1'.repeat(20) },
      { driveCode: 'Bad', fileId: '1' },
      { driveCode: DRIVE, fileId: '1', extra: 1 },
    ]) {
      expect(() => parsePrintJobData(bad)).toThrow(PrintJobError);
    }
  });
});

describe('runPrintCopy', () => {
  it('makes a copy, and a second run says exists', async () => {
    const id = await insertRow('photo', J(138, 177, 51200));
    const l = lines();
    expect(await runPrintCopy(deps(l), { driveCode: DRIVE, fileId: id }, RUN)).toBe('made');
    expect(await runPrintCopy(deps(l), { driveCode: DRIVE, fileId: id }, RUN)).toBe('exists');
    expect((await stateOf(id)).print_state).toBe('made');
    expect(await actions()).toEqual(['application.file_print_copy_made']);
  });

  it('skips a missing row, a document row and a row with a print state', async () => {
    const l = lines();
    expect(await runPrintCopy(deps(l), { driveCode: DRIVE, fileId: '999999' }, RUN)).toBe(
      'skipped',
    );
    const doc = await insertRow('document.msp_cert', J(10, 10, 1000));
    expect(await runPrintCopy(deps(l), { driveCode: DRIVE, fileId: doc }, RUN)).toBe('skipped');
    const failed = await insertRow('photo', J(138, 177, 51200), { printState: 'failed' });
    expect(await runPrintCopy(deps(l), { driveCode: DRIVE, fileId: failed }, RUN)).toBe('skipped');
    expect(l.info.map((x) => x.reason)).toEqual(['not_found', 'not_image', 'failed']);
    expect(await actions()).toEqual([]);
  });

  it('gives drive_not_ready for an unknown drive and bad_job_data for bad data', async () => {
    const l = lines();
    expect(await lastCode(runPrintCopy(deps(l), { driveCode: 'no_drive', fileId: '1' }, RUN))).toBe(
      'drive_not_ready',
    );
    expect(await lastCode(runPrintCopy(deps(l), { driveCode: DRIVE, fileId: 'x' }, RUN))).toBe(
      'bad_job_data',
    );
  });

  it('fails with file_missing and unreadable on the last attempt', async () => {
    const l = lines();
    const last = { jobId: 'job-2', lastAttempt: true };
    const missing = await insertRow('photo', J(138, 177, 51200), { put: false });
    expect(await lastCode(runPrintCopy(deps(l), { driveCode: DRIVE, fileId: missing }, last))).toBe(
      'file_missing',
    );
    const png = await insertRow('photo', PNG(138, 177, 20000));
    expect(await lastCode(runPrintCopy(deps(l), { driveCode: DRIVE, fileId: png }, last))).toBe(
      'unreadable',
    );
    for (const id of [missing, png]) expect((await stateOf(id)).print_state).toBe('failed');
    expect(l.error.map((x) => x.code)).toEqual(['file_missing', 'unreadable']);
  });

  it('owner fix 2e: an error that a retry cannot fix marks the row failed on the first attempt', async () => {
    expect([...PERMANENT_PRINT_ERRORS].sort()).toEqual([
      'checksum_mismatch',
      'file_missing',
      'print_too_large',
      'unreadable',
    ]);
    for (const code of PERMANENT_PRINT_ERRORS) {
      expect(isPermanentPrintError(new PrintJobError(code))).toBe(true);
    }
    for (const code of ['storage_unavailable', 'drive_not_ready', 'internal_error'] as const) {
      expect(isPermanentPrintError(new PrintJobError(code))).toBe(false);
    }
    expect(isPermanentPrintError(new Error('unreadable'))).toBe(false);
    const l = lines();
    const missing = await insertRow('photo', J(138, 177, 51200), { put: false });
    expect(await lastCode(runPrintCopy(deps(l), { driveCode: DRIVE, fileId: missing }, RUN))).toBe(
      'file_missing',
    );
    const png = await insertRow('photo', PNG(138, 177, 20000));
    expect(await lastCode(runPrintCopy(deps(l), { driveCode: DRIVE, fileId: png }, RUN))).toBe(
      'unreadable',
    );
    for (const id of [missing, png]) expect((await stateOf(id)).print_state).toBe('failed');
    expect(l.error.map((x) => x.code)).toEqual(['file_missing', 'unreadable']);
    // An error that a retry can fix, not on the last attempt: the row stays none.
    const again = await insertRow('photo', J(138, 177, 51200));
    await lastCode(runPrintCopy(deps(l, odd()), { driveCode: DRIVE, fileId: again }, RUN));
    expect((await stateOf(again)).print_state).toBe('none');
  });

  it('gate B: a 1500 px photo gets a copy of the print size, not print_too_large', async () => {
    const l = lines();
    const large = await insertRow('photo', J(1500, 1500, 200000));
    const last = { jobId: 'job-3', lastAttempt: true };
    expect(await runPrintCopy(deps(l), { driveCode: DRIVE, fileId: large }, last)).toBe('made');
    const row = await stateOf(large);
    expect(row.print_state).toBe('made');
    const copy = await root.read(row.print_key ?? '', 25600);
    expect(copy === undefined ? undefined : readJpegSize(copy)).toEqual({
      ok: true,
      widthPx: 138,
      heightPx: 177,
    });
  });

  it('writes no failed row when the row is gone before the mark', async () => {
    const l = lines();
    const id = await insertRow('photo', J(138, 177, 51200), { put: false });
    const gone: FileStore = {
      ...store,
      read: async () => {
        await world.guardOff(DATABASE, (c) => c.query('delete from application_file'));
        return undefined;
      },
    };
    const code = await lastCode(
      runPrintCopy(
        deps(l, gone),
        { driveCode: DRIVE, fileId: id },
        { jobId: 'j', lastAttempt: true },
      ),
    );
    expect(code).toBe('file_missing');
    expect(await actions()).toEqual([]);
  });

  it('gate A2: an unexpected error on the last attempt marks the row failed', async () => {
    const l = lines();
    const id = await insertRow('photo', J(138, 177, 51200));
    const error = await lastCode(
      runPrintCopy(
        deps(l, odd()),
        { driveCode: DRIVE, fileId: id },
        { jobId: 'j', lastAttempt: true },
      ),
    );
    expect(error).toBeInstanceOf(Error);
    expect((await stateOf(id)).print_state).toBe('failed');
    expect(await actions()).toEqual(['application.file_print_copy_failed']);
    expect(l.error).toEqual([
      expect.objectContaining({ event: 'print_copy_failed', code: 'internal_error' }),
    ]);
    expect(JSON.stringify(l.error)).not.toContain('odd failure');
  });

  it('gate A2: a database error on the last attempt marks the row failed', async () => {
    const l = lines();
    const id = await insertRow('photo', J(138, 177, 51200));
    const other = await insertRow('photo', J(138, 177, 51200), { printState: 'made' });
    // The other row takes the new print key first: the update of the row breaks the unique key.
    const taken: FileStore = {
      ...store,
      put: async (key, body, type) => {
        await store.put(key, body, type);
        await world.guardOff(DATABASE, (c) =>
          c.query('update application_file set print_key = $2 where id = $1::bigint', [other, key]),
        );
      },
    };
    const error = await lastCode(
      runPrintCopy(
        deps(l, taken),
        { driveCode: DRIVE, fileId: id },
        { jobId: 'j', lastAttempt: true },
      ),
    );
    expect(error).not.toBeInstanceOf(PrintJobError);
    expect((await stateOf(id)).print_state).toBe('failed');
    expect(await actions()).toEqual(['application.file_print_copy_failed']);
    expect(l.error.map((x) => x.code)).toEqual(['internal_error']);
    // Not the last attempt: the row stays.
    const again = await insertRow('photo', J(138, 177, 51200));
    await lastCode(runPrintCopy(deps(l, odd()), { driveCode: DRIVE, fileId: again }, RUN));
    expect((await stateOf(again)).print_state).toBe('none');
  });

  it('gives storage_unavailable for a store error', async () => {
    const id = await insertRow('photo', J(138, 177, 51200));
    const broken = createFileStore(
      { ...config, s3: { ...config.s3, endpoint: 'http://127.0.0.1:9' } },
      { connectionTimeoutMs: 500, requestTimeoutMs: 500, maxAttempts: 1 },
    );
    const code = await lastCode(
      runPrintCopy(deps(lines(), broken), { driveCode: DRIVE, fileId: id }, RUN),
    );
    broken.close();
    expect(code).toBe('storage_unavailable');
  });

  it('a file replaced while the copy is made gets no print key', async () => {
    const id = await insertRow('photo', J(138, 177, 51200));
    const racing: FileStore = {
      ...store,
      put: async (key, body, type) => {
        await store.put(key, body, type);
        await world.guardOff(DATABASE, (c) =>
          c.query("update application_file set state = 'replaced' where id = $1::bigint", [id]),
        );
      },
    };
    const l = lines();
    expect(await runPrintCopy(deps(l, racing), { driveCode: DRIVE, fileId: id }, RUN)).toBe(
      'skipped',
    );
    expect(await stateOf(id)).toEqual({ print_state: 'skipped', print_key: null });
    expect(await actions()).toEqual(['application.file_print_copy_skipped']);
    expect(l.info.at(-1)).toMatchObject({ event: 'print_copy_skipped', reason: 'replaced' });
  });

  it('another job that made the copy while this one works gives exists', async () => {
    const id = await insertRow('photo', J(138, 177, 51200));
    const racing: FileStore = {
      ...store,
      put: async (key, body, type) => {
        await store.put(key, body, type);
        await world.guardOff(DATABASE, (c) =>
          c.query(
            "update application_file set print_key = $2, print_size_bytes = 5, print_sha256 = $3, print_state = 'made' where id = $1::bigint",
            [id, `print/${DRIVE}/${'a'.repeat(26)}`, sha(new Uint8Array(1))],
          ),
        );
      },
    };
    const l = lines();
    expect(await runPrintCopy(deps(l, racing), { driveCode: DRIVE, fileId: id }, RUN)).toBe(
      'exists',
    );
    expect(await actions()).toEqual([]);
    expect(l.info.at(-1)).toMatchObject({ event: 'print_copy_exists' });
  });
});

describe('runPrintSweep', () => {
  it('adds a job for each checked photo and signature with no copy', async () => {
    const photo = await insertRow('photo', J(138, 177, 51200));
    const signature = await insertRow('signature', J(350, 90, 30720));
    await insertRow('document.msp_cert', J(10, 10, 1000));
    await insertRow('photo', J(138, 177, 51200), { printState: 'made' });
    const added: { driveCode: string; fileId: string }[] = [];
    const l = lines();
    const result = await runPrintSweep(
      { centralDatabaseUrl: world.appUrl, logger: l.logger },
      (data) => {
        added.push(data);
        return Promise.resolve(true);
      },
    );
    expect(result).toEqual({ queued: 2 });
    expect(added).toEqual([
      { driveCode: DRIVE, fileId: photo },
      { driveCode: DRIVE, fileId: signature },
    ]);
  });

  it('gate A2: the sweep counts only the jobs that the add puts in the queue', async () => {
    const photo = await insertRow('photo', J(138, 177, 51200));
    await insertRow('signature', J(350, 90, 30720));
    const l = lines();
    // The queue has the job of the photo already (waiting or active): the add does not add it.
    const result = await runPrintSweep(
      { centralDatabaseUrl: world.appUrl, logger: l.logger },
      (data) => Promise.resolve(data.fileId !== photo),
    );
    expect(result).toEqual({ queued: 1 });
    expect(l.info).toEqual([{ event: 'print_sweep_run', queued: 1 }]);
  });

  it('owner fix 2f: an add that fails counts its row as not queued; the sweep goes on', async () => {
    const photo = await insertRow('photo', J(138, 177, 51200));
    const signature = await insertRow('signature', J(350, 90, 30720));
    const l = lines();
    const tried: string[] = [];
    // The error of the queue has a key in its message: the log line must not have it.
    const secret = newObjectKey(DRIVE);
    const result = await runPrintSweep(
      { centralDatabaseUrl: world.appUrl, logger: l.logger },
      (data) => {
        tried.push(data.fileId);
        return data.fileId === photo
          ? Promise.reject(new Error(`queue down for ${secret}`))
          : Promise.resolve(true);
      },
    );
    expect(tried).toEqual([photo, signature]);
    expect(result).toEqual({ queued: 1 });
    expect(l.error).toEqual([
      { event: 'print_sweep_add_failed', driveCode: DRIVE, fileId: photo, errorName: 'Error' },
    ]);
    expect(JSON.stringify([...l.error, ...l.info])).not.toContain(secret);
    expect(l.info.at(-1)).toEqual({ event: 'print_sweep_run', queued: 1 });
  });

  it('goes on with the next drive when a drive does not answer', async () => {
    const l = lines();
    const databases = openAuditDatabases(world.appUrl);
    await databases.close();
    await world.guardOff('prb_central', (c) =>
      c.query(
        "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_gone', $1, $2, 'prb_drive_drive_gone', 'ready') on conflict do nothing",
        [world.host, world.port],
      ),
    );
    const result = await runPrintSweep({ centralDatabaseUrl: world.appUrl, logger: l.logger }, () =>
      Promise.resolve(true),
    );
    expect(result).toEqual({ queued: 0 });
    expect(l.error[0]).toMatchObject({
      event: 'print_sweep_drive_failed',
      driveCode: 'drive_gone',
    });
    await world.guardOff('prb_central', (c) =>
      c.query("delete from drive_database where drive_code = 'drive_gone'"),
    );
  });
});
