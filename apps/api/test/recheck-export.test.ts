// R1-55: route 12, the CSV download of a full re-check list (lead decisions D1 to D7): the file of
// each list, all entries in keyset batches of 1000, the order collate "C", the cell rules, the
// newest list in each state, the exact query and the input order, the permission on the server,
// the audit event before the first byte, and no file when the event cannot be written.
import { checkAuditChain } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import {
  CODE,
  editedVersionFiles,
  recheckTestApplications,
  type JsonObject,
} from '@prb/drive-config/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { BOM, dataRows, openGet, parseCsv } from './audit-csv.js';
import {
  usePublishWorld,
  versionOf,
  type PublishName,
  type PublishWorld,
} from './publish-world.js';
import {
  EXPORT_ACTION,
  copyOfA1,
  exportEvents,
  exportPath,
  gs,
  gx,
  listen,
  logRecords,
  newestRecheckId,
  statementsOf,
  valueOf,
  appSessions,
} from './recheck-export-world.js';
import { IPA, eventsOf, expectError } from './staff-world.js';
import { expectNotInText } from './helpers.js';

const world = usePublishWorld();

const FEE_HEADER =
  'application_id,status,channel,old_fee_paise,old_fee_code,new_fee_paise,new_fee_code,difference_paise\r\n';
const NOT_ELIGIBLE_HEADER = 'application_id,status,age_result,failed_rules\r\n';
const G3_FEE_LINES = [
  'A-0001,submitted,online,17000,,18000,,1000\r\n',
  'A-0003,submitted,online,17000,,18000,,1000\r\n',
  'A-0004,draft,online,17000,,18000,,1000\r\n',
  'A-0005,submitted,esahaj,19300,,20300,,1000\r\n',
];
const G3_FEE_FILE = `${BOM}${FEE_HEADER}${G3_FEE_LINES.join('')}`;
const FEE_FILE_NAME = 'attachment; filename="recheck-kp_cons_2024-v2-fee-changes.csv"';
const JSON_TYPE = 'application/json; charset=utf-8';

// K2A: kp_cons_2024 v1 as version 2 with maxYears 29 in the age band g_mf (as TC-R1-29-47).
function k2a(config: JsonObject): void {
  const age = (config.rules as JsonObject).age as JsonObject;
  const band = (age.bands as JsonObject[]).find((entry) => entry.id === 'g_mf');
  if (band === undefined) throw new Error('no age band g_mf');
  band.maxYears = 29;
}

// The body of an answer as text (a CSV answer has no parsed body in supertest).
function textOf(res: request.Response): string {
  return res.text;
}

// The 200 answer of a CSV file with the 4 headers and no cookie.
function expectFile(res: request.Response, disposition: string): void {
  expect(res.status, res.text).toBe(200);
  expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
  expect(res.headers['content-disposition']).toBe(disposition);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.headers['x-content-type-options']).toBe('nosniff');
  expect(res.headers['set-cookie']).toBeUndefined();
}

// A JSON error answer with no file header and no CSV byte.
function expectJsonError(res: request.Response, status: number, error: string): void {
  expectError(res, status, error);
  expect(res.headers['content-type']).toBe(JSON_TYPE);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.headers['content-disposition']).toBeUndefined();
  expect(res.text).not.toContain(BOM);
  expect(res.text).not.toMatch(/select/i);
  expect(res.text).not.toMatch(/\bat /);
}

function download(
  w: PublishWorld,
  name: PublishName | null,
  list: string,
  code?: string,
  version?: string,
): Promise<request.Response> {
  return w.send(name, 'get', exportPath(list, code, version));
}

// The new log text of the PostgreSQL server after `start`.
async function logSince(w: PublishWorld, start: number): Promise<string> {
  return (await w.statementLog()).slice(start);
}

