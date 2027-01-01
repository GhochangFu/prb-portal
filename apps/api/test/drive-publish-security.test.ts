// The security of the routes of the configuration publish (R1-29, design §10, §16): the new
// permission codes cannot be granted; each route checks the login and the permission on the
// server; no route takes an ID, a state or a content from the browser; each input goes to
// PostgreSQL as a parameter; the Origin and the Content-Type checks of R1-07; the API never writes
// a version row or a test set row; a database error or a port error shows no detail; and a role
// change counts at the next request.
import { CODE, recheckTestApplications } from '@prb/drive-config/test-support';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  DRIVES,
  compareOf,
  usePublishWorld,
  versionOf,
  versionsOf,
  type PublishName,
  type PublishWorld,
} from './publish-world.js';
import {
  CONSOLE_ORIGIN,
  STAFF,
  eventsOf,
  expectError,
  grantRows,
  type Row,
} from './staff-world.js';
import { expectNotInText } from './helpers.js';

const world = usePublishWorld();

const SI = 'kp_si_2023';
const EVIL_ORIGIN = 'https://evil.example.test';
const INJECTED_REASON = "x'); drop table drive_config_publish; --";
const NEW_CODES = ['config.publish', 'config.read', 'corrigendum.approve'] as const;

type Act = 'prepare' | 'approve' | 'refuse' | 'publish' | 'recheck/approve' | 'recheck/refuse';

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

// The records of a PostgreSQL server log (prefix `%m [%p] `): a record starts at a line with
// `[<pid>] <LEVEL>:` and has the continuation lines after it. kind is the level word (LOG, DETAIL,
// STATEMENT, ERROR, ...).
function logRecords(log: string): { kind: string; text: string }[] {
  const out: { kind: string; text: string }[] = [];
  for (const line of log.split('\n')) {
    const start = /\[\d+\] ([A-Z]+):\s/.exec(line);
    const last = out[out.length - 1];
    if (start !== null) out.push({ kind: start[1] ?? '', text: line });
    else if (last !== undefined) last.text += `\n${line}`;
  }
  return out;
}

// The statement records of a log: each record but the DETAIL records (the DETAIL records hold the
// bound parameters of a statement).
function statementsOf(log: string): string[] {
  return logRecords(log)
    .filter((record) => record.kind !== 'DETAIL')
    .map((record) => record.text);
}

// The routes of the configuration publish (11 of R1-29, route 12 of R1-55, route 13 of R1-56), in G3 with kp_si_2023 version 2 prepared by SA3.
interface RouteCase {
  n: number;
  method: 'get' | 'post';
  path: string;
  body?: (w: PublishWorld) => Promise<unknown>;
}

const ROUTES: RouteCase[] = [
  { n: 1, method: 'get', path: DRIVES },
  { n: 2, method: 'get', path: versionsOf(CODE) },
  { n: 3, method: 'get', path: versionOf(CODE, 2) },
  { n: 4, method: 'get', path: compareOf(CODE, 'from=1&to=2') },
  { n: 5, method: 'post', path: actOf(CODE, 3, 'prepare'), body: () => Promise.resolve({}) },
  {
    n: 6,
    method: 'post',
    path: actOf(SI, 2, 'approve'),
    body: async (w) => ({ contentHash: await w.hashOf(SI, 2) }),
  },
  {
    n: 7,
    method: 'post',
    path: actOf(SI, 2, 'refuse'),
    body: () => Promise.resolve({ reason: 'The order is not signed' }),
  },
  { n: 8, method: 'post', path: actOf(CODE, 2, 'publish'), body: () => Promise.resolve({}) },
  { n: 9, method: 'get', path: `${versionOf(CODE, 2)}/recheck` },
  {
    n: 10,
    method: 'post',
    path: actOf(CODE, 2, 'recheck/approve'),
    body: () => Promise.resolve({ reason: 'Checked with the corrigendum order' }),
  },
  {
    n: 11,
    method: 'post',
    path: actOf(CODE, 2, 'recheck/refuse'),
    body: () => Promise.resolve({ reason: 'The fee row does not match the order' }),
  },
  { n: 12, method: 'get', path: `${versionOf(CODE, 2)}/recheck/export?list=fee_changes` },
  {
    n: 13,
    method: 'post',
    path: `${versionOf(SI, 2)}/withdraw`,
    body: () => Promise.resolve({ reason: 'The advertisement is cancelled by order 7/2026' }),
  },
];

