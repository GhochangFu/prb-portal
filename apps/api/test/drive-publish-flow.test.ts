// The write routes of the configuration publish (R1-29, design §8.4, §14, §16): a super admin
// prepares a version, a second super admin approves or refuses it, and a super admin publishes the
// first version of a drive. Each state change writes 1 audit event in its transaction; a refused
// request writes nothing. The states move only forward, and a drive has at most 1 version in
// progress.
import { checkAuditChain, type AuditTable } from '@prb/audit';
import { listReadyDrives } from '@prb/drive-config/read';
import { CODE, sampleWithFee } from '@prb/drive-config/test-support';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  usePublishWorld,
  versionOf,
  versionsOf,
  type PublishName,
  type PublishWorld,
} from './publish-world.js';
import {
  IPA,
  IPB,
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  SECOND_FACTOR,
  SESSION,
  SESSION_SET_COOKIE,
  STAFF,
  STAFF_COOKIE,
  T0,
  code as totpCode,
  eventsOf,
  expectActor,
  expectError,
  tokenIn,
  type Row,
} from './staff-world.js';

const world = usePublishWorld();

const CENTRAL = 'prb_central';
const TABLES: AuditTable[] = ['audit_event', 'audit_change'];
const SI = 'kp_si_2023';
const WBP_SI = 'wbp_si_2024';
const UA_2 = 'prb-test/2.0';
const BENGALI_REASON = 'ফি-এর অঙ্ক বিজ্ঞাপনের সঙ্গে মেলে না';

type Act = 'prepare' | 'approve' | 'refuse' | 'publish';

const actOf = (code: string, version: number | string, act: Act): string =>
  `${versionOf(code, version)}/${act}`;

// A write route with the session of the account.
function post(
  w: PublishWorld,
  name: PublishName,
  code: string,
  version: number | string,
  act: Act,
  body: unknown = {},
): Promise<request.Response> {
  return w.send(name, 'post', actOf(code, version, act), { body });
}

// An answer with the state of a version.
function expectState(
  res: request.Response,
  code: string,
  version: number,
  state: string,
  label = '',
): void {
  expect(res.status, `${label} ${res.text}`).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.body).toStrictEqual({ driveCode: code, version, state });
}

// An error answer with exactly the code, the detail key and the request ID.
function expectCoded(
  res: request.Response,
  status: number,
  error: string,
  detail: { state?: string; version?: number },
  label = '',
): void {
  expect(res.status, `${label} ${res.text}`).toBe(status);
  expect(res.body, label).toStrictEqual({
    error,
    ...detail,
    requestId: res.headers['x-request-id'],
  });
}

// The publish row of a version (undefined: no row).
async function rowOf(w: PublishWorld, code: string, version: number): Promise<Row | undefined> {
  return (await w.publishRows()).find((row) => row.drive_code === code && row.version === version);
}

// The audit events of the action for the version, ordered by id.
async function eventsFor(
  w: PublishWorld,
  action: string,
  code: string,
  version: number,
): Promise<Row[]> {
  return (await w.auditEvents(action)).filter(
    (event) => event.object_id === `${code}/${String(version)}`,
  );
}

async function expectChain(w: PublishWorld): Promise<void> {
  await w.pg.link();
  for (const table of TABLES) {
    const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
    expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
  }
}

// The clock of the world moves on (a new TOTP step for the next login of an account).
function later(w: PublishWorld, seconds: number): void {
  w.at((w.now().getTime() - T0) / 1000 + seconds);
}

// A login of the account from the address with the User-Agent. Gives the Cookie header text of
// the session cookie.
async function loginFrom(
  w: PublishWorld,
  name: PublishName,
  ip: string,
  agent: string,
): Promise<string> {
  const seeded = w.account(name);
  const secret = seeded.totpSecret;
  if (secret === null) throw new Error('the account has no 2FA');
  const headers = { 'User-Agent': agent };
  const first = await w.M.send('post', SESSION, {
    body: { email: seeded.account.email, password: seeded.password },
    ip,
    headers,
  });
  expect(first.status).toBe(200);
  const pending = tokenIn(first, PENDING_SET_COOKIE);
  if (pending === undefined) throw new Error('no pending cookie');
  const second = await w.M.send('post', SECOND_FACTOR, {
    body: { code: totpCode(secret, w.step()) },
    ip,
    headers,
    cookie: `${PENDING_COOKIE}=${pending}`,
  });
  expect(second.status).toBe(204);
  const session = tokenIn(second, SESSION_SET_COOKIE);
  if (session === undefined) throw new Error('no session cookie');
  return `${STAFF_COOKIE}=${session}`;
}