describe('the file of a re-check list', () => {
  it('TC-R1-55-02 the fee list of G3 as a CSV file', async () => {
    const w = world();
    await w.g3();
    const res = await download(w, 'PA1', 'fee_changes');
    expectFile(res, FEE_FILE_NAME);
    expect(textOf(res)).toBe(G3_FEE_FILE);
    for (const value of ['Sk. Rahaman', 'শেখ রহমান', '1993-06-15', 'mobile', 'values']) {
      expect(textOf(res)).not.toContain(value);
    }
  });

  it('TC-R1-55-03 the not-eligible list of GA, and a list with 0 entries', async () => {
    const w = world();
    await w.replaceVersion(
      CODE,
      2,
      editedVersionFiles({ root: DEFAULT_DRIVES_ROOT, driveCode: CODE, version: 2, edit: k2a }),
    );
    await w.g3();
    const notEligible = await download(w, 'SA1', 'not_eligible');
    expectFile(notEligible, 'attachment; filename="recheck-kp_cons_2024-v2-not-eligible.csv"');
    expect(textOf(notEligible)).toBe(
      `${BOM}${NOT_ELIGIBLE_HEADER}A-0003,submitted,over_age,age\r\nA-0005,submitted,over_age,age\r\n`,
    );
    const fees = await download(w, 'SA1', 'fee_changes');
    expectFile(fees, FEE_FILE_NAME);
    expect(textOf(fees)).toBe(`${BOM}${FEE_HEADER}`);
    const events = await exportEvents(w);
    expect(events.map((event) => valueOf(event).rows)).toStrictEqual([2, 0]);
  });

  it('TC-R1-55-04 all 2500 entries in batches of 1000 with a keyset', async () => {
    const w = world();
    await gx(w);
    const page = await w.send('PA1', 'get', `${versionOf(CODE, 2)}/recheck`);
    expect(page.status, page.text).toBe(200);
    const body = page.body as { feeChangedCount: number; feeChanges: unknown[] };
    expect(body.feeChangedCount).toBe(2500);
    expect(body.feeChanges).toHaveLength(1000);

    await w.cookie('PA1');
    const start = (await w.statementLog()).length;
    const res = await download(w, 'PA1', 'fee_changes');
    expectFile(res, FEE_FILE_NAME);
    const rows = dataRows(textOf(res));
    expect(rows.map((row) => row[0])).toStrictEqual(
      Array.from({ length: 2500 }, (_, index) => `B-${String(index + 1).padStart(5, '0')}`),
    );
    expect(textOf(res).split('\r\n')[1001]?.startsWith('B-01001,')).toBe(true);

    const records = logRecords(await logSince(w, start));
    const reads = records
      .map((record, index) => ({ record, detail: records[index + 1] }))
      .filter(
        ({ record }) =>
          record.kind !== 'DETAIL' &&
          /from drive_config_recheck_item/.test(record.text) &&
          /order by application_id/.test(record.text),
      );
    expect(reads.length).toBeGreaterThanOrEqual(3);
    expect(reads.length).toBeLessThanOrEqual(4);
    for (const [index, { record, detail }] of reads.entries()) {
      expect(record.text).not.toMatch(/offset/i);
      const limit = /limit \$(\d+)/.exec(record.text);
      expect(limit, record.text).not.toBeNull();
      expect(detail?.kind).toBe('DETAIL');
      expect(detail?.text).toContain(`$${limit?.[1] ?? ''} = '1000'`);
      if (index > 0) expect(record.text).toMatch(/application_id collate "C" > /);
    }
    // No select of item rows of the request has no limit (the count is not an item read).
    for (const statement of statementsOf(await logSince(w, start))) {
      if (/select application_id[\s\S]*from drive_config_recheck_item/.test(statement)) {
        expect(statement).toMatch(/limit \$\d+/);
      }
    }
  });

  it('TC-R1-55-05 the order is collate "C", formula cells and RFC 4180 quotes', async () => {
    const w = world();
    await gs(w);
    const notEligible = await download(w, 'SA1', 'not_eligible');
    expect(notEligible.status, notEligible.text).toBe(200);
    expect(textOf(notEligible)).toContain(`"'=HYPERLINK(""http://evil.example"",""x"")"`);
    expect(dataRows(textOf(notEligible))).toStrictEqual([
      ["'-A1", 'submitted', `'=HYPERLINK("http://evil.example","x")`, "'@x;+y"],
      ['A-2', 'submitted', 'over_age', 'age;domicile_ur'],
    ]);
    const fees = await download(w, 'SA1', 'fee_changes');
    expect(fees.status, fees.text).toBe(200);
    expect(textOf(fees)).toContain('"a,""b"""');
    expect(dataRows(textOf(fees))).toStrictEqual([
      ['A-5', 'submitted', 'online', '', 'a,"b"', '2000', '', ''],
      ['B-4', 'draft', 'esahaj', '19300', '', '', "'＝1", ''],
      ['a-3', 'submitted', 'online', '17000', '', '16000', '', '-1000'],
    ]);
    for (const text of [textOf(notEligible), textOf(fees)]) {
      for (const row of parseCsv(text)) expect([4, 8]).toContain(row.length);
    }
    const page = await w.send('SA1', 'get', `${versionOf(CODE, 2)}/recheck`);
    expect(page.status, page.text).toBe(200);
    expect(page.body).toMatchObject({
      notEligible: [
        { applicationId: '-A1', ageResult: '=HYPERLINK("http://evil.example","x")' },
        { applicationId: 'A-2' },
      ],
    });
  });

  it('TC-R1-55-06 the newest list in each state; no list', async () => {
    const w = world();
    // (a)
    await w.g3();
    expect(textOf(await download(w, 'SA1', 'fee_changes'))).toBe(G3_FEE_FILE);
    // (b)
    const approved = await w.send('PA1', 'post', `${versionOf(CODE, 2)}/recheck/approve`, {
      body: { reason: 'Checked with the corrigendum order' },
    });
    expect(approved.status, approved.text).toBe(200);
    expect(textOf(await download(w, 'SA1', 'fee_changes'))).toBe(G3_FEE_FILE);

    // Version 1 (first publish) and version 3 (no publish row): no list.
    const before = await w.auditCounts();
    for (const version of ['1', '3']) {
      expectJsonError(
        await download(w, 'SA1', 'fee_changes', CODE, version),
        404,
        'recheck_not_found',
      );
    }
    expect(await w.auditCounts()).toStrictEqual(before);

    // (c)
    await w.reset();
    await w.g3();
    const refused = await w.send('PA1', 'post', `${versionOf(CODE, 2)}/recheck/refuse`, {
      body: { reason: 'The fee row does not match the order' },
    });
    expect(refused.status, refused.text).toBe(200);
    expect(textOf(await download(w, 'SA1', 'fee_changes'))).toBe(G3_FEE_FILE);

    // (d) the steps (a) and (b) of TC-R1-29-86: a new list with A-0008.
    await w.reset();
    await w.g3();
    w.fake.set(CODE, [...recheckTestApplications(), copyOfA1('A-0008')]);
    await w.publishAs('SA1', CODE, 2);
    const recheckId = await newestRecheckId(w);
    const fresh = await download(w, 'SA1', 'fee_changes');
    expect(dataRows(textOf(fresh)).map((row) => row[0])).toStrictEqual([
      'A-0001',
      'A-0003',
      'A-0004',
      'A-0005',
      'A-0008',
    ]);
    expect(valueOf((await exportEvents(w)).at(-1)).recheckId).toBe(recheckId);
  });
});

