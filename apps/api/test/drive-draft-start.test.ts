// The start of a configuration draft from a recorded version, and the audit events of the drafts
// (R1-108, design §8.4, §14).
import { CODE, setUnreserved } from '@prb/drive-config/test-support';
import type { JsonObject } from '@prb/drive-config/test-support';
import supertest from 'supertest';
import { describe, expect, it } from 'vitest';
import { UUID_V4 } from './helpers.js';
import {
  DRAFTS,
  NEW_CODE,
  NO_ID,
  SEAT_CODE,
  checkOf,
  d1,
  d2,
  dates,
  draftOf,
  draftRows,
  editor,
  names,
  nothingWritten,
  putSource,
  start,
  startBody,
  started,
  stateOf,
  useDraftWorld,
  withCandidateApp,
} from './drive-draft-world.js';
import type { PublishName, PublishWorld } from './publish-world.js';
import {
  IPA,
  eventsOf,
  expectActor,
  expectError,
  withBlockedAudit,
  type Row,
} from './staff-world.js';

const world = useDraftWorld();
const CENTRAL = 'prb_central';

interface SourceRow {
  content: string;
  content_hash: string;
  candidates: string;
  open_points: string | null;
}

function sourceRow(w: PublishWorld, code: string, version: number): Promise<SourceRow> {
  return w.central(async (c) => {
    const result = await c.query<SourceRow>(
      'select v.content, v.content_hash, t.candidates, t.open_points from public.drive_config_version v join public.drive_config_test_set t using (drive_code, version) where drive_code = $1 and version = $2',
      [code, version],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no source row');
    return row;
  });
}

const objectOf = (value: unknown): JsonObject => JSON.parse(value as string) as JsonObject;

// The rows of a drive in the tables of the versions, the test sets and the publish states.
function recordedRows(w: PublishWorld, code: string): Promise<Row[]> {
  return w.central(async (c) => [
    ...(
      await c.query<Row>(
        'select t::text as row from public.drive_config_version t where drive_code = $1 order by 1',
        [code],
      )
    ).rows,
    ...(
      await c.query<Row>(
        'select t::text as row from public.drive_config_test_set t where drive_code = $1 order by 1',
        [code],
      )
    ).rows,
    ...(
      await c.query<Row>(
        'select t::text as row from public.drive_config_publish t where drive_code = $1 order by 1',
        [code],
      )
    ).rows,
  ]);
}

// Puts in 20 small draft rows of an account with the migration login.
async function twenty(
  w: PublishWorld,
  name: PublishName,
  prefix: string,
  state: 'open' | 'discarded',
): Promise<void> {
  const { id } = w.account(name).account;
  await w.asMigrator(async (c) => {
    await c.query("select set_config('prb.actor_id', $1, true)", [id]);
    await c.query(
      "insert into public.drive_config_draft (drive_code, version, state, config, source_drive_code, source_version, source_content_hash, created_by, updated_by) select $1 || n, 1, $2, '{}', $3, 1, repeat('0', 64), $4, $4 from generate_series(1, 20) n",
      [prefix, state, CODE, id],
    );
  });
}

describe('the start of a draft', () => {
  it('TC-R1-108-08 a new code gives version 1 with the content of the source', async () => {
    const w = world();
    const r = await sourceRow(w, CODE, 1);
    const draft = await d1(w);
    expect(draft.id).toMatch(UUID_V4);
    expect(draft).toMatchObject({
      driveCode: NEW_CODE,
      version: 1,
      revision: 1,
      state: 'open',
      source: { driveCode: CODE, version: 1 },
    });
    const rows = await draftRows(w);
    expect(rows.drafts).toHaveLength(1);
    expect(rows.drafts[0]).toMatchObject({ id: draft.id, source_content_hash: r.content_hash });
    const tree = objectOf(rows.drafts[0]?.config);
    const rules = tree.rules as JsonObject;
    expect(tree).toMatchObject({ driveCode: NEW_CODE, version: 1 });
    expect(rules.version).toBe('kp_cons_2027.v1');
    tree.driveCode = CODE;
    rules.version = 'kp_cons_2024.v1';
    // R1-149: the draft has the name "Unreserved (UR)" of the category.
    const source = objectOf(r.content);
    setUnreserved(source);
    expect(tree).toStrictEqual(source);

    expect(rows.testSets).toHaveLength(1);
    const candidates = objectOf(rows.testSets[0]?.candidates);
    expect(candidates).toMatchObject({ driveCode: NEW_CODE, version: 1 });
    expect(rows.testSets[0]?.candidates).toContain('"note"');
    expect({ ...candidates, driveCode: CODE }).toStrictEqual(objectOf(r.candidates));
    expect(rows.testSets[0]?.open_points).toBe(r.open_points);
  });

  it('TC-R1-108-09 a start, the saves and a check change nothing outside the draft', async () => {
    const w = world();
    await w.P(CODE, 1);
    const before = await recordedRows(w, CODE);
    expect(before.length).toBeGreaterThan(6);
    const databases = (): Promise<Row[]> =>
      w.central(
        async (c) => (await c.query<Row>('select datname from pg_database order by datname')).rows,
      );
    const present = await databases();

    const draft = await d1(w);
    const edit = editor(w, draft);
    const { esahaj, feeRows } = draft.basic;
    await edit.save(names('KP Constable 2027'));
    await edit.save(dates(draft, { closesAt: '2027-03-31T23:59:59+05:30' }));
    await edit.save({ part: 'editWindow', editWindow: null });
    await edit.save({
      part: 'posts',
      posts: [{ from: null, code: 'si', nameEn: 'SI', nameBn: 'এসআই', total: 1 }],
    });
    await edit.save({
      part: 'fees',
      fees: {
        esahaj: { enabled: esahaj.enabled, chargePaise: 2500 },
        rows: feeRows.map(({ id }) => ({ id, applicationFee: 100, processingCharge: 100 })),
      },
    });
    expect((await w.send('SA1', 'get', checkOf(draft.id))).status).toBe(200);

    expect(await recordedRows(w, CODE)).toStrictEqual(before);
    expect(await databases()).toStrictEqual(present);
    const drives = await w.central(
      async (c) =>
        (
          await c.query<Row>('select 1 from public.drive_database where drive_code = $1', [
            NEW_CODE,
          ])
        ).rows,
    );
    expect(drives).toStrictEqual([]);
    // At a time when R is open for applications.
    const inMarch = (): Date => new Date('2024-03-10T06:30:00.000Z');
    await withCandidateApp(
      w,
      async (server) => {
        const res = await supertest(server).get('/candidate/v1/public/drives');
        expect(res.status, res.text).toBe(200);
        expect(res.text).toContain(CODE);
        expect(res.text).not.toContain(NEW_CODE);
      },
      inMarch,
    );
  });

  it('TC-R1-108-10 the same code gives the next version of the drive', async () => {
    const w = world();
    const draft = await d2(w);
    expect(draft).toMatchObject({ driveCode: CODE, version: 4 });
    const tree = objectOf((await draftRows(w)).drafts[0]?.config);
    expect(tree).toMatchObject({ version: 4, rules: { version: 'kp_cons_2024.v4' } });
    // The content is that of version 1: version 3 has another closing time.
    expect(tree.closesAt).toBe('2024-03-29T23:59:59+05:30');
  });

  it('TC-R1-108-11 the form of the drive code', async () => {
    const w = world();
    for (const driveCode of ['a', `a${'1'.repeat(52)}`]) {
      expect((await started(w, { driveCode })).driveCode).toBe(driveCode);
    }
    const before = await stateOf(w);
    for (const driveCode of [
      `a${'1'.repeat(53)}`,
      '',
      'KP_2027',
      '1kp',
      'kp-cons',
      'kp cons',
      'kp_২০২৭',
    ]) {
      expectError(await start(w, startBody({ driveCode })), 422, 'config_draft_code_invalid');
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-12 the code of another drive', async () => {
    const w = world();
    await w.cookie('SA1');
    await w.pg.guardOff(CENTRAL, (c) =>
      c.query(
        "insert into public.drive_database (drive_code, host, port, database_name, state) values ('kp_new_2027', 'localhost', 5432, 'prb_drive_kp_new_2027', 'ready')",
      ),
    );
    const before = await stateOf(w);
    expectError(await start(w, startBody({ driveCode: SEAT_CODE })), 409, 'drive_exists');
    await nothingWritten(w, before);
    expect((await started(w, { driveCode: 'kp_new_2027' })).version).toBe(1);
  });

  it('TC-R1-108-13 a source that is not there', async () => {
    const w = world();
    await w.cookie('SA1');
    const before = await stateOf(w);
    for (const body of [
      startBody({ sourceVersion: 9 }),
      startBody({ sourceDrive: 'no_drive' }),
      startBody({ sourceDrive: "kp_cons_2024'--" }),
    ]) {
      expectError(await start(w, body), 404, 'version_not_found');
    }
    for (const change of [
      { sourceVersion: 0 },
      { sourceVersion: 1.5 },
      { sourceVersion: '1' },
      { sourceVersion: 1_000_000 },
      { sourceDrive: '' },
      { sourceDrive: 'kp\u0000' },
      { driveCode: 'kp\u0000' },
      { driveCode: 'k'.repeat(201) },
      { driveCode: null },
      { actorId: NO_ID },
    ]) {
      const res = await start(w, { ...startBody(), ...change });
      expect(res.status, JSON.stringify(change)).toBe(400);
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-14 a source with no test candidates', async () => {
    const w = world();
    await w.cookie('SA1');
    await putSource(w, { code: 'kp_none_2024', testSet: false });
    const before = await stateOf(w);
    const res = await start(w, startBody({ sourceDrive: 'kp_none_2024' }));
    expectError(res, 422, 'test_candidates_missing');
    await nothingWritten(w, before);
  });

  it('TC-R1-108-15 2 starts at the same time and a repeated start give 1 draft', async () => {
    const w = world();
    await w.cookie('SA1');
    await w.cookie('SA2');
    const both = await Promise.all([start(w, startBody(), 'SA1'), start(w, startBody(), 'SA2')]);
    const again = await start(w, startBody());
    expect(both.map((res) => res.status).sort()).toStrictEqual([201, 409]);
    const { drafts } = await draftRows(w);
    expect(drafts).toHaveLength(1);
    for (const res of [...both.filter((one) => one.status === 409), again]) {
      expect(res.status).toBe(409);
      expect(res.body).toStrictEqual({
        error: 'config_draft_exists',
        draftId: drafts[0]?.id,
        requestId: res.headers['x-request-id'],
      });
    }
    expect(await w.auditEvents('drive_config_draft.started')).toHaveLength(1);
  });

  it('TC-R1-108-90 the limits of the start', async () => {
    const w = world();
    await w.cookie('SA1');
    await w.cookie('SA2');
    await twenty(w, 'SA2', 'x_a', 'open');
    let before = await stateOf(w);
    expectError(await start(w, startBody()), 409, 'config_draft_open_limit');
    await nothingWritten(w, before);

    await w.pg.guardOff(CENTRAL, (c) =>
      c.query("update public.drive_config_draft set state = 'discarded'"),
    );
    await twenty(w, 'SA1', 'x_b', 'discarded');
    before = await stateOf(w);
    const res = await start(w, startBody());
    expectError(res, 429, 'config_draft_day_limit');
    expect(res.headers['retry-after']).toBe('3600');
    await nothingWritten(w, before);

    await w.pg.guardOff(CENTRAL, (c) =>
      c.query("update public.drive_config_draft set created_at = now() - interval '25 hours'"),
    );
    await started(w);
    // The limit of a day is for 1 person: SA1 at the limit does not stop SA2.
    await w.pg.guardOff(CENTRAL, (c) =>
      c.query('update public.drive_config_draft set created_at = now() where created_by = $1', [
        w.account('SA1').account.id,
      ]),
    );
    const other = startBody({ driveCode: 'kp_cons_2028' });
    expectError(await start(w, other), 429, 'config_draft_day_limit');
    expect((await start(w, other, 'SA2')).status).toBe(201);
  });
});

describe('the reads of the drafts', () => {
  it('TC-R1-108-08 (list) the open drafts, the newest change first', async () => {
    const w = world();
    const first = await d1(w);
    const second = await d2(w);
    const res = await w.send('SA1', 'get', DRAFTS);
    const { drafts } = res.body as { drafts: Record<string, unknown>[] };
    expect(drafts.map((draft) => draft.id)).toStrictEqual([second.id, first.id]);
    // The list has no part of the configuration but the names.
    expect(Object.keys(drafts[0] ?? {}).sort()).toStrictEqual([
      'createdAt',
      'createdBy',
      'driveCode',
      'id',
      'names',
      'revision',
      'source',
      'state',
      'updatedAt',
      'updatedBy',
      'version',
    ]);
    const read = await w.send('SA1', 'get', draftOf(first.id));
    expect(read.body).toStrictEqual(first);
    expect(read.text).not.toContain('"expected"');
  });

  it('an ID that is not there and a text that is not an ID give 404', async () => {
    const w = world();
    await w.cookie('SA1');
    const before = await stateOf(w);
    for (const id of [NO_ID, 'x', `${NO_ID}0`, "1'--", '%00']) {
      expectError(await w.send('SA1', 'get', draftOf(id)), 404, 'config_draft_not_found');
      expectError(await w.send('SA1', 'get', checkOf(id)), 404, 'config_draft_not_found');
    }
    await nothingWritten(w, before);
  });
});

describe('the audit events of the drafts', () => {
  it('TC-R1-108-21 1 event for each action', async () => {
    const w = world();
    const draft = await d1(w);
    const answers = {
      started: await start(w, startBody({ driveCode: 'kp_cons_2028' })),
      list_read: await w.send('SA1', 'get', DRAFTS),
      read: await w.send('SA1', 'get', draftOf(draft.id.toUpperCase())),
      checked: await w.send('SA1', 'get', checkOf(draft.id)),
    };
    const next = (answers.started.body as { id: string }).id;
    const { contentHash } = answers.checked.body as { contentHash: string };
    const expected = {
      started: [
        next,
        {
          driveCode: 'kp_cons_2028',
          version: 1,
          sourceDrive: CODE,
          sourceVersion: 1,
          sourceContentHash: await w.hashOf(CODE, 1),
        },
      ],
      list_read: [null, null],
      read: [draft.id, null],
      checked: [draft.id, { revision: 1, status: 'passed', contentHash, failed: 0 }],
    };
    for (const action of ['started', 'list_read', 'read', 'checked'] as const) {
      const rows = (await w.auditEvents(`drive_config_draft.${action}`)).filter(
        (row) => row.request_id === answers[action].headers['x-request-id'],
      );
      expect(rows, action).toHaveLength(1);
      const [row] = rows;
      if (row === undefined) throw new Error('no event');
      const [objectId, newValue] = expected[action];
      expect(row).toMatchObject({
        object_type: 'drive_config_draft',
        object_id: objectId,
        old_value: null,
        new_value: newValue,
      });
      expectActor(row, w.account('SA1').account, IPA, answers[action]);
    }
  });

  it('TC-R1-108-22 (start) a start with no audit event makes no draft', async () => {
    const w = world();
    await w.cookie('SA1');
    const before = await stateOf(w);
    const res = await withBlockedAudit(w, 'drive_config_draft.started', () =>
      start(w, startBody()),
    );
    expectError(res, 500, 'internal_error');
    await nothingWritten(w, before);
    const lines = eventsOf(w.M, 'drive_draft_error');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ accountId: w.account('SA1').account.id });
    expect((await start(w, startBody())).status).toBe(201);
  });
});
