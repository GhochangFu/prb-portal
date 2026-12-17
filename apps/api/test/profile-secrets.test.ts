// The log rules and the secrets of the profile (R1-12, Task 14, design 17.1, owner decision 2): a
// log line of a profile route has the event fields only, never a value of the profile; the
// Aadhaar number, its digits, its ciphertext and the keys are in no log line, answer, audit row,
// table, Redis key or value, daily audit copy or snapshot file. The only place with the bytes is
// the column aadhaar_ciphertext of candidate_profile.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { createS3AuditStore, istDay, runAuditDailyCopy, type AuditLogger } from '@prb/audit';
import { withAdmin } from '@prb/test-world';
import { startObjectStore } from '@prb/testing';
import type pg from 'pg';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { P1, P2, eventsOf, expectNoSecret, records, type ApiApp } from './account-world.js';
import {
  AA1,
  AA2,
  AA3,
  ADDR1,
  ADDR2,
  EDU1,
  LANG1,
  PERS1,
  baseFieldNames,
  logValues,
  secretTexts,
  spaced,
  useProfileWorld,
  type ProfileSection,
  type ProfileWorld,
} from './profile-world.js';
import { bad } from './profile-bad.js';
import { untilRowWait, withMigrator } from './profile-locks.js';

const world = useProfileWorld();

const CENTRAL = 'prb_central';
const DAY_MS = 24 * 3600 * 1000;
// The profile values of FULL(A1) and of the account A1 that no log line may hold.
const PROFILE_TEXTS = [
  'SUBRATA',
  'MITA',
  'Station Road',
  '713303',
  'Ushagram',
  'West Bengal Board',
  'ANANYA',
  '9876500001',
  'ananya@example.test',
];
// The 10 bad numbers of TC-R1-12-54 (a) to (j).
const BAD_NUMBERS = [
  '234123412347',
  '123412341234',
  '23412341234',
  '2341234123460',
  '',
  '   ',
  '2341234I2346',
  '২৩৪১২৩৪১২৩৪৬',
  '2341-2341-2346',
  '2341  2341 2346',
];
// The folders with the snapshot files of the tests.
const SNAPSHOT_ROOTS = ['../test', '../../../packages/profile/test'].map((path) =>
  fileURLToPath(new URL(path, import.meta.url)),
);

// The files under the folder whose name has "snap" (not in node_modules).
function snapFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.includes('snap')) files.push(path);
    }
  };
  walk(root);
  return files;
}

// The key texts KEY1 and KEY2 of the settings of the world (k1:<KEY1>,k2:<KEY2>).
function keyTexts(w: ProfileWorld): { key1: string; key2: string } {
  const texts = new Map(
    (w.env.AADHAAR_ENC_KEYS ?? '').split(',').map((item) => item.split(':') as [string, string]),
  );
  const key1 = texts.get('k1');
  const key2 = texts.get('k2');
  if (key1 === undefined || key2 === undefined) throw new Error('no key k1 or k2');
  return { key1, key2 };
}

// Runs fn as prb_migrator in 1 transaction with prb.actor_id dba-test and prb.reason
// test.
async function asMigrator(
  w: ProfileWorld,
  fn: (client: pg.Client) => Promise<unknown>,
): Promise<void> {
  await withMigrator(w, async (client) => {
    await client.query('begin');
    await client.query(
      "select set_config('prb.actor_id', 'dba-test', true), set_config('prb.reason', 'test', true)",
    );
    await fn(client);
    await client.query('commit');
  });
}

// The names of the tables of the schema public of the database.
async function tableNames(w: ProfileWorld, database: string): Promise<string[]> {
  return withAdmin(w.pg, database, async (client) => {
    const result = await client.query<{ name: string }>(
      "select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1",
    );
    return result.rows.map((row) => row.name);
  });
}

// The JSON text of each row of each table of the database. The column aadhaar_ciphertext of
// candidate_profile is not in the text: it is the only place of the bytes.
async function databaseText(w: ProfileWorld, database: string): Promise<Record<string, string>> {
  const names = await tableNames(w, database);
  return withAdmin(w.pg, database, async (client) => {
    const all: Record<string, string> = {};
    for (const name of names) {
      const row =
        name === 'candidate_profile'
          ? "(to_jsonb(t) - 'aadhaar_ciphertext')::text"
          : 'to_jsonb(t)::text';
      // format quotes the table name (%I). The rows come back as base64: the XML of
      // query_to_xml changes no character of them.
      const result = await client.query<{ text: string | null }>(
        "select (xpath('/row/x/text()', query_to_xml(format('select encode(convert_to(coalesce(string_agg(%s, chr(10)), ''''), ''UTF8''), ''base64'') as x from public.%I t', $2::text, $1::text), false, true, '')))[1]::text as text",
        [name, row],
      );
      all[name] = Buffer.from(result.rows[0]?.text ?? '', 'base64').toString('utf8');
    }
    return all;
  });
}

