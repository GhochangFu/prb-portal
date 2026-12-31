// The start of an application draft (R1-14): POST /candidate/v1/drives/:driveCode/application.
// The draft is a row of application_draft in the drive database, with the 5 profile values, and 1
// audit event in that database. The window, the drive state, the profile and the advisory
// eligibility decide the start.
import { describe, expect, it } from 'vitest';
import { eventsOf, expectError, IPA, type Row } from './account-world.js';
import {
  APP,
  P1,
  P1_FORM,
  P2,
  P3,
  P5,
  PROFILE_KEYS,
  T1,
  T2,
  bare,
  bodyOf,
  call,
  cand,
  draftRow,
  driveChanges,
  driveEvents,
  driveRows,
  expectNothingWritten,
  personal,
  readDraft,
  seedVersion,
  setClock,
  start,
  statesOf,
  useDraftWorld,
  type CandValues,
} from './draft-world.js';

const world = useDraftWorld();

const DBW = 'wbp_cons_2024';
const OTHER_DRIVES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024'];
const DRAFT_KEYS = [
  'driveCode',
  'configVersion',
  'version',
  'state',
  'names',
  'advertisementNo',
  'window',
  'closesAt',
  // R1-97 (owner answer Q10): the edit after the submit, null for a drive with no edit.
  'editWindow',
  'savedAt',
  'form',
  'values',
  'fromProfile',
  // R1-152: the drive has year fields.
  'examYears',
  'allowedOptions',
  'visibleFields',
  'sections',
  'eligibility',
  'fee',
  'uploads',
  'files',
  'applicationNo',
  'submittedAt',
  'place',
  // R1-69: the payment state of the application (null for a draft).
  'paymentState',
  'applicant',
  // R1-61 P12: the profile snapshot of the preview.
  'profile',
  'checklist',
  'declaration',
  'declarations',
  'documents',
  'applicantName',
  // R1-153: the latest date that a field "not in the future" accepts.
  'latestDay',
].sort();

// A new account CAND(1995-06-15, male, UR, IN-WB).
const NEW_P1: CandValues = { ...P1 };