// The candidate file of kp_cons_2024 v1 for a test drive, with only the candidate `c32-sample`
// that expects the online fee 17100 (the version gives 17000).
async function failingCandidates(code: string): Promise<string> {
  const file = JSON.parse(
    await readFile(join(DEFAULT_DRIVES_ROOT, CODE, 'v1.candidates.json'), 'utf8'),
  ) as Record<string, unknown>;
  file.driveCode = code;
  file.candidates = [sampleWithFee({ rowId: 'fee_full', online: 17100, esahaj: 19300 })];
  return `${JSON.stringify(file, null, 2)}\n`;
}

describe('prepare', () => {
  it('TC-R1-29-08 prepare writes the row and the audit rows', async () => {
    const w = world();
    await w.g1();
    await w.cookie('SA1');
    const sa1 = w.account('SA1').account;
    const before = await w.auditCounts();
    const reason = 'Corrigendum KPCONSLADYCONS24/C1';
    const res = await post(w, 'SA1', CODE, 2, 'prepare', { reason });
    expectState(res, CODE, 2, 'prepared');

    const row = await rowOf(w, CODE, 2);
    expect(row).toMatchObject({
      state: 'prepared',
      prepared_by: sa1.id,
      decided_by: null,
      published_by: null,
    });
    expect((row?.prepared_at as Date).toISOString()).toBe(w.now().toISOString());

    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    const events = await eventsFor(w, 'drive_config.prepared', CODE, 2);
    expect(events).toHaveLength(1);
    const [event] = events as [Row];
    expect(event).toMatchObject({
      action: 'drive_config.prepared',
      object_type: 'drive_config',
      object_id: `${CODE}/2`,
      old_value: { state: 'recorded' },
      new_value: { state: 'prepared', contentHash: await w.hashOf(CODE, 2) },
      reason,
    });
    expectActor(event, sa1, IPA, res);
    const changes = (await w.auditChanges('drive_config_publish')).filter(
      (change) => String(change.txid) === String(event.txid),
    );
    expect(changes.length).toBeGreaterThanOrEqual(1);
    for (const change of changes) {
      expect(change).toMatchObject({ db_user: 'prb_admin', request_id: event.request_id });
    }
    await expectChain(w);
  });

  it('TC-R1-29-09 the version in the path', async () => {
    const w = world();
    await w.g1();
    await w.cookie('SA1');
    const before = await w.snapshot();
    for (const version of ['0', '1000000', '-1', '1.5', '02', 'abc', '2e0', '2%20']) {
      const res = await post(w, 'SA1', CODE, version, 'prepare');
      expect(res.status, version).toBe(400);
      expectError(res, 400, 'bad_request');
    }
    for (const version of ['999999', '4']) {
      const res = await post(w, 'SA1', CODE, version, 'prepare');
      expect(res.status, version).toBe(404);
      expectError(res, 404, 'version_not_found');
    }
    await w.nothingChanged(before);
  });

  it('TC-R1-29-10 (a to c) only forward, and 1 version in progress', async () => {
    const w = world();
    await w.g1();
    await w.cookie('SA1');
    await w.cookie('SA2');
    let counts = await w.auditCounts();
    const expectNoEvent = async (label: string): Promise<void> => {
      expect(await w.auditCounts(), label).toStrictEqual(counts);
      expect(await rowOf(w, CODE, 3), label).toBeUndefined();
    };

    // (a) version 1 is published.
    expectCoded(await post(w, 'SA1', CODE, 1, 'prepare'), 409, 'invalid_state', {
      state: 'published',
    });
    await expectNoEvent('a');

    // (b)
    expectState(await post(w, 'SA1', CODE, 2, 'prepare'), CODE, 2, 'prepared');
    counts = await w.auditCounts();
    expectCoded(await post(w, 'SA1', CODE, 3, 'prepare'), 409, 'version_in_progress', {
      version: 2,
    });
    await expectNoEvent('b');

    // (c)
    const approve = await post(w, 'SA2', CODE, 2, 'approve', {
      contentHash: await w.hashOf(CODE, 2),
    });
    expectState(approve, CODE, 2, 'approved');
    counts = await w.auditCounts();
    expectCoded(await post(w, 'SA1', CODE, 3, 'prepare'), 409, 'version_in_progress', {
      version: 2,
    });
    await expectNoEvent('c');
  });

  it('TC-R1-29-12 drive state and locked content', async () => {
    const w = world();
    await w.cookie('SA1');
    await w.changeContent(SI, 1);
    const before = await w.snapshot();
    expectError(await post(w, 'SA1', 't_creating', 1, 'prepare'), 409, 'drive_not_ready');
    expectError(await post(w, 'SA1', 't_failed', 1, 'prepare'), 409, 'drive_not_ready');
    const res = await post(w, 'SA1', SI, 1, 'prepare');
    expectError(res, 409, 'version_unreadable');
    const lines = eventsOf(w.M, 'drive_config_unreadable');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      driveCode: SI,
      version: 1,
      code: 'content_hash_mismatch',
      requestId: res.headers['x-request-id'],
    });
    const text = JSON.stringify(lines[0]);
    for (const part of ['formatVersion', 'eligibility', 'advertisementNo', 'closesAt']) {
      expect(text).not.toContain(part);
    }
    await w.nothingChanged(before);
  });
});