// The lines of the daily audit copy of the day of the flows (the form of TC-R1-06-11): a run with
// a clock of the next IST day, to a bucket with Object Lock of the test object store. Gives the
// text of each object of the bucket.
async function dailyCopyText(w: ProfileWorld): Promise<string[]> {
  await w.pg.link();
  const s3 = await startObjectStore();
  const root = new S3Client({
    endpoint: s3.endpoint,
    region: s3.region,
    credentials: s3.rootKeys,
    forcePathStyle: true,
  });
  try {
    const bucket = 'prb-audit-profile';
    await root.send(new CreateBucketCommand({ Bucket: bucket, ObjectLockEnabledForBucket: true }));
    const store = createS3AuditStore({
      bucket,
      endpoint: s3.endpoint,
      region: s3.region,
      accessKeyId: s3.workerKeys.accessKeyId,
      secretAccessKey: s3.workerKeys.secretAccessKey,
    });
    const now = new Date();
    const today = istDay(now);
    const clock = new Date(`${istDay(new Date(now.getTime() + DAY_MS))}T01:00:00+05:30`);
    const lines: object[] = [];
    const logger: AuditLogger = {
      info: (fields) => lines.push(fields),
      error: (fields) => lines.push(fields),
    };
    const { entries } = await runAuditDailyCopy({
      centralDatabaseUrl: w.pg.appUrl,
      logger,
      now: () => clock,
      store,
      retentionDays: 3650,
    });
    expect(entries).toContainEqual({
      database: CENTRAL,
      table: 'audit_change',
      day: today,
      status: 'copied',
    });
    expect(entries.filter((entry) => entry.status === 'failed')).toEqual([]);
    const texts = [JSON.stringify(lines)];
    const keys = await store.list('audit/');
    expect(keys.filter((key) => key.endsWith('.ndjson')).length).toBeGreaterThan(0);
    for (const key of keys) {
      const bytes = await store.getOldest(key);
      texts.push(Buffer.from(bytes ?? new Uint8Array()).toString('utf8'));
    }
    return texts;
  } finally {
    root.destroy();
    await s3.stop();
  }
}