describe('the start of an application draft', () => {
  it('TC-R1-14-01 starts a draft with the profile values in the drive database', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    const central = await w.auditCounts();

    const res = await start(c, p1.cookie, DBW, { 'User-Agent': 'tc-r1-14-01' });
    expect(res.status, res.text).toBe(201);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    const body = bodyOf(res);
    expect(Object.keys(body).sort()).toEqual(DRAFT_KEYS);
    expect(body).toMatchObject({
      driveCode: DBW,
      configVersion: 1,
      version: 1,
      state: 'draft',
      window: 'open',
      savedAt: null,
      fee: { onlinePaise: 17000 },
      applicationNo: null,
      submittedAt: null,
      place: null,
    });
    expect(body.values).toStrictEqual(P1_FORM);
    expect(Object.keys(body.values as object)).toEqual(Object.keys(P1_FORM));
    expect(body.examYears).toEqual({ class_x_year: 2011, hs_year: 2013, graduation_year: 2016 });
    expect(body.fromProfile).toStrictEqual(PROFILE_KEYS);
    expect(body.allowedOptions).toStrictEqual({});
    expect(statesOf(res)).toEqual(['not_started', 'not_started', 'not_started']);
    expect((body.sections as { id: string }[]).map((s) => s.id)).toEqual([
      'personal',
      'service',
      'education',
    ]);

    // The row in the drive database.
    const row = await draftRow(w, DBW, p1.id);
    expect(row).toMatchObject({
      candidate_id: p1.id,
      config_version: 1,
      rules_version: 'wbp_cons_2024.v1',
      saved_sections: [],
      version: 1,
    });
    // R1-152: the row has each profile value of the drive, also of the 2 hidden year fields.
    expect(row?.field_values).toStrictEqual({ ...P1_FORM, hs_year: 2013, graduation_year: 2016 });
    expect(await driveRows(w, DBW, 'application')).toEqual([]);
    // R1-23 (owner decision 2026-12-15, drive 0014): the start writes 1 outbox row of the draft
    // key (the negative draft id).
    const outbox = await driveRows(w, DBW, 'summary_outbox');
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.application_id).toBe(`-${String(row?.id)}`);
    expect(outbox[0]?.payload).toMatchObject({
      application_no: null,
      candidate_id: p1.id,
      application_state: 'draft',
      version: 1,
      deleted: false,
    });
    for (const code of OTHER_DRIVES) {
      expect(await driveRows(w, code, 'application_draft'), code).toEqual([]);
      expect(await driveEvents(w, code), code).toEqual([]);
      expect(await driveChanges(w, code), code).toEqual([]);
    }
    expect(await w.auditCounts()).toStrictEqual(central);

    // 1 audit event and 1 audit change in the drive database.
    const events = await driveEvents(w, DBW);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'application.draft_started',
      actor_role: 'candidate',
      actor_id: p1.id,
      object_type: 'application_draft',
      object_id: p1.id,
      device: 'tc-r1-14-01',
      request_id: res.headers['x-request-id'],
      ip: IPA,
    });
    // The event holds the values that the draft starts with (design §14.1).
    expect(events[0]?.new_value).toStrictEqual({
      driveCode: DBW,
      configVersion: 1,
      values: { ...P1_FORM, hs_year: 2013, graduation_year: 2016 },
    });
    // R1-23 (drive 0014): the outbox row of the draft is the second change.
    const changes = await driveChanges(w, DBW);
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({
      table_name: 'application_draft',
      operation: 'INSERT',
      actor_role: 'candidate',
      actor_id: p1.id,
      request_id: res.headers['x-request-id'],
    });
    expect(changes[1]).toMatchObject({
      table_name: 'summary_outbox',
      operation: 'INSERT',
      actor_role: 'candidate',
      actor_id: p1.id,
      request_id: res.headers['x-request-id'],
    });
  });

  it('TC-R1-14-03 10 starts at the same time make 1 draft', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    for (let run = 0; run < 20; run += 1) {
      const made = await cand(w, c, NEW_P1);
      const answers = await Promise.all(
        Array.from({ length: 10 }, () => start(c, made.cookie, DBW)),
      );
      const statuses = answers.map((res) => res.status).sort();
      expect(statuses, `run ${String(run)}`).toEqual([
        200, 200, 200, 200, 200, 200, 200, 200, 200, 201,
      ]);
      for (const res of answers) {
        expect(bodyOf(res).version).toBe(1);
        expect(bodyOf(res).values).toStrictEqual(P1_FORM);
      }
      const rows = (await driveRows(w, DBW, 'application_draft')).filter(
        (row) => row.candidate_id === made.id,
      );
      expect(rows).toHaveLength(1);
      const events = (await driveEvents(w, DBW, 'application.draft_started')).filter(
        (row) => row.object_id === made.id,
      );
      expect(events).toHaveLength(1);
      const changes = (await driveChanges(w, DBW, 'application_draft')).filter(
        (row) => row.actor_id === made.id,
      );
      expect(changes.map((row) => row.operation)).toEqual(['INSERT']);
      // R1-23 (drive 0014): 1 outbox row for the 1 draft.
      const outbox = (await driveRows(w, DBW, 'summary_outbox')).filter(
        (o) => (o.payload as Row).candidate_id === made.id,
      );
      expect(outbox).toHaveLength(1);
    }
    expect(await driveRows(w, DBW, 'summary_outbox')).toHaveLength(20);
    expect(eventsOf(c, 'application_draft_failed')).toEqual([]);
  });

  it('TC-R1-14-04 each drive database has its own draft', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    const central = await w.auditCounts();
    const codes = ['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024'];
    for (const code of codes) {
      const res = await start(c, p1.cookie, code);
      expect(res.status, `${code} ${res.text}`).toBe(201);
      expect(bodyOf(res).driveCode).toBe(code);
      expect((bodyOf(res).values as Record<string, unknown>).category).toBe('G');
      if (code === 'wbp_si_2024') {
        expect(
          (bodyOf(res).form as { sections: { id: string }[] }).sections.map((s) => s.id),
        ).toEqual(['personal', 'department', 'post', 'education']);
      }
    }
    for (const code of codes) {
      const rows = await driveRows(w, code, 'application_draft');
      expect(
        rows.map((row) => row.candidate_id),
        code,
      ).toEqual([p1.id]);
      const events = await driveEvents(w, code);
      expect(
        events.map((row) => row.action),
        code,
      ).toEqual(['application.draft_started']);
    }
    expect(await driveRows(w, 'kp_si_2023', 'application_draft')).toEqual([]);
    expect(await driveEvents(w, 'kp_si_2023')).toEqual([]);
    expect(await w.auditCounts()).toStrictEqual(central);
  });

  it('TC-R1-14-05 the window of the start, to the last millisecond, in UTC and in IST', async () => {
    const w = world();
    const zone = process.env.TZ;
    const cases: [string, number | null][] = [
      ['2024-03-06T18:30:00.999Z', null],
      ['2024-03-06T18:30:01.000Z', 201],
      ['2024-04-05T18:29:00.000Z', 201],
      ['2024-04-05T18:29:59.999Z', 201],
      ['2024-04-05T18:30:00.000Z', null],
    ];
    try {
      for (const tz of ['UTC', 'Asia/Kolkata']) {
        process.env.TZ = tz;
        for (const [clock, status] of cases) {
          setClock(w, clock);
          const c = await w.c();
          const made = await cand(w, c, NEW_P1);
          if (status === null) {
            await expectNothingWritten(w, async () => {
              const res = await start(c, made.cookie, DBW);
              expectError(res, 409, 'drive_not_open');
            });
          } else {
            const res = await start(c, made.cookie, DBW);
            expect(res.status, `${tz} ${clock} ${res.text}`).toBe(status);
          }
        }
      }
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('TC-R1-14-06 a drive that is not ready, not known or not a drive code gives 404', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    await seedVersion(w, { code: 't_creating', version: 1, state: 'creating' });
    await seedVersion(w, { code: 't_failed', version: 1, state: 'failed' });
    await seedVersion(w, { code: 't_badhash', version: 1 });
    await w.pg.guardOff('prb_central', (client) =>
      client.query(
        "insert into public.drive_database (drive_code, host, port, database_name, state) values ('t_noversion', 'localhost', 5432, 'prb_drive_t_noversion', 'ready')",
      ),
    );
    // As the superuser: 1 character of the content of t_badhash changes.
    await w.central(async (client) => {
      await client.query(
        'alter table drive_config_version disable trigger drive_config_version_insert_only',
      );
      try {
        await client.query(
          'alter table drive_config_version drop constraint if exists drive_config_version_content_hash_check',
        );
        await client.query(
          "update drive_config_version set content = overlay(content placing 'X' from 3 for 1) where drive_code = 't_badhash'",
        );
      } finally {
        await client.query(
          'alter table drive_config_version enable trigger drive_config_version_insert_only',
        );
      }
    });

    const both = async (code: string): Promise<void> => {
      for (const res of [await start(c, p1.cookie, code), await readDraft(c, p1.cookie, code)]) {
        expectError(res, 404, 'drive_not_found');
        if (code === 't_badhash') {
          const lines = eventsOf(c, 'drive_config_unreadable').filter(
            (line) => line.requestId === res.headers['x-request-id'],
          );
          expect(lines).toHaveLength(1);
          expect(lines[0]).toMatchObject({
            driveCode: 't_badhash',
            code: 'content_hash_mismatch',
            version: 1,
          });
          const text = JSON.stringify(lines[0]);
          for (const part of ['formatVersion', 'eligibility', 'Constable']) {
            expect(text).not.toContain(part);
          }
        }
      }
    };
    await expectNothingWritten(w, async () => {
      for (const code of [
        't_creating',
        't_failed',
        't_noversion',
        't_badhash',
        'zz_unknown_2024',
      ]) {
        await both(code);
      }
    });

    // The code pattern stops the 3 last codes before any query of the drives: while prb_app cannot
    // read the registry, the answers stay 404 (a query gives 500). The login guard still reads the
    // account in prb_central (R1-116), so the database stays open.
    const bad = ['WBP_CONS_2024', 'wbp_cons_2024%27%20OR%201%3D1--', 'a'.repeat(300)];
    await w.central((client) => client.query('revoke select on drive_database from prb_app'));
    try {
      for (const code of bad) await both(code);
      expectError(await readDraft(c, p1.cookie, 'zz_unknown_2024'), 500, 'internal_error');
    } finally {
      await w.central((client) => client.query('grant select on drive_database to prb_app'));
    }
    expect(eventsOf(c, 'application_draft_failed')).toHaveLength(1);
  });

  it('TC-R1-14-07 a start outside the window gives 409; a read with no draft gives 404', async () => {
    const w = world();
    setClock(w, T1);
    let c = await w.c();
    const p1 = await cand(w, c, P1);
    // (a) kp_si_2023 closed on 21 September 2023.
    await expectNothingWritten(w, async () => {
      expectError(await start(c, p1.cookie, 'kp_si_2023'), 409, 'drive_not_open');
    });
    // (b) At T2, wbp_si_2024 is before its window.
    setClock(w, T2);
    c = await w.c();
    let cookie = await w.login(c, p1.mobile, p1.password);
    await expectNothingWritten(w, async () => {
      expectError(await start(c, cookie, 'wbp_si_2024'), 409, 'drive_not_open');
    });
    // (c) At T1: no draft in kp_si_2023.
    setClock(w, T1);
    c = await w.c();
    cookie = await w.login(c, p1.mobile, p1.password);
    await expectNothingWritten(w, async () => {
      expectError(await readDraft(c, cookie, 'kp_si_2023'), 404, 'draft_not_found');
    });
  });

  it('TC-R1-14-08 the profile and the advisory eligibility decide the start', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const refused = async (cookie: string, code: string, error: string): Promise<void> => {
      await expectNothingWritten(w, async () => {
        expectError(await start(c, cookie, code), 409, error);
      });
    };

    const p2 = await cand(w, c, P2);
    await refused(p2.cookie, DBW, 'not_eligible');

    const p5 = await cand(w, c, P5);
    const p5Start = await start(c, p5.cookie, DBW);
    expect(p5Start.status).toBe(201);
    // The advisory result: unknown, the age depends on the claim answers of the form.
    const p5Rules = bodyOf(p5Start).eligibility as {
      overall: string;
      rules: { ruleId: string; outcome: string; reason: string | null }[];
    };
    expect(p5Rules.overall).toBe('unknown');
    expect(p5Rules.rules.find((rule) => rule.ruleId === 'age')).toMatchObject({
      outcome: 'unknown',
      reason: 'depends_on_form',
    });

    const p3 = await cand(w, c, P3);
    const p3Start = await start(c, p3.cookie, 'wbp_si_2024');
    expect(p3Start.status).toBe(201);
    const p3Rules = bodyOf(p3Start).eligibility as {
      overall: string;
      rules: { ruleId: string; outcome: string }[];
    };
    expect(p3Rules.overall).toBe('unknown');
    expect(p3Rules.rules.find((rule) => rule.ruleId === 'post_gender')?.outcome).toBe('unknown');

    // The account (b) of TC-R1-13-22: personal only.
    const b = await bare(w, c, '1995-06-15');
    expect(
      (await w.put('personal', b.cookie, { version: 0, ...personal('male', 'UR') })).status,
    ).toBe(200);
    await expectNothingWritten(w, async () => {
      const res = await start(c, b.cookie, DBW);
      expect(res.status).toBe(409);
      expect(res.body).toStrictEqual({
        error: 'profile_incomplete',
        missingSections: ['address', 'education', 'languages'],
        requestId: res.headers['x-request-id'],
      });
    });

    const old = await cand(w, c, { ...P1, dob: '1983-12-31' });
    await refused(old.cookie, DBW, 'not_eligible');
  });

  it('TC-R1-152-36 a candidate who did not confirm the preview of the profile can start', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    // The profile is complete by the requests of the sections only: no page and no confirmation.
    const p1 = await cand(w, c, P1);
    const res = await start(c, p1.cookie, DBW);
    expect(res.status, res.text).toBe(201);
  });

  it('TC-R1-14-01 (body) a start body with a key gives 400', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    await expectNothingWritten(w, async () => {
      const res = await call(c, 'post', APP(DBW), { cookie: p1.cookie, body: { version: 1 } });
      expectError(res, 400, 'bad_request');
    });
  });
});