describe('permissions', () => {
  it('TC-R1-29-03 the new codes cannot be granted', async () => {
    const w = world();
    const pu1 = w.account('PU1').account;
    const pa1 = w.account('PA1').account;
    await w.cookie('SA1');
    const before = await w.auditCounts();
    const grantsBefore = [await grantRows(w, pu1.id), await grantRows(w, pa1.id)];
    for (const [target, error] of [
      [pu1.id, 'permission_not_allowed'],
      [pa1.id, 'role_takes_no_grants'],
    ] as const) {
      for (const code of NEW_CODES) {
        const res = await w.send('SA1', 'post', `${STAFF}/${target}/permissions`, {
          body: { code, driveCode: CODE, reason: 'test' },
        });
        expect(res.status, `${code} ${res.text}`).toBe(422);
        expectError(res, 422, error);
      }
    }
    expect([await grantRows(w, pu1.id), await grantRows(w, pa1.id)]).toStrictEqual(grantsBefore);
    expect(await w.auditCounts()).toStrictEqual(before);
  });

  it.each(ROUTES)(
    'TC-R1-29-55 each route checks the login and the permission: route $n $method $path',
    async ({ n, method, path, body }) => {
      const w = world();
      await w.g3();
      await w.recordEdited(SI, 2, (config) => {
        config.closesAt = '2023-09-22T23:59:59+05:30';
      });
      await w.prepareAs('SA3', SI, 2);
      const sent = body === undefined ? undefined : await body(w);
      const names: PublishName[] = ['SN', 'VO1', 'SM', 'PU1', 'PA1', 'SA1'];
      for (const name of names) await w.cookie(name);
      const before = await w.snapshot();

      const send = (name: PublishName | null): Promise<request.Response> =>
        w.send(name, method, path, sent === undefined ? {} : { body: sent });
      const cases: [PublishName | null, number, string][] = [
        [null, 401, 'unauthorized'],
        ['SN', 401, 'unauthorized'],
        ['VO1', 401, 'unauthorized'],
        ['SM', 403, 'password_change_required'],
        ['PU1', 403, 'forbidden'],
      ];
      if ((n >= 5 && n <= 8) || n === 13) cases.push(['PA1', 403, 'forbidden']);
      if (n === 10 || n === 11) cases.push(['SA1', 403, 'forbidden']);
      for (const [name, status, error] of cases) {
        const res = await send(name);
        expect(res.status, `${String(name)} ${res.text}`).toBe(status);
        expectError(res, status, error);
        expect(Object.keys(res.body as object).sort(), String(name)).toStrictEqual([
          'error',
          'requestId',
        ]);
      }
      await w.nothingChanged(before);
    },
  );
});