describe('the log rules and the secrets of the profile', () => {
  it('TC-R1-12-37 a log line has the event fields only, never profile data', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    await w.full(k1);
    const bodies: [ProfileSection, Record<string, unknown>][] = [
      // TC-R1-12-31 (b) and (c).
      ['personal', { version: 5, ...PERS1, fatherName: 'SUBRATA মণ্ডল' }],
      ['personal', { version: 5, ...PERS1, fatherName: 'SUBRATA 2' }],
      // TC-R1-12-44 (a), (c), (d), (f), and then (e).
      ...[
        { ...ADDR1, policeStationCode: 'TP211' },
        { ...ADDR1, policeStationCode: 'TP999' },
        { ...ADDR1, districtCode: 'TD2' },
        { ...ADDR1, districtCode: 'TD8' },
      ].map((permanent): [ProfileSection, Record<string, unknown>] => [
        'address',
        {
          version: 5,
          permanent,
          confirmPermanentStateCode: permanent.stateCode,
          communicationSameAsPermanent: true,
          communication: null,
        },
      ]),
      [
        'address',
        {
          version: 5,
          permanent: ADDR1,
          confirmPermanentStateCode: ADDR1.stateCode,
          communicationSameAsPermanent: false,
          communication: { ...ADDR2, policeStationCode: 'TP111' },
        },
      ],
      // TC-R1-12-54 (a) to (j).
      ...BAD_NUMBERS.map((aadhaar): [ProfileSection, Record<string, unknown>] => [
        'aadhaar',
        { version: 5, aadhaar },
      ]),
    ];
    for (const [index, [section, body]] of bodies.entries()) {
      const res = await w.put(section, k1, body);
      expect(res.status, `request ${String(index)}`).toBe(422);
    }
    // A request with an old version and another value: 409.
    const conflict = { version: 4, ...PERS1, fatherName: 'SUBRATA KUMAR MONDAL' };
    const res = await w.put('personal', k1, conflict);
    expect(res.status).toBe(409);

    // The 5 changes of FULL(A1): 1 line profile_updated each, with the event fields only.
    const updated = eventsOf(c, 'profile_updated');
    expect(updated.map((line) => line.section)).toStrictEqual([
      'personal',
      'address',
      'education',
      'languages',
      'aadhaar',
    ]);
    const keys = [
      ...new Set([...baseFieldNames(c), 'event', 'accountId', 'section', 'result', 'requestId']),
    ].sort();
    for (const line of updated) {
      expect(Object.keys(line).sort()).toStrictEqual(keys);
      expect(line).toMatchObject({ accountId: a1.id, result: 'changed' });
    }
    const conflicts = eventsOf(c, 'profile_conflict');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      accountId: a1.id,
      section: 'personal',
      requestId: res.headers['x-request-id'],
    });

    // No field value of a line of C (also the HTTP request log), except time, holds a value of
    // the profile, a secret text or the JSON text of a request body.
    const forbidden = [
      ...PROFILE_TEXTS,
      ...(await secretTexts(w)),
      ...[...bodies.map(([, body]) => body), conflict].map((body) => JSON.stringify(body)),
    ];
    const values = logValues([c]);
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) expectNoSecret(value, forbidden);
  });

  it('TC-R1-12-61 the Aadhaar number is only in the column aadhaar_ciphertext', async () => {
    const w = world();
    const { key1, key2 } = keyTexts(w);
    const a1 = await w.seedA1();
    const a2 = await w.seedA2();
    await w.startW();
    const apps: ApiApp[] = [];
    const newApp = async (): Promise<ApiApp> => {
      const app = await w.c();
      apps.push(app);
      return app;
    };
    const keys = (list: string, active: string): void => {
      w.configure({ AADHAAR_ENC_KEYS: list, AADHAAR_ENC_ACTIVE_KEY_ID: active });
    };
    const both = `k1:${key1},k2:${key2}`;

    const answers: request.Response[] = [];
    const seen: Buffer[] = [];
    const keep = async (): Promise<void> => {
      for (const id of [a1.id, a2.id]) {
        const bytes = (await w.profileRow(id))?.aadhaar_ciphertext;
        if (Buffer.isBuffer(bytes)) seen.push(Buffer.from(bytes));
      }
    };
    const put = async (
      cookie: string,
      section: ProfileSection,
      body: Record<string, unknown>,
      status: number,
    ): Promise<request.Response> => {
      const res = await w.put(section, cookie, body);
      expect(res.status, `${section} ${JSON.stringify(Object.keys(body))}`).toBe(status);
      answers.push(res);
      await keep();
      return res;
    };
    const get = async (cookie: string, status: number): Promise<request.Response> => {
      const res = await w.getProfile(cookie);
      expect(res.status).toBe(status);
      answers.push(res);
      return res;
    };
    const versionNow = async (id: string): Promise<number> =>
      (await w.profileRow(id))?.version as number;

    const c = await newApp();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500002', P2);

    // TC-R1-12-53: the 4 sections, then the number.
    await put(k1, 'personal', { version: 0, ...PERS1 }, 200);
    await put(
      k1,
      'address',
      {
        version: 1,
        permanent: ADDR1,
        confirmPermanentStateCode: ADDR1.stateCode,
        communicationSameAsPermanent: true,
        communication: null,
      },
      200,
    );
    await put(k1, 'education', { version: 2, items: EDU1 }, 200);
    await put(k1, 'languages', { version: 3, items: LANG1 }, 200);
    await put(k1, 'aadhaar', { version: 4, aadhaar: spaced(AA1) }, 200);
    // TC-R1-12-54: each bad number, and a JSON number.
    for (const aadhaar of BAD_NUMBERS) await put(k1, 'aadhaar', { version: 5, aadhaar }, 422);
    await put(k1, 'aadhaar', { version: 5, aadhaar: Number(AA1) }, 400);
    // TC-R1-12-57: the same number, a retry with the old version, another number with it.
    await put(k1, 'aadhaar', { version: 5, aadhaar: AA1 }, 200);
    await put(k1, 'aadhaar', { version: 4, aadhaar: spaced(AA1) }, 200);
    await put(k1, 'aadhaar', { version: 4, aadhaar: spaced(AA2) }, 409);
    // TC-R1-12-55: a new number; A2 with the old number of A1.
    await put(k1, 'aadhaar', { version: 5, aadhaar: spaced(AA2) }, 200);
    await put(k2, 'personal', { version: 0, ...PERS1 }, 200);
    await put(k2, 'aadhaar', { version: 1, aadhaar: spaced(AA1) }, 200);

    // TC-R1-12-58: 3 rounds of 2 saves at the same time, in a fixed order with a held row lock.
    let current = AA2;
    for (let round = 0; round < 3; round += 1) {
      const version = await versionNow(a1.id);
      const numbers = [AA1, AA2, AA3].filter((value) => value !== current);
      const holder = await w.pg.admin(CENTRAL);
      let pair: request.Response[];
      try {
        await holder.query('begin');
        await holder.query('select 1 from candidate_profile where account_id = $1 for update', [
          a1.id,
        ]);
        const pending = Promise.all(
          numbers.map((aadhaar) => w.put('aadhaar', k1, { version, aadhaar })),
        );
        await untilRowWait(w, 2);
        await holder.query('commit');
        pair = await pending;
      } finally {
        await holder.end();
      }
      answers.push(...pair);
      expect(pair.map((res) => res.status).sort()).toStrictEqual([200, 409]);
      current = numbers[pair.findIndex((res) => res.status === 200)] ?? '';
      await keep();
    }

    // TC-R1-12-56: remove the number, then the same request again.
    const removeVersion = await versionNow(a1.id);
    await put(k1, 'aadhaar', { version: removeVersion, aadhaar: null }, 200);
    await put(k1, 'aadhaar', { version: removeVersion + 1, aadhaar: null }, 200);

    // TC-R1-12-59: k1 only; then k1 and k2 with k2 active; then k2 only. The number of A2 is
    // removed first: with k1 only, its key k2 is not in the ring.
    await put(k2, 'aadhaar', { version: await versionNow(a2.id), aadhaar: null }, 200);
    keys(`k1:${key1}`, 'k1');
    await newApp();
    await put(k1, 'aadhaar', { version: await versionNow(a1.id), aadhaar: AA1 }, 200);
    await put(k2, 'aadhaar', { version: await versionNow(a2.id), aadhaar: AA2 }, 200);
    keys(both, 'k2');
    await newApp();
    await get(k1, 200);
    await put(
      k1,
      'personal',
      { version: await versionNow(a1.id), ...PERS1, fatherName: 'SUBRATA KUMAR MONDAL' },
      200,
    );
    await put(k1, 'aadhaar', { version: await versionNow(a1.id), aadhaar: AA3 }, 200);
    keys(`k2:${key2}`, 'k2');
    await newApp();
    await get(k1, 200);
    await get(k2, 200);

    // TC-R1-12-60: copied bytes, a changed bit, an unknown key ID.
    keys(both, 'k2');
    await newApp();
    await put(k2, 'aadhaar', { version: await versionNow(a2.id), aadhaar: AA1 }, 200);
    const source = (await w.profileRow(a1.id))?.aadhaar_ciphertext as Buffer;
    await asMigrator(w, (client) =>
      client.query(
        "update public.candidate_profile set aadhaar_ciphertext = $1, aadhaar_key_id = 'k2' where account_id = $2::uuid",
        [source, a2.id],
      ),
    );
    await get(k2, 200);
    const flipped = Buffer.from(source);
    flipped[flipped.length - 1] = (flipped.at(-1) ?? 0) ^ 1;
    seen.push(flipped);
    await asMigrator(w, (client) =>
      client.query(
        'update public.candidate_profile set aadhaar_ciphertext = $1 where account_id = $2::uuid',
        [flipped, a1.id],
      ),
    );
    await get(k1, 200);
    await asMigrator(w, (client) =>
      client.query(
        "update public.candidate_profile set aadhaar_key_id = 'k9' where account_id = $1::uuid",
        [a1.id],
      ),
    );
    await get(k1, 200);
    // The secret texts of the stored bytes change with each flow: they are read after each flow.
    const flowSecrets: string[] = [];
    const keepSecrets = async (): Promise<void> => {
      await keep();
      flowSecrets.push(...(await secretTexts(w)));
    };
    await keepSecrets();

    // TC-R1-12-77: the removal of an unreadable number (k9 of the step above).
    await put(k1, 'aadhaar', { version: await versionNow(a1.id), aadhaar: null }, 200);
    await keepSecrets();
    // TC-R1-12-78: a number, then BAD(bit), then a new number replaces it.
    await put(k1, 'aadhaar', { version: await versionNow(a1.id), aadhaar: AA2 }, 200);
    await bad(w, 'bit', a1.id);
    await keepSecrets();
    await get(k1, 200);
    await put(k1, 'aadhaar', { version: await versionNow(a1.id), aadhaar: spaced(AA3) }, 200);
    await keepSecrets();
    // TC-R1-12-79: BAD(k9), then a save of another section.
    await bad(w, 'k9', a1.id);
    await keepSecrets();
    await put(
      k1,
      'personal',
      { version: await versionNow(a1.id), ...PERS1, fatherName: 'SUBRATA MONDAL' },
      200,
    );
    await keepSecrets();
    // TC-R1-12-60 (copy): BAD(copy) of the number of A2 into the row of A1.
    await bad(w, 'copy', a1.id, a2.id);
    await keepSecrets();
    await get(k1, 200);
    await w.idle();

    // The secret texts: the 5 numbers and their spaced forms, KEY1 and KEY2, and the hex and
    // base64 forms of each ciphertext that was stored during the test.
    const secrets = [
      ...(await secretTexts(w)),
      ...flowSecrets,
      ...seen.flatMap((bytes) => [bytes.toString('hex'), bytes.toString('base64')]),
    ];
    expect(secrets).toContain(key1);
    expect(seen.length).toBeGreaterThan(10);

    // All log lines of C (each app) and of W, except time.
    const lineValues = logValues(apps);
    expect(lineValues.length).toBeGreaterThan(0);
    for (const value of lineValues) expectNoSecret(value, secrets);
    expect(records(c).length).toBeGreaterThan(0);
    for (const line of w.workerLog.lines) {
      const fields = Object.entries(line.fields).filter(([key]) => key !== 'time');
      expectNoSecret(JSON.stringify([line.level, line.message, fields]), secrets);
    }

    // Each answer body and header. A body with the key aadhaar has null, only { last4 } (4
    // digits) or exactly { unreadable: true }.
    for (const res of answers) {
      expectNoSecret(res.text, secrets);
      expectNoSecret(JSON.stringify(res.headers), secrets);
      const body = res.body as Record<string, unknown> | null;
      if (body !== null && typeof body === 'object' && 'aadhaar' in body) {
        const value = body.aadhaar;
        if (value !== null && 'unreadable' in (value as object)) {
          expect(value).toStrictEqual({ unreadable: true });
        } else if (value !== null) {
          expect(Object.keys(value as object)).toStrictEqual(['last4']);
          expect((value as { last4: string }).last4).toMatch(/^[0-9]{4}$/);
        }
      }
    }

    // Each table of prb_central (also audit_event, audit_change, notification_log and the
    // candidate summary tables; candidate_profile without aadhaar_ciphertext) and of each drive
    // (also summary_outbox).
    const central = await databaseText(w, CENTRAL);
    for (const name of [
      'audit_event',
      'audit_change',
      'notification_log',
      'candidate_summary',
      'drive_statistic',
      'drive_statistic_run',
      'candidate_profile',
    ]) {
      expect(Object.keys(central), name).toContain(name);
    }
    expect(central.audit_event).toContain('profile.aadhaar_set');
    for (const [name, text] of Object.entries(central)) {
      expect(name).not.toBe('');
      expectNoSecret(text, secrets);
    }
    for (const drive of ['prb_drive_drive_a', 'prb_drive_drive_b']) {
      const tables = await databaseText(w, drive);
      expect(Object.keys(tables)).toContain('summary_outbox');
      for (const text of Object.values(tables)) expectNoSecret(text, secrets);
    }

    // Redis.
    expectNoSecret(await w.dump(), secrets);

    // The daily audit copy of the day.
    for (const text of await dailyCopyText(w)) expectNoSecret(text, secrets);

    // The snapshot files of the tests. By design no test of apps/api and packages/profile uses a
    // snapshot (as in TC-R1-06-87 of R1-06): the list must be empty, so a new snapshot file fails
    // here and must be reviewed. The loop reads each file if the rule changes.
    const snapshots = SNAPSHOT_ROOTS.flatMap(snapFiles);
    expect(snapshots).toEqual([]);
    for (const file of snapshots) expectNoSecret(readFileSync(file, 'utf8'), secrets);
  });
});