describe('the input of route 12', () => {
  const badRequests: [string, string][] = [
    ['(a) no query', `${versionOf(CODE, 2)}/recheck/export`],
    ['(b) an empty list', exportPath('')],
    ['(c) fee_change', exportPath('fee_change')],
    ['(d) NOT_ELIGIBLE', exportPath('NOT_ELIGIBLE')],
    ['(e) a repeated key', `${exportPath('fee_changes')}&list=fee_changes`],
    ['(f) an unknown key', `${exportPath('fee_changes')}&format=csv`],
    ['(g) List', `${versionOf(CODE, 2)}/recheck/export?List=fee_changes`],
    ['(h) a quote', exportPath('fee_changes%27--')],
    ['(l) version 02', exportPath('fee_changes', CODE, '02')],
    ['(l) version 0', exportPath('fee_changes', CODE, '0')],
    ['(l) version 1000000', exportPath('fee_changes', CODE, '1000000')],
    ['(l) version abc', exportPath('fee_changes', CODE, 'abc')],
  ];
  const noDrive: [string, string][] = [
    ['(i) zz99', exportPath('fee_changes', 'zz99')],
    ['(j) a quote in the code', exportPath('fee_changes', "kp_cons_2024'--")],
    ['(k) zz99 and a bad list', exportPath('bad', 'zz99')],
    ['(n) zz99 and version abc', exportPath('fee_changes', 'zz99', 'abc')],
  ];

  it.each([
    ...badRequests.map(([label, path]) => ({ label, path, status: 400, error: 'bad_request' })),
    {
      label: '(m) version 7',
      path: exportPath('fee_changes', CODE, '7'),
      status: 404,
      error: 'version_not_found',
    },
  ])('TC-R1-55-07 the exact query and the input order: $label', async ({ path, status, error }) => {
    const w = world();
    await w.g3();
    await w.cookie('SA1');
    const before = await w.auditCounts();
    const res = await w.send('SA1', 'get', path);
    expectJsonError(res, status, error);
    expect(await w.auditCounts()).toStrictEqual(before);
  });

  // The 4 cases of a drive that is not there run in 1 test: the server log is read 1 time before
  // and 1 time after them (a long log is slow to read). The test runs late in the file, when the
  // server log is long: in CI the 2 reads took more than the 60 s of vitest.config.ts (main run of
  // 0e45d030, 61 s). The test has its own limit of 180 s, as the other tests that read a long log.
  it('TC-R1-55-07 the exact query and the input order: (i), (j), (k), (n) no drive', async () => {
    const w = world();
    await w.g3();
    await w.cookie('SA1');
    const start = (await w.statementLog()).length;
    const before = await w.auditCounts();
    for (const [label, path] of noDrive) {
      const res = await w.send('SA1', 'get', path);
      expect(res.status, label).toBe(404);
      expectJsonError(res, 404, 'drive_not_found');
    }
    expect(await w.auditCounts()).toStrictEqual(before);
    const log = await logSince(w, start);
    for (const record of logRecords(log)) {
      expect(record.text).not.toContain('zz99');
      expect(record.text).not.toContain("'--");
    }
    for (const statement of statementsOf(log)) {
      expect(statement).not.toContain('drive_config_recheck');
    }
  }, 180_000);
});

