// The save of 1 part of a configuration draft (R1-108, design §14, §16): the form of the body, the
// revision, 2 persons at the same time, the writers and the audit rows.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  NEW_CODE,
  NO_ID,
  checkOf,
  d1,
  dates,
  draftRows,
  editor,
  found,
  getDraft,
  names,
  nothingWritten,
  save,
  start,
  startBody,
  stateOf,
  useDraftWorld,
} from './drive-draft-world.js';
import { IPA, eventsOf, expectActor, expectError, withBlockedAudit } from './staff-world.js';

const world = useDraftWorld();

const NAMES = names('KP Constable 2027');
const CLOSES = '2027-03-31T23:59:59+05:30';

describe('the body of a save', () => {
  it('TC-R1-108-06 only the named fields of 1 part are accepted', async () => {
    const w = world();
    const draft = await d1(w);
    const body = { revision: 1, ...NAMES };
    const window = { opensAt: CLOSES, closesAt: CLOSES, maxEdits: 1 };
    const post = { from: null, code: 'si', nameEn: 'SI', nameBn: 'এসআই', total: 1 };
    const fees = {
      esahaj: { enabled: true, chargePaise: 2300 },
      rows: [{ id: 'fee_sc_st', applicationFee: 0, processingCharge: 2000 }],
    };
    const rules = { form: { fields: [] } };
    const text = 'x'.repeat(401);
    const wrong: object[] = [
      // 1 more key.
      { ...body, rules },
      { ...body, version: 9 },
      { ...body, updatedBy: NO_ID },
      { ...body, updatedAt: '2026-01-01T00:00:00Z' },
      { revision: 1, part: 'editWindow', editWindow: { ...window, fields: ['category'] } },
      { ...body, names: { ...NAMES.names, rules } },
      { revision: 1, part: 'posts', posts: [{ ...post, was: 'si' }] },
      { revision: 1, part: 'fees', fees: { ...fees, rows: [{ ...fees.rows[0], when: {} }] } },
      { revision: 1, part: 'fees', fees: { ...fees, esahaj: { ...fees.esahaj, x: 1 } } },
      // The object of the part is absent, or another object is there.
      { revision: 1, part: 'dates' },
      { revision: 1, part: 'editWindow' },
      { revision: 1, part: 'names', names: null },
      { ...body, editWindow: null },
      { ...body, posts: [] },
      { revision: 1, part: 'rules' },
      // A wrong type or a value out of its limits.
      { ...body, revision: 0 },
      { ...body, revision: 1.5 },
      { ...body, revision: '1' },
      { part: 'names', names: NAMES.names },
      { ...body, names: [NAMES.names] },
      { ...body, names: { ...NAMES.names, nameEn: 5 } },
      { ...body, names: { ...NAMES.names, nameEn: text } },
      { ...body, names: { ...NAMES.names, nameBn: 'ক\u0000' } },
      { revision: 1, part: 'editWindow', editWindow: { ...window, maxEdits: '1' } },
      { revision: 1, part: 'editWindow', editWindow: { opensAt: CLOSES, closesAt: CLOSES } },
      { revision: 1, part: 'posts', posts: {} },
      { revision: 1, part: 'posts', posts: [null] },
      { revision: 1, part: 'posts', posts: [[post]] },
      { revision: 1, part: 'posts', posts: [{ ...post, from: -1 }] },
      { revision: 1, part: 'posts', posts: [{ ...post, from: 60 }] },
      { revision: 1, part: 'posts', posts: [{ ...post, total: 1e13 }] },
      { revision: 1, part: 'posts', posts: Array.from({ length: 61 }, () => post) },
      { revision: 1, part: 'fees', fees: { ...fees, rows: [] } },
      { revision: 1, part: 'fees', fees: { rows: fees.rows } },
    ];
    const before = await stateOf(w);
    for (const one of wrong) {
      const res = await save(w, draft.id, one);
      expect(res.status, JSON.stringify(one).slice(0, 200)).toBe(400);
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-07 a text goes to the database as a parameter', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const tables = (): Promise<unknown[]> =>
      w.central(
        async (c) =>
          (
            await c.query<{ table_name: string }>(
              "select table_name from information_schema.tables where table_schema = 'public' order by 1",
            )
          ).rows,
      );
    const before = await tables();
    const table = ['drive_config', 'version'].join('_');
    const text = `x'); drop table ${table};--`;
    const saved = await draft.save(names(text));
    expect(saved.names.en).toBe(text);
    expect((await getDraft(w, draft.id)).basic.names.en).toBe(text);
    expect(await tables()).toStrictEqual(before);
    const state = await stateOf(w);
    const res = await start(w, startBody({ sourceDrive: "kp_cons_2024'--" }));
    expectError(res, 404, 'version_not_found');
    await nothingWritten(w, state);
  });

  it('TC-R1-108-25 a wrong value is stored, a text with U+0000 and a large body are refused', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const closesAt = '2024-02-01T00:00:00+05:30';
    const saved = await draft.save(dates(draft.body, { closesAt }));
    expect(saved.basic.closesAt).toBe(closesAt);
    expect((await draft.tree()).closesAt).toBe(closesAt);
    const check = await draft.check();
    expect(check.status).toBe('invalid_config');
    expect(found(check)).toContain('closesAt: closes_before_opens');

    const before = await stateOf(w);
    const nul = await save(w, draft.id, { revision: 2, ...names('KP\u0000') });
    expect(nul.status).toBe(400);
    const large = await save(w, draft.id, { revision: 2, ...names('x'.repeat(110_000)) });
    expectError(large, 413, 'payload_too_large');
    await nothingWritten(w, before);
  });

  it('a draft that is not there and a draft that is not open', async () => {
    const w = world();
    const draft = await d1(w);
    await w.pg.guardOff('prb_central', (c) =>
      c.query("update public.drive_config_draft set state = 'discarded'"),
    );
    const before = await stateOf(w);
    const body = { revision: 1, ...NAMES };
    expectError(await save(w, NO_ID, body), 404, 'config_draft_not_found');
    expectError(await save(w, 'x', body), 404, 'config_draft_not_found');
    expectError(await save(w, draft.id, body), 409, 'config_draft_closed');
    await nothingWritten(w, before);
  });
});

