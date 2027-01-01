// The publish of a corrigendum and the re-check of the applications through the API (R1-29, design
// §8.4 corrigendum points 1 to 5, §10, §14, §16): the publish of a version after a published
// version reads the applications through the port and stores the re-check list; the published
// version does not change until a PRB admin approves the list. A PRB admin approves or refuses the
// list. The port only reads, so the API changes no application.
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import type { ApplicationSource, SourceRow } from '@prb/drive-config/publish';
import { listReadyDrives } from '@prb/drive-config/read';
import {
  CODE,
  editedVersionFiles,
  recheckTestApplications,
  type JsonObject,
} from '@prb/drive-config/test-support';
import type { RecheckApplication } from '@prb/drives';
import type request from 'supertest';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  usePublishWorld,
  versionOf,
  versionsOf,
  type PublishName,
  type PublishWorld,
} from './publish-world.js';
import { IPA, eventsOf, expectActor, expectError, type Row } from './staff-world.js';

const world = usePublishWorld();

const SI = 'kp_si_2023';
const APPROVE_REASON = 'Checked with the corrigendum order';
const REFUSE_REASON = 'The fee row does not match the order';

type Act = 'prepare' | 'approve' | 'refuse' | 'publish' | 'recheck/approve' | 'recheck/refuse';

const actOf = (code: string, version: number, act: Act): string =>
  `${versionOf(code, version)}/${act}`;
const recheckOf = (code: string, version: number): string => `${versionOf(code, version)}/recheck`;

// A write route with the session of the account.
function post(
  w: PublishWorld,
  name: PublishName,
  code: string,
  version: number,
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
  expect(res.body, label).toStrictEqual({ driveCode: code, version, state });
}

// The answer of the publish of a corrigendum.
function expectRecheck(
  res: request.Response,
  code: string,
  version: number,
  recheck: { checked: number; notEligible: number; feeChanged: number },
): void {
  expect(res.status, res.text).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.body).toStrictEqual({
    driveCode: code,
    version,
    state: 'awaiting_recheck',
    recheck,
  });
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

// The re-check rows, ordered by id.
function recheckRows(w: PublishWorld): Promise<Row[]> {
  return w.central(
    async (c) => (await c.query<Row>('select * from public.drive_config_recheck order by id')).rows,
  );
}

// The item rows with the fees as numbers, in the order of the list and of the application ID.
function itemRows(w: PublishWorld): Promise<Row[]> {
  return w.central(
    async (c) =>
      (
        await c.query<Row>(
          'select recheck_id::text as recheck_id, application_id, kind, status, channel, age_result, failed_rules, old_fee_paise::int as old_fee, new_fee_paise::int as new_fee, difference_paise::int as difference from public.drive_config_recheck_item order by recheck_id, application_id collate "C"',
        )
      ).rows,
  );
}

// The count of the audit_change rows of each table in the transaction of the event.
async function changesOf(w: PublishWorld, event: Row): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const change of await w.auditChanges()) {
    if (String(change.txid) !== String(event.txid)) continue;
    const table = String(change.table_name);
    counts[table] = (counts[table] ?? 0) + 1;
  }
  return counts;
}

// The version of the drive in the drive list (listReadyDrives as prb_app).
async function readyVersion(w: PublishWorld, code: string): Promise<number | undefined> {
  return (await listReadyDrives(w.appDb())).find((drive) => drive.driveCode === code)?.version;
}

// The application A-0001 of APPS with another ID.
function copyOfA1(applicationId: string): RecheckApplication {
  const [a1] = recheckTestApplications();
  if (a1 === undefined) throw new Error('no application A-0001');
  return { ...a1, applicationId };
}

// PA1 approves the re-check list of the version. An answer other than 200 fails the test.
async function approveRecheck(w: PublishWorld, code: string, version: number): Promise<void> {
  expectState(
    await post(w, 'PA1', code, version, 'recheck/approve', { reason: APPROVE_REASON }),
    code,
    version,
    'published',
    'recheck approve',
  );
}

// K2A: kp_cons_2024 v1 as version 2 with maxYears 29 in the age band g_mf.
function k2a(config: JsonObject): void {
  const age = (config.rules as JsonObject).age as JsonObject;
  const band = (age.bands as JsonObject[]).find((entry) => entry.id === 'g_mf');
  if (band === undefined) throw new Error('no age band g_mf');
  band.maxYears = 29;
}