describe('approve and refuse', () => {
  it('TC-R1-29-13 a second person approves', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    await w.cookie('SA2');
    const contentHash = await w.hashOf(CODE, 2);
    const before = await w.auditCounts();
    const res = await post(w, 'SA2', CODE, 2, 'approve', { contentHash });
    expectState(res, CODE, 2, 'approved');

    const row = await rowOf(w, CODE, 2);
    expect(row).toMatchObject({
      state: 'approved',
      prepared_by: w.account('SA1').account.id,
      decided_by: w.account('SA2').account.id,
    });
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    const events = await eventsFor(w, 'drive_config.approved', CODE, 2);
    expect(events).toHaveLength(1);
    const [event] = events as [Row];
    expect(event).toMatchObject({
      object_type: 'drive_config',
      object_id: `${CODE}/2`,
      old_value: { state: 'prepared' },
      new_value: { state: 'approved', contentHash },
    });
    expectActor(event, w.account('SA2').account, IPA, res);
    await expectChain(w);
  });

  it('TC-R1-29-14 the preparer cannot approve or refuse, also with a second session or after a role change', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    const contentHash = await w.hashOf(CODE, 2);
    const sa1 = w.account('SA1').account;
    const sa2 = await w.cookie('SA2');
    const role = async (value: string, reason: string): Promise<void> => {
      const res = await w.M.send('put', `${STAFF}/${sa1.id}/role`, {
        cookie: sa2,
        body: { role: value, reason },
      });
      expect(res.status, res.text).toBe(200);
    };

    for (const act of ['approve', 'refuse'] as const) {
      const body = act === 'approve' ? { contentHash } : { reason: 'x' };
      const send = (cookie: string, ip: string, agent?: string): Promise<request.Response> =>
        w.M.send('post', actOf(CODE, 2, act), {
          cookie,
          ip,
          body,
          ...(agent === undefined ? {} : { headers: { 'User-Agent': agent } }),
        });
      // (a) the session C1 from IPA (for the refuse: a new login of SA1 from IPA).
      let c1: string;
      if (act === 'approve') {
        c1 = await w.cookie('SA1');
      } else {
        later(w, 60);
        c1 = await w.login(w.M, w.account('SA1'), { ip: IPA });
      }
      expectCoded(await send(c1, IPA), 403, 'approver_is_preparer', {}, `${act} a`);
      // (b) a second login of SA1 from IPB with another User-Agent.
      later(w, 60);
      const c2 = await loginFrom(w, 'SA1', IPB, UA_2);
      expectCoded(await send(c2, IPB, UA_2), 403, 'approver_is_preparer', {}, `${act} b`);
      // (c) SA2 changes the role of SA1 to prb_admin and back; SA1 logs in again.
      await role('prb_admin', `R1-29 test: ${act} role change 1`);
      await role('super_admin', `R1-29 test: ${act} role change 2`);
      later(w, 60);
      const c3 = await w.login(w.M, w.account('SA1'), { ip: IPA });
      expectCoded(await send(c3, IPA), 403, 'approver_is_preparer', {}, `${act} c`);
    }
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'prepared', decided_by: null });
    expect(await eventsFor(w, 'drive_config.approved', CODE, 2)).toHaveLength(0);
    expect(await eventsFor(w, 'drive_config.refused', CODE, 2)).toHaveLength(0);
  });

  it('TC-R1-29-15 the approver sends the hash that the approver saw', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    await w.cookie('SA2');
    const hash2 = await w.hashOf(CODE, 2);
    const hash1 = await w.hashOf(CODE, 1);
    const upper = hash2.toUpperCase();
    expect(upper).not.toBe(hash2);
    const before = await w.snapshot();
    const bad: [string, unknown][] = [
      ['a', {}],
      ['b', { contentHash: 'ABC' }],
      ['e', { contentHash: upper }],
    ];
    for (const [label, body] of bad) {
      const res = await post(w, 'SA2', CODE, 2, 'approve', body);
      expect(res.status, label).toBe(400);
      expectError(res, 400, 'bad_request');
    }
    for (const [label, contentHash] of [
      ['c', '0'.repeat(64)],
      ['d', hash1],
    ] as const) {
      const res = await post(w, 'SA2', CODE, 2, 'approve', { contentHash });
      expect(res.status, label).toBe(409);
      expectError(res, 409, 'content_changed');
    }
    await w.nothingChanged(before);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'prepared' });
  });

  it('TC-R1-29-16 states move only forward', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', WBP_SI, 1);
    await w.cookie('SA2');
    await w.cookie('SA3');
    const hashK2 = await w.hashOf(CODE, 2);
    const hashW = await w.hashOf(WBP_SI, 1);
    const hashSi = await w.hashOf(SI, 1);
    const before = await w.auditCounts();
    const invalid = (res: request.Response, state: string, label: string): void => {
      expectCoded(res, 409, 'invalid_state', { state }, label);
    };

    // (a) a recorded version.
    invalid(await post(w, 'SA2', CODE, 2, 'approve', { contentHash: hashK2 }), 'recorded', 'a1');
    invalid(await post(w, 'SA2', CODE, 2, 'refuse', { reason: 'x' }), 'recorded', 'a2');
    invalid(await post(w, 'SA2', CODE, 2, 'publish'), 'recorded', 'a3');
    // (b) a prepared version.
    invalid(await post(w, 'SA2', WBP_SI, 1, 'publish'), 'prepared', 'b');
    expect(await w.auditCounts()).toStrictEqual(before);
    // (c) a refused version.
    expectState(await post(w, 'SA2', WBP_SI, 1, 'refuse', { reason: 'x' }), WBP_SI, 1, 'refused');
    invalid(await post(w, 'SA2', WBP_SI, 1, 'approve', { contentHash: hashW }), 'refused', 'c1');
    invalid(await post(w, 'SA2', WBP_SI, 1, 'publish'), 'refused', 'c2');
    // (d) a published version.
    invalid(await post(w, 'SA2', SI, 1, 'approve', { contentHash: hashSi }), 'published', 'd1');
    invalid(await post(w, 'SA2', SI, 1, 'refuse', { reason: 'x' }), 'published', 'd2');
    // (e) prepared again by another person, approved, then no refuse.
    expectState(await post(w, 'SA3', WBP_SI, 1, 'prepare'), WBP_SI, 1, 'prepared');
    expectState(
      await post(w, 'SA2', WBP_SI, 1, 'approve', { contentHash: hashW }),
      WBP_SI,
      1,
      'approved',
    );
    invalid(await post(w, 'SA2', WBP_SI, 1, 'refuse', { reason: 'x' }), 'approved', 'e');

    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(3);
    const events = await w.auditEvents();
    expect(events.slice(-3).map((event) => [event.action, event.object_id])).toEqual([
      ['drive_config.refused', `${WBP_SI}/1`],
      ['drive_config.prepared', `${WBP_SI}/1`],
      ['drive_config.approved', `${WBP_SI}/1`],
    ]);
    expect(await rowOf(w, WBP_SI, 1)).toMatchObject({
      state: 'approved',
      prepared_by: w.account('SA3').account.id,
      decided_by: w.account('SA2').account.id,
      refusal_reason: null,
    });
  });

  it('TC-R1-29-17 a refusal with a Bengali reason (Review Focus line 4)', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    await w.cookie('SA3');
    const res = await post(w, 'SA3', CODE, 2, 'refuse', { reason: BENGALI_REASON });
    expectState(res, CODE, 2, 'refused');
    const bytes = Buffer.from(BENGALI_REASON, 'utf8');

    const events = await eventsFor(w, 'drive_config.refused', CODE, 2);
    expect(events).toHaveLength(1);
    const [event] = events as [Row];
    expect(Buffer.from(event.reason as string, 'utf8').equals(bytes)).toBe(true);
    expect(event).toMatchObject({
      old_value: { state: 'prepared' },
      new_value: { state: 'refused' },
    });
    expectActor(event, w.account('SA3').account, IPA, res);
    const row = await rowOf(w, CODE, 2);
    expect(Buffer.from(row?.refusal_reason as string, 'utf8').equals(bytes)).toBe(true);

    const list = await w.send('SA3', 'get', versionsOf(CODE));
    expect(list.status).toBe(200);
    expect(list.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(list.text).not.toContain('\\u09');
    expect(list.text).toContain(BENGALI_REASON);
    const entry = (
      list.body as { versions: { version: number; refusalReason: string; decidedBy: unknown }[] }
    ).versions.find((item) => item.version === 2);
    expect(Buffer.from(entry?.refusalReason ?? '', 'utf8').equals(bytes)).toBe(true);
    expect(entry?.decidedBy).toStrictEqual({ id: w.account('SA3').account.id, name: 'সৌরভ পাল' });
  });

  it('TC-R1-29-18 reason limits', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    await w.cookie('SA2');
    const before = await w.snapshot();
    const required: [string, unknown][] = [
      ['a', {}],
      ['b', { reason: '' }],
      ['c', { reason: '   \n' }],
    ];
    for (const [label, body] of required) {
      const res = await post(w, 'SA2', CODE, 2, 'refuse', body);
      expect(res.status, label).toBe(422);
      expectError(res, 422, 'reason_required');
    }
    expectError(
      await post(w, 'SA2', CODE, 2, 'refuse', { reason: 'ক'.repeat(1001) }),
      422,
      'reason_too_long',
    );
    expectError(await post(w, 'SA2', CODE, 2, 'refuse', { reason: 5 }), 400, 'bad_request');
    await w.nothingChanged(before);

    // (d) 1 code point.
    expectState(await post(w, 'SA2', CODE, 2, 'refuse', { reason: 'x' }), CODE, 2, 'refused');
    const first = await eventsFor(w, 'drive_config.refused', CODE, 2);
    expect(first).toHaveLength(1);
    expect(Array.from((first[0] as Row).reason as string)).toHaveLength(1);
    // (e) 1000 code points, after SA1 prepares the version again.
    await w.prepareAs('SA1', CODE, 2);
    const long = 'ক'.repeat(1000);
    expectState(await post(w, 'SA2', CODE, 2, 'refuse', { reason: long }), CODE, 2, 'refused');
    const second = await eventsFor(w, 'drive_config.refused', CODE, 2);
    expect(second).toHaveLength(2);
    expect(Array.from((second[1] as Row).reason as string)).toHaveLength(1000);
    expect((second[1] as Row).reason).toBe(long);
  });

  it('TC-R1-29-18 (optional reason) an empty or white-space reason on prepare, approve and publish is no reason', async () => {
    const w = world();
    await w.g1();
    await w.cookie('SA1');
    await w.cookie('SA2');
    expectState(
      await post(w, 'SA1', WBP_SI, 1, 'prepare', { reason: '  ' }),
      WBP_SI,
      1,
      'prepared',
    );
    const contentHash = await w.hashOf(WBP_SI, 1);
    expectState(
      await post(w, 'SA2', WBP_SI, 1, 'approve', { contentHash, reason: '' }),
      WBP_SI,
      1,
      'approved',
    );
    expectState(
      await post(w, 'SA1', WBP_SI, 1, 'publish', { reason: ' \n' }),
      WBP_SI,
      1,
      'published',
    );
    for (const action of ['prepared', 'approved', 'published']) {
      const events = await eventsFor(w, `drive_config.${action}`, WBP_SI, 1);
      expect(events, action).toHaveLength(1);
      expect((events[0] as Row).reason, action).toBeNull();
    }
  });

  it('TC-R1-29-20 the approval needs test candidates that pass', async () => {
    const w = world();
    await w.g1();
    const sa1 = w.account('SA1').account.id;
    // t_nocand: no stored test candidate file. The prepare refuses it (lead decision L1, C2).
    await w.addTestDrive('t_nocand', { record: false });
    await w.cookie('SA1');
    const counts = await w.auditCounts();
    expectError(await post(w, 'SA1', 't_nocand', 1, 'prepare'), 422, 'test_candidates_missing');
    expect(await w.auditCounts()).toStrictEqual(counts);
    expect(await rowOf(w, 't_nocand', 1)).toBeUndefined();
    // So the superuser writes its publish row.
    const hashNo = await w.hashOf('t_nocand', 1);
    await w.pg.guardOff(CENTRAL, (c) =>
      c.query(
        "insert into public.drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at) values ('t_nocand', 1, 'prepared', $1, $2, $3)",
        [hashNo, sa1, w.now()],
      ),
    );
    // t_badcand: recorded, then a candidate file that does not pass, then prepared through the API.
    await w.addTestDrive('t_badcand', { record: true });
    await w.replaceTestSet('t_badcand', 1, await failingCandidates('t_badcand'));
    await w.prepareAs('SA1', 't_badcand', 1);
    await w.cookie('SA2');
    const hashBad = await w.hashOf('t_badcand', 1);

    const before = await w.snapshot();
    expectError(
      await post(w, 'SA2', 't_nocand', 1, 'approve', { contentHash: hashNo }),
      422,
      'test_candidates_missing',
    );
    expectError(
      await post(w, 'SA2', 't_badcand', 1, 'approve', { contentHash: hashBad }),
      422,
      'test_candidates_failed',
    );
    await w.nothingChanged(before);
    expect(await rowOf(w, 't_nocand', 1)).toMatchObject({ state: 'prepared' });
    expect(await rowOf(w, 't_badcand', 1)).toMatchObject({ state: 'prepared' });
    expect(
      (await w.auditEvents('drive_config.approved')).filter((event) =>
        String(event.object_id).startsWith('t_'),
      ),
    ).toEqual([]);
  });
});