describe('the permission of route 12', () => {
  it('TC-R1-55-08 the permission is checked on the server', async () => {
    const w = world();
    await w.g3();
    const pu1 = w.account('PU1').account;
    await w.pg.guardOff('prb_central', (c) =>
      c.query(
        "insert into public.staff_permission_grant (id, account_id, code, drive_code, granted_at) values (gen_random_uuid(), $1, 'config.read', $2, now())",
        [pu1.id, CODE],
      ),
    );
    const names: PublishName[] = ['SA1', 'PA1', 'PU1', 'VO1', 'SM', 'SN'];
    for (const name of names) await w.cookie(name);
    const before = await w.auditCounts();
    for (const name of ['SA1', 'PA1'] as const) {
      const res = await download(w, name, 'fee_changes');
      expectFile(res, FEE_FILE_NAME);
      expect(textOf(res), name).toBe(G3_FEE_FILE);
    }
    const refused: [PublishName | null, number, string][] = [
      [null, 401, 'unauthorized'],
      ['SN', 401, 'unauthorized'],
      ['VO1', 401, 'unauthorized'],
      ['SM', 403, 'password_change_required'],
      ['PU1', 403, 'forbidden'],
    ];
    for (const [name, status, error] of refused) {
      const res = await download(w, name, 'fee_changes');
      expectError(res, status, error);
      for (const text of ['A-000', 'application_id', 'config.read', 'rows']) {
        expect(res.text, `${String(name)} ${text}`).not.toContain(text);
      }
    }
    expect((await w.auditCounts()).event - before.event).toBe(2);
    expect(await exportEvents(w)).toHaveLength(2);
  });
});