describe('input from the browser', () => {
  it('TC-R1-29-56 no ID, state or content from the browser', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    const contentHash = await w.hashOf(CODE, 2);
    const sa1 = w.account('SA1').account;
    const sa2 = w.account('SA2').account;
    const sa3 = w.account('SA3').account;
    await w.cookie('SA2');

    // (a)
    const extras: Record<string, unknown>[] = [
      { actorId: sa3.id },
      { preparedBy: sa3.id },
      { decidedBy: sa3.id },
      { state: 'published' },
      { content: '{}' },
      { role: 'prb_admin' },
    ];
    let before = await w.snapshot();
    for (const extra of extras) {
      const res = await post(w, 'SA2', CODE, 2, 'approve', { contentHash, ...extra });
      expect(res.status, `${Object.keys(extra).join()} ${res.text}`).toBe(400);
      expectError(res, 400, 'bad_request');
    }
    await w.nothingChanged(before);

    // (b)
    const res = await w.send('SA2', 'post', actOf(CODE, 2, 'approve'), {
      body: { contentHash },
      headers: { 'X-Actor-Id': sa3.id, 'X-Staff-Role': 'prb_admin' },
    });
    expect(res.status, res.text).toBe(200);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'approved', decided_by: sa2.id });
    const events = await eventsFor(w, 'drive_config.approved', CODE, 2);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actor_id: sa2.id, actor_role: 'super_admin' });

    // (c)
    await w.cookie('SA1');
    before = await w.snapshot();
    const query = await w.send('SA1', 'post', `${actOf(CODE, 3, 'prepare')}?actor=${sa1.id}`, {
      body: {},
    });
    expectError(query, 400, 'bad_request');
    await w.nothingChanged(before);
  });

  it('TC-R1-29-56 (d) a reason that is not a string gives 400 on the re-check routes', async () => {
    const w = world();
    await w.g3();
    await w.cookie('PA1');
    const before = await w.snapshot();
    for (const act of ['recheck/approve', 'recheck/refuse'] as const) {
      for (const reason of [null, 5, true, ['x'], { text: 'x' }]) {
        const res = await post(w, 'PA1', CODE, 2, act, { reason });
        expect(res.status, `${act} ${JSON.stringify(reason)} ${res.text}`).toBe(400);
        expectError(res, 400, 'bad_request');
      }
    }
    await w.nothingChanged(before);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'awaiting_recheck' });
  });

  it('TC-R1-29-56 (e) a reason that is not a string gives 400 on prepare, approve, refuse and publish', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    await w.cookie('SA2');
    const contentHash = await w.hashOf(CODE, 2);
    const before = await w.snapshot();
    for (const reason of [null, 5, true, ['x'], { text: 'x' }]) {
      const label = JSON.stringify(reason);
      const answers = [
        await post(w, 'SA2', CODE, 3, 'prepare', { reason }),
        await post(w, 'SA2', CODE, 2, 'approve', { contentHash, reason }),
        await post(w, 'SA2', CODE, 2, 'refuse', { reason }),
        await post(w, 'SA2', CODE, 2, 'publish', { reason }),
      ];
      for (const res of answers) {
        expect(res.status, `${label} ${res.text}`).toBe(400);
        expectError(res, 400, 'bad_request');
      }
    }
    await w.nothingChanged(before);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'prepared' });
  });

  it('TC-R1-29-57 each input is a parameter', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    await w.cookie('SA2');
    const start = (await w.statementLog()).length;

    // (a)
    const refused = await post(w, 'SA2', CODE, 2, 'refuse', { reason: INJECTED_REASON });
    expect(refused.status, refused.text).toBe(200);
    const exists = await w.central(
      async (c) =>
        (
          await c.query<{ name: string | null }>(
            "select to_regclass('public.drive_config_publish')::text as name",
          )
        ).rows[0]?.name,
    );
    expect(exists).toBe('drive_config_publish');
    expect(await rowOf(w, CODE, 2)).toMatchObject({
      state: 'refused',
      refusal_reason: INJECTED_REASON,
    });
    const events = await eventsFor(w, 'drive_config.refused', CODE, 2);
    expect(events).toHaveLength(1);
    expect(events[0]?.reason).toBe(INJECTED_REASON);

    // (b)
    const forwarded = await w.send('SA2', 'get', versionsOf(CODE), { ip: "203.0.113.7'--" });
    expect(forwarded.status, forwarded.text).toBe(400);
    expectError(forwarded, 400, 'bad_request');
    // (c)
    expectError(
      await w.send('SA2', 'get', `${DRIVES}/kp_cons_2024;select%201/versions`),
      404,
      'drive_not_found',
    );
    // (d)
    expectError(
      await w.send('SA2', 'get', `${versionsOf(CODE)}/2%3Bselect%201`),
      400,
      'bad_request',
    );

    const log = (await w.statementLog()).slice(start);
    // The statement log is on: the refusal wrote the reason as a parameter of a statement.
    const records = logRecords(log);
    expect(records.some((record) => record.text.includes('refusal_reason'))).toBe(true);
    expect(
      records.some(
        (record) =>
          record.kind === 'DETAIL' && record.text.includes('drop table drive_config_publish'),
      ),
    ).toBe(true);
    for (const statement of statementsOf(log)) {
      expect(statement).not.toContain(INJECTED_REASON);
      expect(statement).not.toMatch(/drop table/i);
      expect(statement).not.toMatch(/;\s*select 1/i);
      expect(statement).not.toContain("203.0.113.7'--");
    }
  });
});