describe('2 persons and 1 draft', () => {
  it('TC-R1-108-16 the draft has the values of both and the last writer', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const clock = (): Promise<Date> =>
      w.central(
        async (c) =>
          (await c.query<{ now: Date }>('select clock_timestamp() as now')).rows[0]?.now ??
          new Date(Number.NaN),
      );
    const before = await clock();
    const first = await draft.save(names('KP Constable 2027', 'কনস্টেবল', ''), 'SA2');
    expect(first).toMatchObject({ revision: 2, updatedBy: { id: w.account('SA2').account.id } });
    const second = await draft.save(NAMES);
    expect(second).toMatchObject({
      revision: 3,
      createdBy: { id: w.account('SA1').account.id },
      updatedBy: { id: w.account('SA1').account.id },
      names: { en: 'KP Constable 2027' },
      basic: { advertisementNo: 'KPC/2027-01' },
    });
    const at = Date.parse(second.updatedAt);
    // The answer has whole milliseconds.
    expect(at).toBeGreaterThanOrEqual(before.getTime());
    expect(at).toBeLessThanOrEqual((await clock()).getTime());
    expect(await getDraft(w, draft.id)).toStrictEqual(second);
  });

  it('TC-R1-108-17 a save with an old revision changes nothing', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    await w.cookie('SA2');
    await draft.save(dates(draft.body, { closesAt: CLOSES }));
    const before = await stateOf(w);
    const res = await save(w, draft.id, { revision: 1, ...NAMES }, 'SA2');
    expectError(res, 409, 'config_draft_changed');
    await nothingWritten(w, before);
    const read = await getDraft(w, draft.id);
    expect(read.basic.closesAt).toBe(CLOSES);
    expect(read.names).toStrictEqual(draft.body.names);
  });

  it('TC-R1-108-18 2 saves at the same time: exactly 1 is stored', async () => {
    const w = world();
    const draft = await d1(w);
    await w.cookie('SA1');
    await w.cookie('SA2');
    for (let revision = 1; revision <= 20; revision += 1) {
      const changes = (await w.auditChanges('drive_config_draft')).length;
      const events = (await w.auditEvents('drive_config_draft.saved')).length;
      const people = ['SA1', 'SA2'] as const;
      const answers = await Promise.all(
        people.map((name) =>
          save(w, draft.id, { revision, ...names(`${name} ${String(revision)}`) }, name),
        ),
      );
      expect(answers.map((res) => res.status).sort()).toStrictEqual([200, 409]);
      const winner = answers[0]?.status === 200 ? 'SA1' : 'SA2';
      const refused = answers.find((res) => res.status === 409) as request.Response;
      expectError(refused, 409, 'config_draft_changed');
      const newChanges = (await w.auditChanges('drive_config_draft')).slice(changes);
      expect(newChanges).toHaveLength(1);
      const newEvents = (await w.auditEvents('drive_config_draft.saved')).slice(events);
      expect(newEvents.map((row) => row.actor_id)).toStrictEqual([w.account(winner).account.id]);
      const [row] = (await draftRows(w)).drafts;
      expect(row).toMatchObject({
        revision: revision + 1,
        updated_by: w.account(winner).account.id,
      });
      expect(row?.config).toContain(`"${winner} ${String(revision)}"`);
    }
  });

  it('TC-R1-108-19 the same save 2 times', async () => {
    const w = world();
    const draft = await d1(w);
    const body = { revision: 1, ...NAMES };
    expect((await save(w, draft.id, body)).status).toBe(200);
    expectError(await save(w, draft.id, body), 409, 'config_draft_changed');
    expect((await getDraft(w, draft.id)).revision).toBe(2);
    expect(await w.auditEvents('drive_config_draft.saved')).toHaveLength(1);
  });

  it('TC-R1-108-24 the writers are the persons who made or saved the draft', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    await draft.save(NAMES, 'SA2');
    await getDraft(w, draft.id, 'SA3');
    await draft.save(dates(draft.body, { closesAt: CLOSES }));
    const people = (['SA1', 'SA2'] as const).map((name) => {
      const { id, name: text } = w.account(name).account;
      return { id, name: text };
    });
    expect((await getDraft(w, draft.id, 'PA1')).writers).toStrictEqual(people);
    const rows = await w.auditChanges('drive_config_draft_writer');
    expect(rows.map((row) => [row.operation, row.db_user, row.actor_id])).toStrictEqual(
      people.map(({ id }) => ['INSERT', 'prb_admin', id]),
    );
  });
});