describe('the audit event of route 12', () => {
  it('TC-R1-55-09 the audit event is committed before the first byte', async () => {
    const w = world();
    await w.g3();
    const recheckId = await newestRecheckId(w);
    const cookie = await w.cookie('PA1');
    const before = await w.auditCounts();
    const server = await listen(w);
    try {
      const res = await openGet(server.origin, exportPath('fee_changes'), cookie);
      expect(res.statusCode).toBe(200);
      res.pause();
      const first = await new Promise<Buffer>((resolve) => {
        res.once('data', (chunk: Buffer) => {
          res.pause();
          resolve(chunk);
        });
        res.resume();
      });
      expect(first.subarray(0, 3)).toStrictEqual(Buffer.from([0xef, 0xbb, 0xbf]));

      // From a second connection: the event is committed.
      const counts = await w.auditCounts();
      expect(counts.event - before.event).toBe(1);
      expect(counts.change - before.change).toBe(0);
      const [event] = await exportEvents(w);
      expect(event).toMatchObject({
        action: EXPORT_ACTION,
        object_type: 'drive_config',
        object_id: 'kp_cons_2024/2',
        old_value: null,
      });
      expect(event?.new_value).toStrictEqual({
        list: 'fee_changes',
        rows: 4,
        fileName: 'recheck-kp_cons_2024-v2-fee-changes.csv',
        recheckId,
      });
      expect(event).toMatchObject({
        actor_id: w.account('PA1').account.id,
        actor_role: 'prb_admin',
        ip: IPA,
        request_id: res.headers['x-request-id'],
      });
      const text = JSON.stringify(event);
      for (const value of ['A-000', '17000', '18000']) expectNotInText(text, value);

      const chunks: Buffer[] = [first];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      await new Promise<void>((resolve) => {
        res.once('end', resolve);
        res.resume();
      });
      const body = Buffer.concat(chunks).toString('utf8');
      expect(dataRows(body)).toHaveLength(4);
    } finally {
      await server.close();
    }
    await w.pg.link();
    for (const table of ['audit_event', 'audit_change'] as const) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: 'prb_central', table });
      expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
    }
  });

  it('TC-R1-55-10 no file when the audit event cannot be written', async () => {
    const w = world();
    await w.g3();
    await w.cookie('SA1');
    const before = await w.auditCounts();
    await w.central(async (c) => {
      await c.query(
        "create function public.test_block_export() returns trigger language plpgsql as $$ begin raise exception using errcode = '42501'; end $$",
      );
      await c.query(
        "create trigger test_block_export before insert on public.audit_event for each row when (new.action = 'drive_config.recheck_exported') execute function public.test_block_export()",
      );
    });
    let res: request.Response;
    try {
      res = await download(w, 'SA1', 'fee_changes');
    } finally {
      await w.central(async (c) => {
        await c.query('drop trigger test_block_export on public.audit_event');
        await c.query('drop function public.test_block_export()');
      });
    }
    expectJsonError(res, 500, 'internal_error');
    for (const text of ['42501', 'audit_event', 'drive_config']) {
      expectNotInText(res.text, text);
    }
    const failed = eventsOf(w.M, 'recheck_export_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      requestId: res.headers['x-request-id'],
      driveCode: CODE,
      version: 2,
      list: 'fee_changes',
      rowsSent: 0,
    });
    expect(failed[0]?.errorCode).toBe('42501');
    for (const line of w.M.logs.lines) expect(line).not.toContain('A-000');
    expect((await w.auditCounts()).event).toBe(before.event);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(await appSessions(w, 'idle in transaction')).toBe(0);
  });
});