describe('publish of a corrigendum', () => {
  it('TC-R1-29-22 a corrigendum publish makes the re-check list and keeps the published version', async () => {
    const w = world();
    await w.g2();
    await w.cookie('SA1');
    w.fake.calls.length = 0;
    const before = await w.auditCounts();
    const res = await post(w, 'SA1', CODE, 2, 'publish');
    expectRecheck(res, CODE, 2, { checked: 6, notEligible: 0, feeChanged: 4 });

    const rechecks = await recheckRows(w);
    expect(rechecks).toHaveLength(1);
    expect(rechecks[0]).toMatchObject({
      drive_code: CODE,
      from_version: 1,
      to_version: 2,
      state: 'awaiting_approval',
      checked: 6,
      not_eligible: 0,
      fee_changed: 4,
      other_version: 0,
      marker_count: 6,
      marker_sum: '6',
      total: 6,
      cancelled: 0,
      undecided: 1,
      late: 0,
      decided_by: null,
    });
    const fee = (applicationId: string, status: string, channel: string, old: number): Row => ({
      recheck_id: String((rechecks[0] as Row).id),
      application_id: applicationId,
      kind: 'fee_change',
      status,
      channel,
      age_result: null,
      failed_rules: null,
      old_fee: old,
      new_fee: old + 1000,
      difference: 1000,
    });
    expect(await itemRows(w)).toStrictEqual([
      fee('A-0001', 'submitted', 'online', 17000),
      fee('A-0003', 'submitted', 'online', 17000),
      fee('A-0004', 'draft', 'online', 17000),
      fee('A-0005', 'submitted', 'esahaj', 19300),
    ]);
    expect(await rowOf(w, CODE, 1)).toMatchObject({ state: 'published' });
    expect(await rowOf(w, CODE, 2)).toMatchObject({
      state: 'awaiting_recheck',
      published_by: w.account('SA1').account.id,
    });
    expect(w.fake.calls).toStrictEqual([
      { driveCode: CODE, afterId: 0, limit: 1000 },
      { driveCode: CODE, afterId: 6, limit: 1000 },
    ]);

    // R1-92: the start of the run and the complete list.
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(2);
    expect(await eventsFor(w, 'drive_config.recheck_started', CODE, 2)).toMatchObject([
      { new_value: { total: 6 } },
    ]);
    const events = await eventsFor(w, 'drive_config.published', CODE, 2);
    expect(events).toHaveLength(1);
    const [event] = events as [Row];
    expect(event).toMatchObject({
      object_type: 'drive_config',
      old_value: { state: 'approved', publishedVersion: 1 },
      new_value: {
        state: 'awaiting_recheck',
        recheck: { checked: 6, notEligible: 0, feeChanged: 4 },
      },
    });
    expectActor(event, w.account('SA1').account, IPA, res);
    expect(await changesOf(w, event)).toStrictEqual({
      drive_config_publish: 1,
      // The counts, then the state.
      drive_config_recheck: 2,
      drive_config_recheck_item: 4,
      drive_config_recheck_mark: 1,
    });

    const list = await w.send('SA1', 'get', versionsOf(CODE));
    expect(list.status).toBe(200);
    expect((list.body as { publishedVersion: number }).publishedVersion).toBe(1);
    // Route 3 gives the re-check list in short.
    const view = await w.send('SA1', 'get', versionOf(CODE, 2));
    expect(view.status).toBe(200);
    expect((view.body as { recheck: unknown }).recheck).toStrictEqual({
      state: 'awaiting_approval',
      madeAt: w.now().toISOString(),
      checked: 6,
      notEligible: 0,
      feeChanged: 4,
      otherVersion: 0,
      total: 6,
      cancelled: 0,
      undecided: 1,
      late: 0,
    });
    expect(await readyVersion(w, CODE)).toBe(1);
  });

  it('TC-R1-29-10 (d) no prepare while a version waits for the re-check approval', async () => {
    const w = world();
    await w.g3();
    await w.cookie('SA1');
    const counts = await w.auditCounts();
    expectCoded(await post(w, 'SA1', CODE, 3, 'prepare'), 409, 'version_in_progress', {
      version: 2,
    });
    expect(await rowOf(w, CODE, 3)).toBeUndefined();
    expect(await w.auditCounts()).toStrictEqual(counts);
  });

  it('TC-R1-29-11 only a higher version; a refused version is not in progress', async () => {
    const w = world();
    await w.g3();
    await approveRecheck(w, CODE, 2);
    expect(await rowOf(w, CODE, 1)).toMatchObject({ state: 'superseded' });
    await w.recordEdited(CODE, 4, () => undefined);
    await w.cookie('SA1');
    await w.cookie('SA2');

    expectCoded(await post(w, 'SA1', CODE, 1, 'prepare'), 409, 'version_not_newer', {});
    expectState(await post(w, 'SA1', CODE, 3, 'prepare'), CODE, 3, 'prepared');
    expectState(
      await post(w, 'SA2', CODE, 3, 'refuse', { reason: 'Not the order of the board' }),
      CODE,
      3,
      'refused',
    );
    expectState(await post(w, 'SA1', CODE, 4, 'prepare'), CODE, 4, 'prepared');
  });

  it('TC-R1-29-23 the publish checks the published version again', async () => {
    const w = world();
    await w.g1();
    await w.prepareAs('SA1', CODE, 2);
    await w.cookie('SA2');
    expectState(
      await post(w, 'SA2', CODE, 2, 'refuse', { reason: 'Wrong fee' }),
      CODE,
      2,
      'refused',
    );
    await w.prepareAs('SA1', CODE, 3);
    await w.approveAs('SA2', CODE, 3);
    await w.publishAs('SA1', CODE, 3);
    await approveRecheck(w, CODE, 3);
    // The given state: the superuser sets the publish row of version 2 to approved. The audit
    // trigger reads no audit context for a superuser UPDATE, so the test sets none.
    const superuser = await w.central(async (c) => {
      await c.query('begin');
      await c.query(
        "update public.drive_config_publish set state = 'approved', refusal_reason = null, decided_by = $2 where drive_code = $1 and version = 2",
        [CODE, w.account('SA2').account.id],
      );
      const user = (await c.query<{ name: string }>('select current_user as name')).rows[0]?.name;
      await c.query('commit');
      return user;
    });
    const given = (await w.auditChanges('drive_config_publish')).filter(
      (change) => change.db_user === superuser,
    );
    expect(given).toHaveLength(1);
    expect(given[0]).toMatchObject({
      operation: 'UPDATE',
      row_key: { drive_code: CODE, version: 2 },
      old_row: { state: 'refused' },
      new_row: { state: 'approved' },
    });

    await w.cookie('SA1');
    w.fake.calls.length = 0;
    const before = await w.snapshot();
    const res = await post(w, 'SA1', CODE, 2, 'publish');
    expectCoded(res, 409, 'version_not_newer', {});
    await w.nothingChanged(before);
    expect(w.fake.calls).toStrictEqual([]);
    expect((await recheckRows(w)).filter((row) => row.to_version === 2)).toStrictEqual([]);
    expect(
      (await w.auditEvents()).filter((event) => event.request_id === res.headers['x-request-id']),
    ).toStrictEqual([]);
    const list = await w.send('SA1', 'get', versionsOf(CODE));
    expect((list.body as { publishedVersion: number }).publishedVersion).toBe(3);
  });

  it('TC-R1-29-24 a port error changes nothing, and the retry works', async () => {
    const w = world();
    await w.g2();
    await w.cookie('SA1');
    w.fake.failNext(1);
    const before = await w.snapshot();
    const res = await post(w, 'SA1', CODE, 2, 'publish');
    expectError(res, 503, 'recheck_unavailable');
    expect(res.text).not.toContain('fake application source');
    expect(res.text).not.toContain('failure');
    const lines = eventsOf(w.M, 'recheck_unavailable');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ driveCode: CODE, requestId: res.headers['x-request-id'] });
    expect(w.M.logs.lines.join('\n')).not.toContain('fake application source');
    await w.nothingChanged(before);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'approved' });

    const again = await post(w, 'SA1', CODE, 2, 'publish');
    expectRecheck(again, CODE, 2, { checked: 6, notEligible: 0, feeChanged: 4 });
    expect(await recheckRows(w)).toHaveLength(1);
    expect(await eventsFor(w, 'drive_config.published', CODE, 2)).toHaveLength(1);
  });

  it('TC-R1-29-42 all pages of the port', async () => {
    const w = world();
    await w.g2();
    await w.cookie('SA1');
    const ids = Array.from(
      { length: 2501 },
      (_, index) => `B-${String(index + 1).padStart(5, '0')}`,
    );
    w.fake.set(CODE, ids.map(copyOfA1));
    const rows = await w.fake.page(CODE, { afterId: 0, limit: 2501 });
    const idOf = (count: number): number => rows[count - 1]?.id ?? 0;
    w.fake.calls.length = 0;
    const res = await post(w, 'SA1', CODE, 2, 'publish');
    expectRecheck(res, CODE, 2, { checked: 2501, notEligible: 0, feeChanged: 2501 });
    expect(w.fake.calls).toStrictEqual(
      [0, ...[1000, 2000, 2501].map((count) => idOf(count))].map((afterId) => ({
        driveCode: CODE,
        afterId,
        limit: 1000,
      })),
    );
    const counts = await w.central(
      async (c) =>
        (
          await c.query<{ rows: number; ids: number }>(
            'select count(*)::int as rows, count(distinct application_id)::int as ids from public.drive_config_recheck_item',
          )
        ).rows[0],
    );
    expect(counts).toStrictEqual({ rows: 2501, ids: 2501 });
  });

  it('TC-R1-29-48 a corrigendum with no application', async () => {
    const w = world();
    await w.g1();
    await w.recordEdited(SI, 2, (config) => {
      config.closesAt = '2023-09-22T23:59:59+05:30';
    });
    await w.prepareAs('SA1', SI, 2);
    await w.approveAs('SA2', SI, 2);
    await w.cookie('SA1');
    const res = await post(w, 'SA1', SI, 2, 'publish');
    expectRecheck(res, SI, 2, { checked: 0, notEligible: 0, feeChanged: 0 });
    expect(await readyVersion(w, SI)).toBe(1);
    await approveRecheck(w, SI, 2);
    expect(await readyVersion(w, SI)).toBe(2);
  });

  const rowOf0 = (id: number, applicationId = `B-${String(id)}`): SourceRow => ({
    id,
    applicationId,
    status: 'submitted',
    configVersion: 1,
    channel: 'online',
    mark: 1,
    cancelled: false,
    at: null,
    valuesFor: () => ({}),
  });
  const BROKEN: [string, (limit: number) => SourceRow[]][] = [
    ['(a) 1 row 2 times', () => [rowOf0(1), rowOf0(1)]],
    ['(b) an applicationId that is empty', () => [rowOf0(1, '')]],
    [
      '(c) 1001 entries for the limit 1000',
      (limit) => Array.from({ length: limit + 1 }, (_, index) => rowOf0(index + 1)),
    ],
    ['(d) a wrong order', () => [rowOf0(2), rowOf0(1)]],
  ];

  it.each(BROKEN)('TC-R1-29-49 a port that breaks its contract: %s', async (_label, page) => {
    const w = world();
    await w.g2();
    await w.cookie('SA1');
    w.fake.override((_code, options) => Promise.resolve(page(options.limit)));
    const res = await post(w, 'SA1', CODE, 2, 'publish');
    expectError(res, 500, 'internal_error');
    const lines = eventsOf(w.M, 'recheck_port_invalid');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ driveCode: CODE, requestId: res.headers['x-request-id'] });
    const log = w.M.logs.lines.join('\n');
    for (const value of ['Sk. Rahaman', 'শেখ রহমান', '1999-06-15', 'A-0001', 'B-1']) {
      expect(log).not.toContain(value);
      expect(res.text).not.toContain(value);
    }
    // R1-92: the run is there as failed, with no entry.
    expect(await recheckRows(w)).toMatchObject([{ state: 'failed', failure: 'internal' }]);
    expect(await itemRows(w)).toStrictEqual([]);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'approved' });
  });
});

