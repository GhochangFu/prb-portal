// R1-56: route 13, the withdraw of an approved version of a drive configuration (lead decisions D9
// to D16): 1 super admin withdraws an approved version with a reason; the row and 1 audit event
// change in 1 transaction; a withdrawn version is not in progress and needs a new 2-person approval;
// only an approved version can be withdrawn; the permission config.publish is checked on the
// server; no ID comes from the browser; a database error shows no detail.
import { checkAuditChain, type AuditTable } from '@prb/audit';
import { listReadyDrives } from '@prb/drive-config/read';
import { CODE } from '@prb/drive-config/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  DRIVES,
  usePublishWorld,
  versionOf,
  versionsOf,
  type PublishName,
  type PublishWorld,
} from './publish-world.js';
import { logRecords } from './recheck-export-world.js';
import { IPA, T0, eventsOf, expectActor, expectError, type Row } from './staff-world.js';
import { expectNotInText } from './helpers.js';

const world = usePublishWorld();

const CENTRAL = 'prb_central';
const TABLES: AuditTable[] = ['audit_event', 'audit_change'];
const WBP_SI = 'wbp_si_2024';
const R1 = 'The advertisement is cancelled by order 7/2026';
const ACTION = 'drive_config.withdrawn';
const SA3_NAME = 'সৌরভ পাল';
const INJECTED_REASON = "x'); drop table drive_config_publish; --";

type Act = 'prepare' | 'approve' | 'refuse' | 'publish' | 'recheck/approve' | 'recheck/refuse';

const withdrawPath = (code: string, version: number | string): string =>
  `${versionOf(code, version)}/withdraw`;

// A write route of R1-29 with the session of the account.
function post(
  w: PublishWorld,
  name: PublishName,
  code: string,
  version: number,
  act: Act,
  body: unknown = {},
): Promise<request.Response> {
  return w.send(name, 'post', `${versionOf(code, version)}/${act}`, { body });
}

// The withdraw with any body (the reason tests send bodies that are not { reason }).
function withdrawWith(
  w: PublishWorld,
  name: PublishName | null,
  body: unknown,
  code: string = CODE,
  version: number | string = 2,
): Promise<request.Response> {
  return w.send(name, 'post', withdrawPath(code, version), { body });
}

// An answer with the state of a version.
function expectState(res: request.Response, code: string, version: number, state: string): void {
  expect(res.status, res.text).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.body).toStrictEqual({ driveCode: code, version, state });
}