describe('Origin and Content-Type', () => {
  it('TC-R1-29-58 Origin and Content-Type', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    const contentHash = await w.hashOf(CODE, 2);
    await w.cookie('SA2');
    const before = await w.snapshot();
    const approve = (options: {
      origin?: string | null;
      body?: unknown;
      headers?: Record<string, string>;
    }): Promise<request.Response> =>
      w.send('SA2', 'post', actOf(CODE, 2, 'approve'), { body: { contentHash }, ...options });

    // (a), (b)
    expectError(await approve({ origin: EVIL_ORIGIN }), 403, 'forbidden');
    expectError(await approve({ origin: null }), 403, 'forbidden');
    await w.nothingChanged(before);
    // (c)
    const plain = await approve({
      body: JSON.stringify({ contentHash }),
      headers: { 'Content-Type': 'text/plain' },
    });
    expectError(plain, 415, 'unsupported_media_type');
    await w.nothingChanged(before);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'prepared' });

    // (d)
    const read = await w.send('SA2', 'get', versionsOf(CODE), { origin: EVIL_ORIGIN });
    expect(read.status, read.text).toBe(200);
    expect(read.headers['cache-control']).toBe('no-store');
    expect(read.headers['access-control-allow-origin']).toBeUndefined();
    const own = await w.send('SA2', 'get', versionsOf(CODE), { origin: CONSOLE_ORIGIN });
    expect(own.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('the version tables', () => {
  it('TC-R1-29-59 (b) the API never writes a version row or a test set row', async () => {
    const w = world();
    await w.g1();
    const read = (): Promise<{ versions: string[]; sets: string[]; changes: string[] }> =>
      w.central(async (c) => {
        const rows = (result: { rows: { row: string }[] }): string[] =>
          result.rows.map((row) => row.row);
        return {
          versions: rows(
            await c.query<{ row: string }>(
              'select t::text as row from public.drive_config_version t order by 1',
            ),
          ),
          sets: rows(
            await c.query<{ row: string }>(
              'select t::text as row from public.drive_config_test_set t order by 1',
            ),
          ),
          changes: rows(
            await c.query<{ row: string }>(
              "select t::text as row from public.audit_change t where table_name in ('drive_config_version', 'drive_config_test_set') order by 1",
            ),
          ),
        };
      });
    const before = await read();
    expect(before.versions.length).toBeGreaterThan(0);
    expect(before.sets.length).toBeGreaterThan(0);

    // The flow of TC-R1-29-51.
    const hash = await w.hashOf(CODE, 2);
    const steps: [PublishName, Act, unknown][] = [
      ['SA1', 'prepare', {}],
      ['SA2', 'approve', { contentHash: hash }],
      ['SA1', 'publish', {}],
      ['PA1', 'recheck/refuse', { reason: 'The fee row does not match the order' }],
      ['SA1', 'prepare', {}],
      ['SA3', 'approve', { contentHash: hash }],
      ['SA1', 'publish', {}],
      ['PA1', 'recheck/approve', { reason: 'Checked with the corrigendum order' }],
    ];
    for (const [name, act, body] of steps) {
      const res = await post(w, name, CODE, 2, act, body);
      expect(res.status, `${name} ${act} ${res.text}`).toBe(200);
    }
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'published' });

    expect(await read()).toStrictEqual(before);
    expect(await w.auditChanges('drive_config_version')).toStrictEqual([]);
    expect(await w.auditChanges('drive_config_test_set')).toStrictEqual([]);
  });
});