describe('the PRB admin decides the re-check list', () => {
  it('TC-R1-29-43 nothing changes on the applications', async () => {
    const w = world();
    await w.g3();
    const onlyPages = (): void => {
      expect(w.fake.calls.length).toBeGreaterThan(0);
      for (const call of w.fake.calls) {
        expect(Object.keys(call).sort()).toStrictEqual(['afterId', 'driveCode', 'limit']);
        expect(call).toMatchObject({ driveCode: CODE, limit: 1000 });
      }
    };
    onlyPages();
    expect(await readyVersion(w, CODE)).toBe(1);

    // The port has only reads (tsc checks the key set).
    expectTypeOf<keyof ApplicationSource>().toEqualTypeOf<'page' | 'rows' | 'sums' | 'changed'>();

    await approveRecheck(w, CODE, 2);
    onlyPages();
    // The applications of the fake port are the same as before.
    const rows = await w.fake.page(CODE, { afterId: 0, limit: 1000 });
    expect(rows.map((row) => row.applicationId)).toStrictEqual(
      recheckTestApplications().map((entry) => entry.applicationId),
    );
    expect(rows.every((row) => row.configVersion === 1 && row.mark === 1)).toBe(true);
  });

  it('TC-R1-29-44 the PRB admin approves the list', async () => {
    const w = world();
    await w.g3();
    await w.cookie('PA1');
    const [open] = await recheckRows(w);
    const items = (await w.snapshot()).tables.drive_config_recheck_item;
    const before = await w.auditCounts();
    const res = await post(w, 'PA1', CODE, 2, 'recheck/approve', { reason: APPROVE_REASON });
    expectState(res, CODE, 2, 'published');

    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'published' });
    expect(await rowOf(w, CODE, 1)).toMatchObject({ state: 'superseded' });
    const rechecks = await recheckRows(w);
    expect(rechecks).toHaveLength(1);
    expect(rechecks[0]).toStrictEqual({
      ...open,
      state: 'approved',
      decided_by: w.account('PA1').account.id,
      decided_at: w.now(),
      reason: APPROVE_REASON,
    });
    expect((await w.snapshot()).tables.drive_config_recheck_item).toStrictEqual(items);

    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    const events = await eventsFor(w, 'drive_config.recheck_approved', CODE, 2);
    expect(events).toHaveLength(1);
    const [event] = events as [Row];
    expect(event).toMatchObject({
      object_type: 'drive_config',
      object_id: `${CODE}/2`,
      old_value: { state: 'awaiting_recheck', publishedVersion: 1 },
      new_value: { state: 'published', publishedVersion: 2 },
      reason: APPROVE_REASON,
    });
    expectActor(event, w.account('PA1').account, IPA, res);
    // R1-108 (0038): the version is live, so each active super admin gets 1 alert row.
    const supers = await w.central((c) =>
      c.query<{ n: number }>(
        "select count(*)::int as n from staff_account where role = 'super_admin' and status = 'active'",
      ),
    );
    expect(supers.rows[0]?.n).toBeGreaterThan(1);
    expect(await changesOf(w, event)).toStrictEqual({
      drive_config_alert: supers.rows[0]?.n,
      drive_config_publish: 2,
      drive_config_recheck: 1,
    });
    const list = await w.send('PA1', 'get', versionsOf(CODE));
    expect((list.body as { publishedVersion: number }).publishedVersion).toBe(2);
    expect(await readyVersion(w, CODE)).toBe(2);
  });

  it('TC-R1-29-88 the publish request time and the live time of a version', async () => {
    const w = world();
    // G2 at T0: the first publish of version 1 is live at once.
    await w.g2();
    const t0 = w.now().toISOString();
    w.at(60);
    const t1 = w.now().toISOString();
    expectRecheck(await post(w, 'SA2', CODE, 2, 'publish'), CODE, 2, {
      checked: 6,
      notEligible: 0,
      feeChanged: 4,
    });
    const sa2 = w.account('SA2').account.id;
    type Entry = { version: number; publishedBy: { id: string } | null } & Record<string, unknown>;
    const entryOf = async (version: number): Promise<Entry | undefined> => {
      const list = await w.send('PA1', 'get', versionsOf(CODE));
      expect(list.status).toBe(200);
      return (list.body as { versions: Entry[] }).versions.find(
        (entry) => entry.version === version,
      );
    };
    const viewOf = async (version: number): Promise<Entry> => {
      const res = await w.send('PA1', 'get', versionOf(CODE, version));
      expect(res.status).toBe(200);
      return res.body as Entry;
    };
    expect(await entryOf(1)).toMatchObject({ state: 'published', publishedAt: t0, liveAt: t0 });
    const requested = {
      state: 'awaiting_recheck',
      publishedBy: { id: sa2 },
      publishedAt: t1,
      liveAt: null,
    };
    expect(await entryOf(2)).toMatchObject(requested);
    expect(await viewOf(2)).toMatchObject(requested);

    w.at(120);
    const t2 = w.now().toISOString();
    await approveRecheck(w, CODE, 2);
    const live = { state: 'published', publishedBy: { id: sa2 }, publishedAt: t1, liveAt: t2 };
    expect(await entryOf(2)).toMatchObject(live);
    expect(await viewOf(2)).toMatchObject(live);
    expect(await entryOf(1)).toMatchObject({ state: 'superseded', publishedAt: t0, liveAt: t0 });
  });

  it('TC-R1-29-90 the approval of a re-check checks that the drive is still ready', async () => {
    const w = world();
    await w.g3();
    await w.cookie('PA1');
    const setState = (state: string): Promise<unknown> =>
      w.pg.guardOff('prb_central', (c) =>
        c.query('update public.drive_database set state = $2 where drive_code = $1', [CODE, state]),
      );
    await setState('failed');
    try {
      const before = await w.snapshot();
      const calls = w.fake.calls.length;
      const res = await post(w, 'PA1', CODE, 2, 'recheck/approve', { reason: APPROVE_REASON });
      expectCoded(res, 409, 'drive_not_ready', {});
      // The drive check comes before the port: no page of the applications is read.
      expect(w.fake.calls).toHaveLength(calls);
      // A port that fails does not hide the refusal (409, not 503 recheck_unavailable).
      w.fake.failNext(1);
      const again = await post(w, 'PA1', CODE, 2, 'recheck/approve', { reason: APPROVE_REASON });
      expectCoded(again, 409, 'drive_not_ready', {});
      expect(w.fake.calls).toHaveLength(calls);
      w.fake.failNext(0);
      await w.nothingChanged(before);
      expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'awaiting_recheck' });
      expect(await rowOf(w, CODE, 1)).toMatchObject({ state: 'published' });
      expect(await recheckRows(w)).toMatchObject([{ state: 'awaiting_approval' }]);
      expect(await eventsFor(w, 'drive_config.recheck_approved', CODE, 2)).toHaveLength(0);
      // The refusal of the re-check still works when the drive is not ready.
      expectState(
        await post(w, 'PA1', CODE, 2, 'recheck/refuse', { reason: REFUSE_REASON }),
        CODE,
        2,
        'recheck_refused',
      );
      expect(await rowOf(w, CODE, 1)).toMatchObject({ state: 'published' });
    } finally {
      await setState('ready');
    }
  });

  it('TC-R1-29-44 (empty reason) an empty or white-space reason on the approval is no reason', async () => {
    const w = world();
    for (const reason of ['', '  ']) {
      await w.reset();
      await w.g3();
      await w.cookie('PA1');
      // The reset of the world keeps the audit rows: count the events of this step only.
      const before = await eventsFor(w, 'drive_config.recheck_approved', CODE, 2);
      const res = await post(w, 'PA1', CODE, 2, 'recheck/approve', { reason });
      expectState(res, CODE, 2, 'published', JSON.stringify(reason));
      const rechecks = await recheckRows(w);
      expect(rechecks).toHaveLength(1);
      expect(rechecks[0]).toMatchObject({ state: 'approved', reason: null });
      const events = await eventsFor(w, 'drive_config.recheck_approved', CODE, 2);
      expect(events).toHaveLength(before.length + 1);
      expect((events.at(-1) as Row).reason).toBeNull();
    }
  });

  it('TC-R1-29-45 the PRB admin refuses with a reason', async () => {
    const w = world();
    await w.g3();
    await w.cookie('PA1');
    const before = await w.snapshot();
    for (const [label, body] of [
      ['a', {}],
      ['b', { reason: ' ' }],
    ] as const) {
      const res = await post(w, 'PA1', CODE, 2, 'recheck/refuse', body);
      expect(res.status, label).toBe(422);
      expectError(res, 422, 'reason_required');
    }
    await w.nothingChanged(before);

    const res = await post(w, 'PA1', CODE, 2, 'recheck/refuse', { reason: REFUSE_REASON });
    expectState(res, CODE, 2, 'recheck_refused');
    expect(await rowOf(w, CODE, 2)).toMatchObject({
      state: 'recheck_refused',
      refusal_reason: REFUSE_REASON,
    });
    expect(await rowOf(w, CODE, 1)).toMatchObject({ state: 'published' });
    const rechecks = await recheckRows(w);
    expect(rechecks).toHaveLength(1);
    expect(rechecks[0]).toMatchObject({
      state: 'refused',
      reason: REFUSE_REASON,
      decided_by: w.account('PA1').account.id,
    });
    const events = await eventsFor(w, 'drive_config.recheck_refused', CODE, 2);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      object_type: 'drive_config',
      old_value: { state: 'awaiting_recheck' },
      new_value: { state: 'recheck_refused' },
      reason: REFUSE_REASON,
    });
    expectActor(events[0] as Row, w.account('PA1').account, IPA, res);
    expect(await readyVersion(w, CODE)).toBe(1);

    expectState(await post(w, 'SA1', CODE, 2, 'prepare'), CODE, 2, 'prepared');
  });

  it('TC-R1-29-46 only a PRB admin decides the re-check', async () => {
    const w = world();
    await w.g3();
    const names: PublishName[] = ['SA1', 'SA2', 'PU1'];
    for (const name of names) await w.cookie(name);
    const before = await w.snapshot();
    for (const name of names) {
      for (const act of ['recheck/approve', 'recheck/refuse'] as const) {
        const res = await post(w, name, CODE, 2, act, { reason: 'x' });
        expect(res.status, `${name} ${act}`).toBe(403);
        expectError(res, 403, 'forbidden');
      }
    }
    await w.nothingChanged(before);
    const read = await w.send('SA1', 'get', recheckOf(CODE, 2));
    expect(read.status, read.text).toBe(200);
  });

  it('TC-R1-29-47 the re-check list has no personal data', async () => {
    const w = world();
    await w.replaceVersion(
      CODE,
      2,
      editedVersionFiles({ root: DEFAULT_DRIVES_ROOT, driveCode: CODE, version: 2, edit: k2a }),
    );
    await w.g3();
    await w.cookie('PA1');
    await w.cookie('PU1');
    const before = await w.auditCounts();
    const res = await w.send('PA1', 'get', recheckOf(CODE, 2));
    expect(res.status, res.text).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toStrictEqual({
      driveCode: CODE,
      recheckId: expect.stringMatching(/^[1-9][0-9]*$/) as string,
      fromVersion: 1,
      toVersion: 2,
      state: 'awaiting_approval',
      madeAt: w.now().toISOString(),
      checked: 6,
      notEligibleCount: 2,
      feeChangedCount: 0,
      otherVersionCount: 0,
      total: 6,
      cancelled: 0,
      undecided: 1,
      late: 0,
      changedSince: 0,
      notEligible: [
        {
          applicationId: 'A-0003',
          status: 'submitted',
          ageResult: 'over_age',
          failedRules: ['age'],
        },
        {
          applicationId: 'A-0005',
          status: 'submitted',
          ageResult: 'over_age',
          failedRules: ['age'],
        },
      ],
      feeChanges: [],
    });
    for (const value of [
      'Sk. Rahaman',
      'শেখ রহমান',
      // The birth dates of the applications: A-0001, A-0002, A-0006 (sample32), A-0003, A-0004,
      // A-0005.
      '1999-06-15',
      '1994-06-15',
      '1995-01-01',
      '1994-01-01',
      'values',
      'name_en',
      'birth_date',
      'mobile',
    ]) {
      expect(res.text).not.toContain(value);
    }
    expectError(await w.send(null, 'get', recheckOf(CODE, 2)), 401, 'unauthorized');
    expectError(await w.send('PU1', 'get', recheckOf(CODE, 2)), 403, 'forbidden');
    const after = await w.auditCounts();
    expect(after.event - before.event).toBe(1);
    const events = await eventsFor(w, 'drive_config.recheck_read', CODE, 2);
    expect(events).toHaveLength(1);
    expectActor(events[0] as Row, w.account('PA1').account, IPA, res);
  });

  it('TC-R1-29-51 the drive list changes only at the PRB admin approval', async () => {
    const w = world();
    await w.g1();
    const steps: [string, () => Promise<request.Response>, string][] = [
      ['SA1 prepares', () => post(w, 'SA1', CODE, 2, 'prepare'), 'prepared'],
      [
        'SA2 approves',
        async () => post(w, 'SA2', CODE, 2, 'approve', { contentHash: await w.hashOf(CODE, 2) }),
        'approved',
      ],
      ['SA1 publishes', () => post(w, 'SA1', CODE, 2, 'publish'), 'awaiting_recheck'],
      [
        'PA1 refuses the re-check',
        () => post(w, 'PA1', CODE, 2, 'recheck/refuse', { reason: REFUSE_REASON }),
        'recheck_refused',
      ],
      ['SA1 prepares again', () => post(w, 'SA1', CODE, 2, 'prepare'), 'prepared'],
      [
        'SA3 approves',
        async () => post(w, 'SA3', CODE, 2, 'approve', { contentHash: await w.hashOf(CODE, 2) }),
        'approved',
      ],
      ['SA1 publishes again', () => post(w, 'SA1', CODE, 2, 'publish'), 'awaiting_recheck'],
      [
        'PA1 approves the re-check',
        () => post(w, 'PA1', CODE, 2, 'recheck/approve', { reason: APPROVE_REASON }),
        'published',
      ],
    ];
    for (const [index, [label, run, state]] of steps.entries()) {
      const res = await run();
      expect(res.status, `${label} ${res.text}`).toBe(200);
      expect((res.body as { state: string }).state, label).toBe(state);
      expect(await readyVersion(w, CODE), label).toBe(index === steps.length - 1 ? 2 : 1);
    }
  });

  it('TC-R1-29-86 the application set changed after the list (lead decision L3)', async () => {
    const w = world();
    await w.g3();
    await w.cookie('SA1');
    await w.cookie('PA1');
    // An unchanged marker: no new list.
    let before = await w.snapshot();
    expectCoded(await post(w, 'SA1', CODE, 2, 'publish'), 409, 'invalid_state', {
      state: 'awaiting_recheck',
    });
    await w.nothingChanged(before);

    w.fake.set(CODE, [...recheckTestApplications(), copyOfA1('A-0008')]);
    // (a)
    before = await w.snapshot();
    expectError(
      await post(w, 'PA1', CODE, 2, 'recheck/approve', { reason: APPROVE_REASON }),
      409,
      'recheck_stale',
    );
    await w.nothingChanged(before);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'awaiting_recheck' });
    expect(await rowOf(w, CODE, 1)).toMatchObject({ state: 'published' });
    expect((await recheckRows(w)).map((row) => row.state)).toStrictEqual(['awaiting_approval']);
    expect(await w.auditEvents('drive_config.recheck_approved')).toStrictEqual([]);

    // (b)
    const counts = await w.auditCounts();
    const res = await post(w, 'SA1', CODE, 2, 'publish');
    expectRecheck(res, CODE, 2, { checked: 7, notEligible: 0, feeChanged: 5 });
    expect((await recheckRows(w)).map((row) => [row.state, row.marker_count])).toStrictEqual([
      ['stale', 6],
      ['awaiting_approval', 7],
    ]);
    expect((await w.auditCounts()).event - counts.event).toBe(2);
    const events = await eventsFor(w, 'drive_config.published', CODE, 2);
    const last = events.at(-1);
    expect(last).toMatchObject({
      request_id: res.headers['x-request-id'],
      old_value: { state: 'awaiting_recheck', publishedVersion: 1 },
      new_value: {
        state: 'awaiting_recheck',
        recheck: { checked: 7, notEligible: 0, feeChanged: 5 },
      },
    });

    // (c)
    await approveRecheck(w, CODE, 2);
    expect(await rowOf(w, CODE, 2)).toMatchObject({ state: 'published' });
    expect(await readyVersion(w, CODE)).toBe(2);
  });
});