describe('publish', () => {
  it('TC-R1-29-21 the first publish of a drive', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', WBP_SI, 1);
    await w.approveAs('SA2', WBP_SI, 1);
    await w.cookie('SA1');
    expect(w.fake.calls).toEqual([]);
    const before = await w.auditCounts();
    const res = await post(w, 'SA1', WBP_SI, 1, 'publish', {});
    expectState(res, WBP_SI, 1, 'published');

    const rechecks = await w.central(
      async (c) =>
        (
          await c.query<{ id: string }>(
            'select id from public.drive_config_recheck where drive_code = $1',
            [WBP_SI],
          )
        ).rows,
    );
    expect(rechecks).toEqual([]);
    expect(w.fake.calls).toEqual([]);
    expect(await listReadyDrives(w.appDb())).toContainEqual(
      expect.objectContaining({ driveCode: WBP_SI, version: 1 }),
    );
    expect(await rowOf(w, WBP_SI, 1)).toMatchObject({
      state: 'published',
      published_by: w.account('SA1').account.id,
    });
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    const events = await eventsFor(w, 'drive_config.published', WBP_SI, 1);
    expect(events).toHaveLength(1);
    const [event] = events as [Row];
    expect(event).toMatchObject({
      object_type: 'drive_config',
      old_value: { state: 'approved', publishedVersion: null },
      new_value: { state: 'published', publishedVersion: 1 },
    });
    expectActor(event, w.account('SA1').account, IPA, res);
  });

  it('TC-R1-29-25 a changed content is not published', async () => {
    const w = world();
    await w.g2();
    await w.changeContent(CODE, 2);
    await w.cookie('SA1');
    expect(w.fake.calls).toEqual([]);
    const before = await w.snapshot();
    const res = await post(w, 'SA1', CODE, 2, 'publish', {});
    expectError(res, 409, 'version_unreadable');
    await w.nothingChanged(before);
    expect(w.fake.calls).toEqual([]);
    const lines = eventsOf(w.M, 'drive_config_unreadable');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      driveCode: CODE,
      version: 2,
      code: 'content_hash_mismatch',
      requestId: res.headers['x-request-id'],
    });
    const ready = await listReadyDrives(w.appDb());
    expect(ready.filter((drive) => drive.driveCode === CODE)).toEqual([
      expect.objectContaining({ driveCode: CODE, version: 1 }),
    ]);
  });
});