describe('errors', () => {
  it('TC-R1-29-61 a database error shows no detail', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    const contentHash = await w.hashOf(CODE, 2);
    await w.cookie('SA2');
    const before = await w.snapshot();
    await w.central((c) => c.query('revoke update on public.drive_config_publish from prb_app'));
    let res: request.Response;
    try {
      res = await post(w, 'SA2', CODE, 2, 'approve', { contentHash });
    } finally {
      await w.central((c) =>
        c.query(
          // The column grants of the migrations 0012 and 0023.
          'grant update (state, content_hash, prepared_by, prepared_at, decided_by, decided_at, refusal_reason, published_by, published_at, live_at, superseded_at, withdrawn_by, withdrawn_at, withdrawal_reason) on public.drive_config_publish to prb_app',
        ),
      );
    }
    expectError(res, 500, 'internal_error');
    for (const text of ['42501', 'drive_config', 'update', 'permission denied']) {
      expectNotInText(res.text, text);
    }
    expect(res.text).not.toMatch(/\bat /);

    const lines = eventsOf(w.M, 'config_publish_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      errorCode: '42501',
      requestId: res.headers['x-request-id'],
      driveCode: CODE,
      version: 2,
      // The account of the request is not a secret and not a value of an application.
      accountId: w.account('SA2').account.id,
    });
    const line = JSON.stringify(lines[0]);
    for (const text of [contentHash, 'drive_config_publish', 'permission denied', 'update ']) {
      expect(line, text).not.toContain(text);
    }
    await w.nothingChanged(before);
    expect(await eventsFor(w, 'drive_config.approved', CODE, 2)).toStrictEqual([]);
  });

  it('TC-R1-29-61 (port) a port error on the re-check approval shows no detail', async () => {
    const w = world();
    await w.g3();
    await w.cookie('PA1');
    const body = { reason: 'Checked with the corrigendum order' };

    // The port is not available: 503 recheck_unavailable.
    w.fake.failNext(1);
    let before = await w.snapshot();
    const unavailable = await post(w, 'PA1', CODE, 2, 'recheck/approve', body);
    expectError(unavailable, 503, 'recheck_unavailable');
    expect(unavailable.text).not.toContain('fake application source');
    const warn = eventsOf(w.M, 'recheck_unavailable');
    expect(warn).toHaveLength(1);
    expect(warn[0]).toMatchObject({
      driveCode: CODE,
      version: 2,
      requestId: unavailable.headers['x-request-id'],
    });
    await w.nothingChanged(before);

    // The port broke its contract (a late application is not there): 500 and the log line
    // recheck_port_invalid.
    const [a1] = recheckTestApplications();
    if (a1 === undefined) throw new Error('no test applications');
    w.fake.set(CODE, [...recheckTestApplications(), { ...a1, applicationId: 'A-0010' }]);
    const { fake } = w;
    const rows = vi.spyOn(fake, 'rows').mockResolvedValue([]);
    before = await w.snapshot();
    const invalid = await post(w, 'PA1', CODE, 2, 'recheck/approve', {
      ...body,
      includeLate: true,
    });
    rows.mockRestore();
    expectError(invalid, 500, 'internal_error');
    const error = eventsOf(w.M, 'recheck_port_invalid');
    expect(error).toHaveLength(1);
    expect(error[0]).toMatchObject({
      driveCode: CODE,
      version: 2,
      requestId: invalid.headers['x-request-id'],
    });
    const log = w.M.logs.lines.join('\n');
    for (const value of ['A-0001', 'A-0010', 'fake application source']) {
      expect(log, value).not.toContain(value);
      expect(invalid.text, value).not.toContain(value);
    }
    await w.nothingChanged(before);
    expect(eventsOf(w.M, 'config_publish_failed')).toStrictEqual([]);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'awaiting_recheck' });
  });

  it('TC-R1-29-62 a role change counts at the next request', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    const contentHash = await w.hashOf(CODE, 2);
    const sa2 = w.account('SA2').account;
    await w.cookie('SA3');
    const first = await w.send('SA2', 'get', versionsOf(CODE));
    expect(first.status, first.text).toBe(200);

    const role = await w.send('SA3', 'put', `${STAFF}/${sa2.id}/role`, {
      body: { role: 'prb_admin', reason: 'R1-29 test: role change' },
    });
    expect(role.status, role.text).toBe(200);

    // The same session of SA2 (R1-07 keeps the sessions at a role change).
    const before = await w.snapshot();
    expectError(await post(w, 'SA2', CODE, 2, 'approve', { contentHash }), 403, 'forbidden');
    await w.nothingChanged(before);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'prepared', decided_by: null });
    const again = await w.send('SA2', 'get', versionsOf(CODE));
    expect(again.status, again.text).toBe(200);
  });
});