describe('the audit rows of a save', () => {
  it('TC-R1-108-20 1 change row and 1 event', async () => {
    const w = world();
    const draft = await d1(w);
    const old = (await draftRows(w)).drafts[0]?.config;
    const seen = (await w.auditChanges('drive_config_draft')).length;
    const res = await save(w, draft.id, { revision: 1, ...dates(draft, { closesAt: CLOSES }) });
    expect(res.status, res.text).toBe(200);
    const present = (await draftRows(w)).drafts[0]?.config;
    expect(present).not.toBe(old);

    const changes = (await w.auditChanges('drive_config_draft')).slice(seen);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      operation: 'UPDATE',
      db_user: 'prb_admin',
      actor_id: w.account('SA1').account.id,
      actor_role: 'super_admin',
      old_row: { config: old, revision: 1 },
      new_row: { config: present, revision: 2 },
    });
    const events = await w.auditEvents('drive_config_draft.saved');
    expect(events).toHaveLength(1);
    const [event] = events;
    if (event === undefined) throw new Error('no event');
    expect(event).toMatchObject({
      object_type: 'drive_config_draft',
      object_id: draft.id,
      old_value: { revision: 1 },
      new_value: { driveCode: NEW_CODE, part: 'dates', revision: 2 },
    });
    expectActor(event, w.account('SA1').account, IPA, res);

    // The log line has no value of the body.
    const lines = eventsOf(w.M, 'drive_draft_saved');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: w.account('SA1').account.id,
      draftId: draft.id,
      part: 'dates',
      requestId: res.headers['x-request-id'],
    });
    expect(w.M.logs.lines.join('\n')).not.toContain(CLOSES);
  });

  it('TC-R1-108-22 (save) a save with no audit event changes nothing', async () => {
    const w = world();
    const draft = await d1(w);
    const before = await stateOf(w);
    const res = await withBlockedAudit(w, 'drive_config_draft.saved', () =>
      save(w, draft.id, { revision: 1, ...NAMES }),
    );
    expectError(res, 500, 'internal_error');
    await nothingWritten(w, before);
    expect(await getDraft(w, draft.id)).toStrictEqual(draft);
    expect(eventsOf(w.M, 'drive_draft_saved')).toStrictEqual([]);
  });

  it('TC-R1-108-23 the change rows of a save have no candidate file', async () => {
    const w = world();
    const draft = await d1(w);
    const [set] = (await draftRows(w)).testSets;
    const file = JSON.parse(set?.candidates as string) as { candidates: { id: string }[] };
    expect(file.candidates).toHaveLength(195);
    const seen = (await w.auditChanges()).length;
    expect((await save(w, draft.id, { revision: 1, ...NAMES })).status).toBe(200);
    const changes = (await w.auditChanges()).slice(seen);
    expect(changes.map((row) => row.table_name)).toStrictEqual(['drive_config_draft']);
    const text = JSON.stringify(changes);
    for (const { id } of file.candidates) expect(text).not.toContain(id);
  });

  it('TC-R1-108-44 (rows) a check changes no draft row', async () => {
    const w = world();
    const draft = await d1(w);
    const rows = await draftRows(w);
    const changes = (await w.auditCounts()).change;
    expect((await w.send('PA1', 'get', checkOf(draft.id))).status).toBe(200);
    expect(await draftRows(w)).toStrictEqual(rows);
    expect((await w.auditCounts()).change).toBe(changes);
  });
});