// An error answer with exactly the code, the detail key and the request ID.
function expectCoded(
  res: request.Response,
  status: number,
  error: string,
  detail: { state?: string; version?: number } = {},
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

// The clock of the world moves on.
function later(w: PublishWorld, seconds: number): void {
  w.at((w.now().getTime() - T0) / 1000 + seconds);
}

async function recheckRowCount(w: PublishWorld): Promise<number> {
  return w.central(async (c) => {
    const result = await c.query<{ n: number }>(
      'select count(*)::int as n from public.drive_config_recheck',
    );
    return result.rows[0]?.n ?? -1;
  });
}

function readyDrives(w: PublishWorld): Promise<unknown> {
  return listReadyDrives(w.appDb());
}

// A refused withdraw changes nothing: the 4 tables, the audit counts and the ready drives.
async function expectRefused(
  w: PublishWorld,
  send: () => Promise<request.Response>,
  check: (res: request.Response) => void,
): Promise<void> {
  const before = await w.snapshot();
  const ready = await readyDrives(w);
  const res = await send();
  check(res);
  await w.nothingChanged(before);
  expect(await readyDrives(w)).toStrictEqual(ready);
}

// The 3 withdraw columns of a row.
function withdrawColumns(row: Row | undefined): unknown[] {
  return [row?.withdrawn_by, row?.withdrawn_at, row?.withdrawal_reason];
}

// 1 version entry of the version list answer.
interface Entry {
  version: number;
  state: string;
  withdrawnBy: unknown;
  withdrawnAt: unknown;
  withdrawalReason: unknown;
}

function entryOf(res: request.Response, version: number): Entry | undefined {
  return (res.body as { versions: Entry[] }).versions.find((entry) => entry.version === version);
}

function withdrawFields(entry: Partial<Entry> | undefined): unknown {
  return {
    withdrawnBy: entry?.withdrawnBy,
    withdrawnAt: entry?.withdrawnAt,
    withdrawalReason: entry?.withdrawalReason,
  };
}

const NO_WITHDRAW = { withdrawnBy: null, withdrawnAt: null, withdrawalReason: null };

// The drive entry of kp_cons_2024 in the drive list.
async function driveEntry(w: PublishWorld, name: PublishName): Promise<Record<string, unknown>> {
  const res = await w.send(name, 'get', DRIVES);
  expect(res.status).toBe(200);
  const drive = (res.body as { drives: Record<string, unknown>[] }).drives.find(
    (entry) => entry.driveCode === CODE,
  );
  if (drive === undefined) throw new Error('no drive entry');
  return drive;
}

// Sets the state of the drive database of kp_cons_2024, as the superuser with an audit context.
function setDriveState(w: PublishWorld, state: 'failed' | 'ready'): Promise<void> {
  return w.central(async (c) => {
    await c.query('begin');
    try {
      await c.query(
        "select set_config('prb.actor_role', 'system', true), set_config('prb.actor_id', 'staff-test', true), set_config('prb.reason', 'test', true)",
      );
      await c.query('update public.drive_database set state = $1 where drive_code = $2', [
        state,
        CODE,
      ]);
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

describe('the withdraw of an approved version', () => {
  it('TC-R1-56-01 withdraw of an approved version writes the row and the audit rows', async () => {
    const w = world();
    await w.g2();
    const sa3 = w.account('SA3').account;
    await w.cookie('SA3');
    const before = await rowOf(w, CODE, 2);
    const ready = await readyDrives(w);
    expect(ready).toStrictEqual(
      expect.arrayContaining([expect.objectContaining({ driveCode: CODE, version: 1 })]),
    );
    const counts = await w.auditCounts();

    const res = await w.withdrawAs('SA3', 2, R1);
    expectState(res, CODE, 2, 'withdrawn');

    const row = await rowOf(w, CODE, 2);
    expect(row).toMatchObject({
      state: 'withdrawn',
      withdrawn_by: sa3.id,
      withdrawal_reason: R1,
      prepared_by: before?.prepared_by,
      decided_by: before?.decided_by,
      content_hash: before?.content_hash,
      published_by: null,
      refusal_reason: null,
    });
    expect(before?.prepared_by).toBe(w.account('SA1').account.id);
    expect(before?.decided_by).toBe(w.account('SA2').account.id);
    expect((row?.withdrawn_at as Date).toISOString()).toBe(w.now().toISOString());

    expect((await w.auditCounts()).event - counts.event).toBe(1);
    const events = await eventsFor(w, ACTION, CODE, 2);
    expect(events).toHaveLength(1);
    const [event] = events as [Row];
    expect(event).toMatchObject({
      action: ACTION,
      object_type: 'drive_config',
      object_id: `${CODE}/2`,
      old_value: { state: 'approved' },
      new_value: { state: 'withdrawn' },
      reason: R1,
    });
    expectActor(event, sa3, IPA, res);
    const changes = (await w.auditChanges('drive_config_publish')).filter(
      (change) => String(change.txid) === String(event.txid),
    );
    expect(changes.length).toBeGreaterThanOrEqual(1);
    for (const change of changes) {
      expect(change).toMatchObject({ db_user: 'prb_admin', request_id: event.request_id });
    }
    await expectChain(w);

    expect(await rowOf(w, CODE, 1)).toMatchObject({ state: 'published' });
    expect(await readyDrives(w)).toStrictEqual(ready);
    expect(w.fake.calls).toStrictEqual([]);
    expect(await recheckRowCount(w)).toBe(0);
  });

  it('TC-R1-56-02 the preparer or the approver can withdraw; 1 person is enough', async () => {
    const w = world();
    for (const name of ['SA1', 'SA2'] as const) {
      await w.reset();
      await w.g2();
      // The reset keeps the audit log: count the new events.
      const before = (await eventsFor(w, ACTION, CODE, 2)).length;
      const res = await w.withdrawAs(name, 2, R1);
      expectState(res, CODE, 2, 'withdrawn');
      expect(res.text).not.toContain('approver_is_preparer');
      expect(await rowOf(w, CODE, 2)).toMatchObject({
        withdrawn_by: w.account(name).account.id,
      });
      expect(await eventsFor(w, ACTION, CODE, 2)).toHaveLength(before + 1);
    }
  });

  it('TC-R1-56-03 a withdrawn version is not in progress; the read routes give the 3 fields', async () => {
    const w = world();
    await w.g2();
    const sa3 = w.account('SA3').account;
    // (a)
    expectCoded(await post(w, 'SA1', CODE, 3, 'prepare'), 409, 'version_in_progress', {
      version: 2,
    });
    // (b)
    later(w, 60);
    expectState(await w.withdrawAs('SA3', 2, R1), CODE, 2, 'withdrawn');
    const at = w.now().toISOString();
    // (c)
    expect(await driveEntry(w, 'SA1')).toMatchObject({ inProgress: null, publishedVersion: 1 });
    const list = await w.send('SA1', 'get', versionsOf(CODE));
    expect(list.status).toBe(200);
    expect(entryOf(list, 2)?.state).toBe('withdrawn');
    const fields = {
      withdrawnBy: { id: sa3.id, name: SA3_NAME },
      withdrawnAt: at,
      withdrawalReason: R1,
    };
    expect(withdrawFields(entryOf(list, 2))).toStrictEqual(fields);
    expect(withdrawFields(entryOf(list, 3))).toStrictEqual(NO_WITHDRAW);
    expect(withdrawFields(entryOf(list, 1))).toStrictEqual(NO_WITHDRAW);
    const view2 = await w.send('SA1', 'get', versionOf(CODE, 2));
    expect(view2.status).toBe(200);
    expect(withdrawFields(view2.body as Entry)).toStrictEqual(fields);
    const view1 = await w.send('SA1', 'get', versionOf(CODE, 1));
    expect(withdrawFields(view1.body as Entry)).toStrictEqual(NO_WITHDRAW);
    // (d)
    expectState(await post(w, 'SA1', CODE, 3, 'prepare'), CODE, 3, 'prepared');
    expect((await driveEntry(w, 'SA1')).inProgress).toStrictEqual({
      version: 3,
      state: 'prepared',
    });
  });

  it('TC-R1-56-04 a withdrawn version needs a new 2-person approval', async () => {
    const w = world();
    await w.g2();
    const sa1 = w.account('SA1').account;
    const contentHash = await w.hashOf(CODE, 2);
    const oldPreparedAt = (await rowOf(w, CODE, 2))?.prepared_at as Date;
    expectState(await w.withdrawAs('SA3', 2, R1), CODE, 2, 'withdrawn');
    // (a)
    for (const [name, act, body] of [
      ['SA2', 'approve', { contentHash }],
      ['SA1', 'publish', {}],
      ['SA2', 'refuse', { reason: 'The order is not signed' }],
    ] as const) {
      await w.cookie(name);
      await expectRefused(
        w,
        () => post(w, name, CODE, 2, act, body),
        (res) => {
          expectCoded(res, 409, 'invalid_state', { state: 'withdrawn' }, act);
        },
      );
    }
    // (b)
    later(w, 60);
    expectState(await post(w, 'SA1', CODE, 2, 'prepare'), CODE, 2, 'prepared');
    const row = await rowOf(w, CODE, 2);
    expect(row).toMatchObject({
      state: 'prepared',
      prepared_by: sa1.id,
      decided_by: null,
      decided_at: null,
      withdrawn_by: null,
      withdrawn_at: null,
      withdrawal_reason: null,
    });
    expect((row?.prepared_at as Date).toISOString()).toBe(w.now().toISOString());
    expect((row?.prepared_at as Date).getTime()).not.toBe(oldPreparedAt.getTime());
    const prepared = await eventsFor(w, 'drive_config.prepared', CODE, 2);
    expect(prepared.at(-1)).toMatchObject({ old_value: { state: 'withdrawn' } });
    const list = await w.send('SA1', 'get', versionsOf(CODE));
    expect(withdrawFields(entryOf(list, 2))).toStrictEqual(NO_WITHDRAW);
    // (c)
    expectError(
      await post(w, 'SA1', CODE, 2, 'approve', { contentHash }),
      403,
      'approver_is_preparer',
    );
    // (d)
    expectState(await post(w, 'SA3', CODE, 2, 'approve', { contentHash }), CODE, 2, 'approved');
    // (e)
    const published = await post(w, 'SA1', CODE, 2, 'publish');
    expect(published.status, published.text).toBe(200);
    expect((published.body as { state: string }).state).toBe('awaiting_recheck');
  });

  it('TC-R1-56-05 the reason: limits, no trim, Bengali (Review Focus line 4)', async () => {
    const w = world();
    await w.g2();
    await w.cookie('SA3');
    const refused: [string, unknown, number, string][] = [
      ['a', {}, 422, 'reason_required'],
      ['b', { reason: '' }, 422, 'reason_required'],
      ['c', { reason: ' \n\t ' }, 422, 'reason_required'],
      ['f', { reason: 'ক'.repeat(1001) }, 422, 'reason_too_long'],
      ['g', { reason: 5 }, 400, 'bad_request'],
      ['h', { reason: null }, 400, 'bad_request'],
      ['i', { reason: ['x'] }, 400, 'bad_request'],
      ['j', { reason: 'x', state: 'withdrawn' }, 400, 'bad_request'],
    ];
    for (const [label, body, status, error] of refused) {
      await expectRefused(
        w,
        () => withdrawWith(w, 'SA3', body),
        (res) => {
          expectCoded(res, status, error, {}, label);
        },
      );
    }
    // (l)
    await expectRefused(
      w,
      () =>
        w.send('SA3', 'post', withdrawPath(CODE, 2), {
          body: 'not json',
          headers: { 'Content-Type': 'application/json' },
        }),
      (res) => {
        expectCoded(res, 400, 'bad_request', {}, 'l');
      },
    );
    expect(await w.auditEvents(ACTION)).toStrictEqual([]);

    // (d) 1 code point; (e) 1000 code points; (k) spaces and Bengali text, not trimmed.
    const accepted: [string, string][] = [
      ['d', 'x'],
      ['e', 'ক'.repeat(1000)],
      ['k', '  বিজ্ঞাপন বাতিল, Order 7/2026  '],
    ];
    for (const [label, reason] of accepted) {
      await w.reset();
      await w.g2();
      expectState(await w.withdrawAs('SA3', 2, reason), CODE, 2, 'withdrawn');
      const bytes = Buffer.from(reason, 'utf8');
      const row = await rowOf(w, CODE, 2);
      const event = (await eventsFor(w, ACTION, CODE, 2)).at(-1);
      expect(Buffer.from(row?.withdrawal_reason as string, 'utf8').equals(bytes), label).toBe(true);
      expect(Buffer.from(event?.reason as string, 'utf8').equals(bytes), label).toBe(true);
      expect(Array.from(row?.withdrawal_reason as string)).toHaveLength(Array.from(reason).length);
      if (label === 'k') {
        const list = await w.send('SA3', 'get', versionsOf(CODE));
        expect(list.headers['content-type']).toBe('application/json; charset=utf-8');
        expect(list.text).toContain(reason);
        expect(list.text).not.toContain('\\u09');
      }
    }
  });

  it('TC-R1-56-06 only an approved version; the input order', async () => {
    const w = world();
    const refuse = async (code: string, version: number, state: string): Promise<void> => {
      await w.cookie('SA3');
      await expectRefused(
        w,
        () => w.withdrawAs('SA3', version, R1, code),
        (res) => {
          expectCoded(res, 409, 'invalid_state', { state }, `${code}/${String(version)} ${state}`);
        },
      );
    };
    // recorded, prepared, refused
    await w.g1();
    await refuse(CODE, 3, 'recorded');
    await w.prepareAs('SA1', WBP_SI, 1);
    await refuse(WBP_SI, 1, 'prepared');
    expect(
      (await post(w, 'SA2', WBP_SI, 1, 'refuse', { reason: 'The order is not signed' })).status,
    ).toBe(200);
    await refuse(WBP_SI, 1, 'refused');
    // awaiting_recheck, published, recheck_refused
    await w.reset();
    await w.g3();
    await refuse(CODE, 2, 'awaiting_recheck');
    await refuse(CODE, 1, 'published');
    expect(
      (await post(w, 'PA1', CODE, 2, 'recheck/refuse', { reason: 'The fee row does not match' }))
        .status,
    ).toBe(200);
    await refuse(CODE, 2, 'recheck_refused');
    // superseded
    await w.reset();
    await w.g3();
    expect(
      (await post(w, 'PA1', CODE, 2, 'recheck/approve', { reason: 'Checked with the order' }))
        .status,
    ).toBe(200);
    await refuse(CODE, 1, 'superseded');
    // withdrawn
    await w.reset();
    await w.g2();
    expectState(await w.withdrawAs('SA3', 2, R1), CODE, 2, 'withdrawn');
    await refuse(CODE, 2, 'withdrawn');

    // The path and the query.
    const start = (await w.statementLog()).length;
    const cases: [string, string | number, string, number, string][] = [
      ['version 7', 7, CODE, 404, 'version_not_found'],
      ['02', '02', CODE, 400, 'bad_request'],
      ['0', '0', CODE, 400, 'bad_request'],
      ['1000000', '1000000', CODE, 400, 'bad_request'],
      ['abc', 'abc', CODE, 400, 'bad_request'],
      ['zz99', 2, 'zz99', 404, 'drive_not_found'],
      ["'--", 2, "kp_cons_2024'--", 404, 'drive_not_found'],
    ];
    for (const [label, version, code, status, error] of cases) {
      await expectRefused(
        w,
        () => withdrawWith(w, 'SA3', { reason: R1 }, code, version),
        (res) => {
          expectCoded(res, status, error, {}, label);
        },
      );
    }
    for (const record of logRecords((await w.statementLog()).slice(start))) {
      expect(record.text).not.toContain("'--");
    }
    await w.reset();
    await w.g2();
    await w.cookie('SA3');
    await expectRefused(
      w,
      () => w.send('SA3', 'post', `${withdrawPath(CODE, 2)}?force=1`, { body: { reason: R1 } }),
      (res) => {
        expectCoded(res, 400, 'bad_request', {}, 'force');
      },
    );
    expect(await w.auditEvents(ACTION)).toHaveLength(1);
  });

  it('TC-R1-56-07 a drive that is not ready does not stop the withdraw', async () => {
    const w = world();
    await w.g2();
    await setDriveState(w, 'failed');
    try {
      expectState(await w.withdrawAs('SA3', 2, R1), CODE, 2, 'withdrawn');
      expect(await eventsFor(w, ACTION, CODE, 2)).toHaveLength(1);
      expectCoded(await post(w, 'SA1', CODE, 3, 'prepare'), 409, 'drive_not_ready');
    } finally {
      await setDriveState(w, 'ready');
    }
  });
});

describe('the security of route 13', () => {
  it('TC-R1-56-08 the permission config.publish is checked on the server', async () => {
    const w = world();
    await w.g2();
    const pu1 = w.account('PU1').account;
    await w.pg.guardOff(CENTRAL, (c) =>
      c.query(
        "insert into public.staff_permission_grant (id, account_id, code, drive_code, granted_at) values (gen_random_uuid(), $1, 'config.publish', $2, now())",
        [pu1.id, CODE],
      ),
    );
    const names: PublishName[] = ['SN', 'VO1', 'SM', 'PA1', 'PU1'];
    for (const name of names) await w.cookie(name);
    const hash = await w.hashOf(CODE, 2);
    const cases: [PublishName | null, number, string][] = [
      [null, 401, 'unauthorized'],
      ['SN', 401, 'unauthorized'],
      ['VO1', 401, 'unauthorized'],
      ['SM', 403, 'password_change_required'],
      ['PA1', 403, 'forbidden'],
      ['PU1', 403, 'forbidden'],
    ];
    for (const [name, status, error] of cases) {
      await expectRefused(
        w,
        () => withdrawWith(w, name, { reason: R1 }),
        (res) => {
          expectCoded(res, status, error, {}, String(name));
          for (const text of ['config.publish', 'approved', hash, 'RINA DAS', SA3_NAME]) {
            expect(res.text, `${String(name)} ${text}`).not.toContain(text);
          }
          expect(res.text).not.toMatch(/[0-9a-f]{64}/);
        },
      );
    }
  });

  it('TC-R1-56-09 no ID from the browser; Origin and Content-Type; SQL text in the reason', async () => {
    const w = world();
    await w.g2();
    const sa1 = w.account('SA1').account;
    const sa3 = w.account('SA3').account;
    await w.cookie('SA3');
    // (a), (b)
    for (const origin of ['https://evil.example.test', null]) {
      await expectRefused(
        w,
        () => w.send('SA3', 'post', withdrawPath(CODE, 2), { body: { reason: R1 }, origin }),
        (res) => {
          expectError(res, 403, 'forbidden');
        },
      );
    }
    // (c)
    await expectRefused(
      w,
      () =>
        w.send('SA3', 'post', withdrawPath(CODE, 2), {
          body: JSON.stringify({ reason: R1 }),
          headers: { 'Content-Type': 'text/plain' },
        }),
      (res) => {
        expectError(res, 415, 'unsupported_media_type');
      },
    );
    // (d)
    for (const key of ['actorId', 'withdrawnBy', 'withdrawnAt', 'state']) {
      await expectRefused(
        w,
        () => withdrawWith(w, 'SA3', { reason: R1, [key]: key === 'state' ? 'withdrawn' : sa1.id }),
        (res) => {
          expectCoded(res, 400, 'bad_request', {}, key);
        },
      );
    }
    // (e)
    const res = await w.send('SA3', 'post', withdrawPath(CODE, 2), {
      body: { reason: R1 },
      headers: { 'X-Actor-Id': sa1.id, 'X-Staff-Role': 'prb_admin' },
    });
    expectState(res, CODE, 2, 'withdrawn');
    expect(await rowOf(w, CODE, 2)).toMatchObject({ withdrawn_by: sa3.id });
    expect((await eventsFor(w, ACTION, CODE, 2))[0]).toMatchObject({
      actor_id: sa3.id,
      actor_role: 'super_admin',
    });
    // (f)
    await w.reset();
    await w.g2();
    const start = (await w.statementLog()).length;
    expectState(await w.withdrawAs('SA3', 2, INJECTED_REASON), CODE, 2, 'withdrawn');
    const exists = await w.central(async (c) => {
      const result = await c.query<{ r: string | null }>(
        "select to_regclass('public.drive_config_publish')::text as r",
      );
      return result.rows[0]?.r ?? null;
    });
    expect(exists).not.toBeNull();
    expect((await rowOf(w, CODE, 2))?.withdrawal_reason).toBe(INJECTED_REASON);
    expect((await eventsFor(w, ACTION, CODE, 2)).at(-1)?.reason).toBe(INJECTED_REASON);
    for (const record of logRecords((await w.statementLog()).slice(start))) {
      if (record.kind !== 'DETAIL') expect(record.text).not.toContain('drop table');
    }
  });

  it('TC-R1-56-10 the change and the audit event are 1 transaction; no technical detail', async () => {
    const w = world();
    const failures: [string, () => Promise<void>, () => Promise<void>][] = [
      [
        'a',
        async () => {
          await w.central(async (c) => {
            await c.query(
              "create function public.test_block_withdraw() returns trigger language plpgsql as $$ begin raise exception using errcode = '42501'; end $$",
            );
            await c.query(
              "create trigger test_block_withdraw before insert on public.audit_event for each row when (new.action = 'drive_config.withdrawn') execute function public.test_block_withdraw()",
            );
          });
        },
        async () => {
          await w.central(async (c) => {
            await c.query('drop trigger test_block_withdraw on public.audit_event');
            await c.query('drop function public.test_block_withdraw()');
          });
        },
      ],
      [
        'b',
        async () => {
          await w.central((c) =>
            c.query(
              'revoke update (withdrawn_by, withdrawn_at, withdrawal_reason) on public.drive_config_publish from prb_app',
            ),
          );
        },
        async () => {
          await w.central((c) =>
            c.query(
              'grant update (withdrawn_by, withdrawn_at, withdrawal_reason) on public.drive_config_publish to prb_app',
            ),
          );
        },
      ],
    ];
    for (const [label, setUp, tearDown] of failures) {
      await w.reset();
      await w.g2();
      await w.cookie('SA3');
      const logStart = w.M.logs.lines.length;
      const changes = (await w.auditChanges('drive_config_publish')).length;
      await setUp();
      let res: request.Response;
      try {
        res = await w.withdrawAs('SA3', 2, R1);
      } finally {
        await tearDown();
      }
      expectCoded(res, 500, 'internal_error', {}, label);
      for (const text of ['42501', 'drive_config_publish', 'audit_event', 'update']) {
        expectNotInText(res.text, text, `${label} ${text}`);
      }
      expect(res.text).not.toMatch(/\bat /);
      const lines = eventsOf(w.M, 'config_publish_failed').filter(
        (line) => line.requestId === res.headers['x-request-id'],
      );
      expect(lines, label).toHaveLength(1);
      expect(lines[0]).toMatchObject({ errorCode: '42501', driveCode: CODE, version: 2 });
      for (const line of w.M.logs.lines.slice(logStart)) expect(line).not.toContain(R1);
      const row = await rowOf(w, CODE, 2);
      expect(row?.state).toBe('approved');
      expect(withdrawColumns(row)).toStrictEqual([null, null, null]);
      if (label === 'a') {
        expect((await w.auditChanges('drive_config_publish')).length).toBe(changes);
      }
      expect(await w.auditEvents(ACTION)).toStrictEqual([]);
      expectCoded(await post(w, 'SA1', CODE, 3, 'prepare'), 409, 'version_in_progress', {
        version: 2,
      });
    }
  });
});
