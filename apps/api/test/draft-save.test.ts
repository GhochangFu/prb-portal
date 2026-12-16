// The save of a section of an application draft (R1-14): PUT
// /candidate/v1/drives/:driveCode/application/sections/:sectionId with { version, values }. A save
// checks only the fields of the section, merges them into the draft, drops the values of hidden
// fields, writes the row and 1 audit event in the drive database, and gives the view. Equal values
// write nothing; a version that is not the stored version gives 409.
import { describe, expect, it } from 'vitest';
import { eventsOf, expectError } from './account-world.js';
import {
  APP,
  BIG_SECTIONS,
  EDU_W,
  P1,
  P1_FORM,
  P4,
  SECTION,
  SVC_E,
  SVC_H,
  SVC_N,
  T1,
  bigEdit,
  bodyOf,
  call,
  draftRow,
  driveChanges,
  driveEvents,
  driveRows,
  expectInvalid,
  expectNothingWritten,
  fullDraft,
  personal,
  readDraft,
  saveSection,
  seedVersion,
  setClock,
  start,
  statesOf,
  testDrive,
  textEdit,
  cand,
  useDraftWorld,
  withDraft,
} from './draft-world.js';

const world = useDraftWorld();

const DBW = 'wbp_cons_2024';

interface RuleItem {
  ruleId: string;
  outcome: string;
  reason: string | null;
  text: { en: string; bn: string };
}

function eligibilityOf(body: Record<string, unknown>): { overall: string; rules: RuleItem[] } {
  return body.eligibility as { overall: string; rules: RuleItem[] };
}

function ruleOf(body: Record<string, unknown>, ruleId: string): RuleItem | undefined {
  return eligibilityOf(body).rules.find((rule) => rule.ruleId === ruleId);
}

function valuesOf(body: Record<string, unknown>): Record<string, unknown> {
  return body.values as Record<string, unknown>;
}

describe('the save of a section of an application draft', () => {
  it('TC-R1-14-17 a save of a section writes the row and 1 audit event', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const central = await w.auditCounts();

    const res = await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N, {
      'User-Agent': 'tc-r1-14-17',
    });
    expect(res.status, res.text).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = bodyOf(res);
    expect(body).toMatchObject({ version: 2, savedAt: '2024-03-10T06:30:00.000Z' });
    expect(statesOf(res)).toEqual(['not_started', 'complete', 'not_started']);
    const eligibility = eligibilityOf(body);
    expect(eligibility.overall).toBe('eligible');
    expect(eligibility.rules).toHaveLength(1);
    expect(eligibility.rules[0]).toMatchObject({
      ruleId: 'age',
      outcome: 'meets',
      text: { en: 'Age on 1 January 2024: 18 to 30 years' },
    });

    const row = await draftRow(w, DBW, p1.id);
    expect(row).toMatchObject({ version: 2, saved_sections: ['service'] });
    expect(row?.field_values).toStrictEqual({ ...P1_FORM, ...SVC_N });

    // The start wrote the first event and change of the test.
    const events = await driveEvents(w, DBW);
    expect(events.map((row) => row.action)).toEqual([
      'application.draft_started',
      'application.draft_saved',
    ]);
    expect(events[1]).toMatchObject({
      action: 'application.draft_saved',
      actor_role: 'candidate',
      actor_id: p1.id,
      object_type: 'application_draft',
      object_id: p1.id,
      old_value: { section: 'service', values: {} },
      new_value: { section: 'service', values: { service_group: 'N', nco: false, msp: false } },
      device: 'tc-r1-14-17',
      request_id: res.headers['x-request-id'],
    });
    // R1-23 (drive 0014): the start also wrote the outbox row of the draft; the save writes none.
    const changes = await driveChanges(w, DBW);
    expect(changes.map((row) => [row.table_name, row.operation])).toEqual([
      ['application_draft', 'INSERT'],
      ['summary_outbox', 'INSERT'],
      ['application_draft', 'UPDATE'],
    ]);
    expect(changes[2]).toMatchObject({
      table_name: 'application_draft',
      operation: 'UPDATE',
      actor_role: 'candidate',
      actor_id: p1.id,
    });
    expect(await driveRows(w, DBW, 'summary_outbox')).toHaveLength(1);
    expect(await w.auditCounts()).toStrictEqual(central);
  });

  it('TC-R1-14-02 a repeated start gives the saved draft and writes nothing', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    expect((await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N)).status).toBe(200);

    await expectNothingWritten(w, async () => {
      const first = await start(c, p1.cookie, DBW);
      const second = await start(c, p1.cookie, DBW);
      for (const res of [first, second]) {
        expect(res.status, res.text).toBe(200);
        expect(bodyOf(res).version).toBe(2);
        expect(valuesOf(bodyOf(res)).service_group).toBe('N');
        expect(statesOf(res)[1]).toBe('complete');
      }
      expect(second.body).toStrictEqual(first.body);
    });
    expect(
      (await driveRows(w, DBW, 'application_draft')).filter((row) => row.candidate_id === p1.id),
    ).toHaveLength(1);
  });

  it('TC-R1-14-10 3 reads give the body of the last save and write nothing', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const last = await fullDraft(c, p1.cookie);

    await expectNothingWritten(w, async () => {
      const answers = [
        await readDraft(c, p1.cookie, DBW),
        await readDraft(c, p1.cookie, DBW),
        await readDraft(c, p1.cookie, DBW),
      ];
      for (const res of answers) {
        expect(res.status, res.text).toBe(200);
        expect(res.body).toStrictEqual(last.body);
      }
    });
    const body = bodyOf(last);
    expect(body.version).toBe(4);
    expect(statesOf(last)).toEqual(['complete', 'complete', 'complete']);
    expect(valuesOf(body)).toStrictEqual({ ...P1_FORM, ...SVC_N, ...EDU_W });
    expect(eligibilityOf(body).overall).toBe('eligible');
    expect(body.savedAt).toBe('2024-03-10T06:30:00.000Z');
  });

  it('TC-R1-14-14 a change of the profile shows in the draft; a save confirms it', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    await fullDraft(c, p1.cookie);

    // (a) The profile category becomes SC (R1-12).
    const changed = await w.put('personal', p1.cookie, { version: 4, ...personal('male', 'SC') });
    expect(changed.status, changed.text).toBe(200);

    // (b) The read shows the profile value; personal is not complete.
    await expectNothingWritten(w, async () => {
      const res = await readDraft(c, p1.cookie, DBW);
      expect(res.status, res.text).toBe(200);
      const body = bodyOf(res);
      expect(valuesOf(body).category).toBe('C');
      expect(statesOf(res)[0]).toBe('incomplete');
      expect(ruleOf(body, 'age')?.text.en).toBe('Age on 1 January 2024: 18 to 35 years');
      expect(body.fee).toStrictEqual({ onlinePaise: 2000 });
      expect(body.version).toBe(4);
    });

    // (c) A save of personal confirms the profile value: 1 event with only the changed value.
    const eventsBefore = await driveEvents(w, DBW, 'application.draft_saved');
    const res = await saveSection(c, p1.cookie, DBW, 'personal', 4, {});
    expect(res.status, res.text).toBe(200);
    expect(bodyOf(res).version).toBe(5);
    expect(statesOf(res)[0]).toBe('complete');
    const events = await driveEvents(w, DBW, 'application.draft_saved');
    expect(events).toHaveLength(eventsBefore.length + 1);
    const event = events.at(-1);
    expect(event).toMatchObject({ object_type: 'application_draft' });
    expect(event?.old_value).toStrictEqual({ section: 'personal', values: { category: 'G' } });
    expect(event?.new_value).toStrictEqual({ section: 'personal', values: { category: 'C' } });
  });

  it('TC-R1-14-15 a new configuration version does not change a draft before the corrigendum', async () => {
    // Design §8.4: the system changes nothing before the PRB admin approves the re-check. A draft
    // keeps the version it started with; a new draft starts with the new version.
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    await fullDraft(c, p1.cookie);
    await seedVersion(w, {
      code: DBW,
      version: 2,
      edit: (config) => {
        const rules = config.rules as { age: { bands: { id: string; maxYears: number }[] } };
        const band = rules.age.bands.find((one) => one.id === 'g_mf');
        if (band === undefined) throw new Error('no band g_mf');
        band.maxYears = 27;
      },
    });

    // (a) The read uses version 1 of the draft and writes nothing.
    await expectNothingWritten(w, async () => {
      const res = await readDraft(c, p1.cookie, DBW);
      expect(res.status, res.text).toBe(200);
      const body = bodyOf(res);
      expect(body.configVersion).toBe(1);
      expect(ruleOf(body, 'age')?.outcome).toBe('meets');
      expect(ruleOf(body, 'age')?.text.en).not.toContain('27');
      expect(eligibilityOf(body).overall).not.toBe('not_eligible');
    });

    // (b) The save checks with version 1 and the row keeps version 1.
    const res = await saveSection(c, p1.cookie, DBW, 'service', 4, { ...SVC_N, nco: true });
    expect(res.status, res.text).toBe(200);
    expect(bodyOf(res).version).toBe(5);
    expect(bodyOf(res).configVersion).toBe(1);
    expect(await draftRow(w, DBW, p1.id)).toMatchObject({
      config_version: 1,
      rules_version: 'wbp_cons_2024.v1',
    });

    // (c) A new draft starts with version 2.
    const p4 = await cand(w, c, P4);
    const started = await start(c, p4.cookie, DBW);
    expect(started.status, started.text).toBe(201);
    expect(bodyOf(started).configVersion).toBe(2);
    expect(await draftRow(w, DBW, p4.id)).toMatchObject({ config_version: 2 });
  });

  it('TC-R1-14-15 (d) a later closing date of a new version applies to all 3 routes', async () => {
    // The window is the window of the drive (the current version); the rules stay those of the
    // version of the draft.
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    await seedVersion(w, {
      code: DBW,
      version: 2,
      edit: (config) => {
        config.closesAt = '2024-04-20T23:59:59+05:30';
        config.editWindow = {
          opensAt: '2024-04-22T00:00:00+05:30',
          closesAt: '2024-04-28T23:59:59+05:30',
          maxEdits: 1,
        };
      },
    });
    setClock(w, '2024-04-10T12:00:00+05:30');
    // A new login: the session of the start ended with the time.
    p1.cookie = await w.login(c, p1.mobile, p1.password);

    const read = await readDraft(c, p1.cookie, DBW);
    expect(read.status, read.text).toBe(200);
    expect(bodyOf(read)).toMatchObject({
      window: 'open',
      closesAt: '2024-04-20T23:59:59+05:30',
      configVersion: 1,
    });
    const saved = await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N);
    expect(saved.status, saved.text).toBe(200);
    expect(bodyOf(saved)).toMatchObject({ window: 'open', configVersion: 1 });
    const again = await start(c, p1.cookie, DBW);
    expect(again.status, again.text).toBe(200);
    expect(bodyOf(again)).toMatchObject({ window: 'open', configVersion: 1 });
  });

  it('TC-R1-14-15 (e) an earlier closing date of a new version closes all 3 routes', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    await seedVersion(w, {
      code: DBW,
      version: 2,
      edit: (config) => {
        config.closesAt = '2024-03-20T23:59:59+05:30';
      },
    });
    setClock(w, '2024-03-25T12:00:00+05:30');
    p1.cookie = await w.login(c, p1.mobile, p1.password);

    await expectNothingWritten(w, async () => {
      const read = await readDraft(c, p1.cookie, DBW);
      expect(read.status, read.text).toBe(200);
      expect(bodyOf(read)).toMatchObject({ window: 'closed', configVersion: 1 });
      expectError(await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N), 409, 'drive_not_open');
      expectError(await start(c, p1.cookie, DBW), 409, 'drive_not_open');
    });
  });

  it('TC-R1-14-16 a drive with a 4th section from the configuration works with no code change', async () => {
    const w = world();
    setClock(w, T1);
    await testDrive(w, 't_text_2024', textEdit);
    const c = await w.c();
    const p1 = await cand(w, c, P1);

    const started = await start(c, p1.cookie, 't_text_2024');
    expect(started.status, started.text).toBe(201);
    const body = bodyOf(started);
    const sections = (body.form as { sections: { id: string; title: unknown }[] }).sections;
    expect(sections).toHaveLength(4);
    expect(sections[3]).toStrictEqual({
      id: 'other',
      title: { en: 'Other details', bn: 'অন্যান্য তথ্য' },
    });
    expect(body.visibleFields).toEqual(
      expect.arrayContaining(['identification_mark', 'name_in_bengali']),
    );

    const res = await saveSection(c, p1.cookie, 't_text_2024', 'other', 1, {
      identification_mark: 'Mole on the left cheek',
    });
    expect(res.status, res.text).toBe(200);
    expect(bodyOf(res).version).toBe(2);
    expect(statesOf(res)[3]).toBe('complete');
    expect(valuesOf(bodyOf(res)).identification_mark).toBe('Mole on the left cheek');
    expect(
      (await driveRows(w, 't_text_2024', 'application_draft')).map((row) => row.candidate_id),
    ).toEqual([p1.id]);
    expect(await driveRows(w, DBW, 'application_draft')).toEqual([]);
  });

  it('R1-14 review: a save that makes the draft larger than 64 KiB gives 422 draft_too_large; nothing is written', async () => {
    const w = world();
    setClock(w, T1);
    await testDrive(w, 't_big_2024', bigEdit);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    expect((await start(c, p1.cookie, 't_big_2024')).status).toBe(201);
    // 1900 characters of 4 bytes each: about 7600 bytes for each field, 15 KiB for each section.
    const long = '\u{1F600}'.repeat(1900);
    let version = 1;
    for (const id of BIG_SECTIONS.slice(0, 4)) {
      const res = await saveSection(c, p1.cookie, 't_big_2024', id, version, {
        [`${id}_a`]: long,
        [`${id}_b`]: long,
      });
      expect(res.status, `${id} ${res.text.slice(0, 200)}`).toBe(200);
      version = bodyOf(res).version as number;
    }
    const before = await draftRow(w, 't_big_2024', p1.id);
    const events = (await driveEvents(w, 't_big_2024')).length;

    const res = await saveSection(c, p1.cookie, 't_big_2024', 'big5', version, {
      big5_a: long,
      big5_b: long,
    });
    expectError(res, 422, 'draft_too_large');
    expect(await draftRow(w, 't_big_2024', p1.id)).toStrictEqual(before);
    expect(await driveEvents(w, 't_big_2024')).toHaveLength(events);
    expect(eventsOf(c, 'application_draft_failed')).toEqual([]);
  });

  it('TC-R1-14-27 the values of hidden fields are dropped', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const stored = async (): Promise<Record<string, unknown>> =>
      (await draftRow(w, DBW, p1.id))?.field_values as Record<string, unknown>;
    const serviceKeys = ['service_years', 'service_months', 'service_days'];

    // (a) Group N hides the 3 service fields.
    const a = await saveSection(c, p1.cookie, DBW, 'service', 1, {
      ...SVC_N,
      service_years: 5,
      service_months: 0,
      service_days: 0,
    });
    expect(a.status, a.text).toBe(200);
    for (const key of serviceKeys) {
      expect(await stored()).not.toHaveProperty(key);
      expect(valuesOf(bodyOf(a))).not.toHaveProperty(key);
    }

    // (b) Group H shows them.
    const b = await saveSection(c, p1.cookie, DBW, 'service', 2, SVC_H(3, 0, 0));
    expect(b.status, b.text).toBe(200);
    expect(await stored()).toMatchObject({ service_years: 3, service_months: 0, service_days: 0 });

    // (c) Group N again: the 3 values are removed, and the audit event names them.
    const cRes = await saveSection(c, p1.cookie, DBW, 'service', 3, SVC_N);
    expect(cRes.status, cRes.text).toBe(200);
    for (const key of serviceKeys) expect(await stored()).not.toHaveProperty(key);
    const event = (await driveEvents(w, DBW, 'application.draft_saved')).at(-1);
    const oldValues = (event?.old_value as { values: Record<string, unknown> }).values;
    const newValues = (event?.new_value as { values: Record<string, unknown> }).values;
    for (const key of serviceKeys) {
      expect(oldValues).toHaveProperty(key);
      expect(newValues).not.toHaveProperty(key);
    }

    // (d) hs_passed false hides hs_year and graduation_year.
    const d = await saveSection(c, p1.cookie, DBW, 'education', 4, {
      class_x_year: 2011,
      hs_passed: false,
      hs_year: 2013,
      graduation_year: 2016,
    });
    expect(d.status, d.text).toBe(200);
    const afterD = await stored();
    expect(afterD).toMatchObject({ class_x_year: 2011, hs_passed: false });
    expect(afterD).not.toHaveProperty('hs_year');
    expect(afterD).not.toHaveProperty('graduation_year');

    // (e) msp false hides msp_from.
    const e = await saveSection(c, p1.cookie, DBW, 'service', 5, {
      ...SVC_N,
      msp_from: '2021-06-01',
    });
    expect(e.status, e.text).toBe(200);
    expect(await stored()).not.toHaveProperty('msp_from');
  });

  it('TC-R1-14-28 the errors of other sections do not block a save', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);

    const a = await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N);
    expect(a.status, a.text).toBe(200);
    expect(statesOf(a)).toEqual(['not_started', 'complete', 'not_started']);

    const b = await saveSection(c, p1.cookie, DBW, 'education', 2, EDU_W);
    expect(b.status, b.text).toBe(200);
    expect(bodyOf(b).version).toBe(3);
    expect(statesOf(b)[2]).toBe('complete');
    expect(valuesOf(bodyOf(b))).toMatchObject(SVC_N);
    expect((await draftRow(w, DBW, p1.id))?.field_values).toMatchObject({ ...SVC_N, ...EDU_W });
  });

  it('TC-R1-14-29 an unknown section gives 404 section_not_found; no draft gives 404', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const p4 = await cand(w, c, P4);
    const ids = [
      'address',
      'Service',
      'other',
      encodeURIComponent("x'; drop table application_draft; --"),
      'a'.repeat(101),
    ];

    await expectNothingWritten(w, async () => {
      for (const id of ids) {
        const res = await call(c, 'put', SECTION(DBW, id), {
          cookie: p1.cookie,
          body: { version: 1, values: {} },
        });
        expectError(res, 404, 'section_not_found');
      }
      const res = await saveSection(c, p4.cookie, DBW, 'service', 1, {});
      expectError(res, 404, 'draft_not_found');
    });
    expect(await driveRows(w, DBW, 'application_draft')).toHaveLength(1);
    expect(await driveRows(w, DBW, 'application')).toEqual([]);
  });

  it('TC-R1-14-30 unknown fields give 422; a body of a wrong form gives 400; the size limit', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const path = SECTION(DBW, 'service');
    // (i) points the save at the draft of another candidate.
    const p4 = await cand(w, c, P4);

    await expectNothingWritten(w, async () => {
      // (a) A field that no section has.
      expectInvalid(
        await saveSection(c, p1.cookie, DBW, 'service', 1, { ...SVC_N, height_cm: 170 }),
        [{ fieldId: 'height_cm', code: 'unknown_field' }],
      );
      // (b) A field of another section.
      expectInvalid(
        await saveSection(c, p1.cookie, DBW, 'service', 1, { ...SVC_N, class_x_year: 2011 }),
        [{ fieldId: 'class_x_year', code: 'unknown_field' }],
      );
      // (c) The keys __proto__ and constructor (a raw text: JSON.parse makes own keys).
      const raw =
        '{"version":1,"values":{"service_group":"N","nco":false,"msp":false,' +
        '"__proto__":{"polluted":true},"constructor":{"polluted":true}}}';
      expectInvalid(await call(c, 'put', path, { cookie: p1.cookie, raw }), [
        { fieldId: '__proto__', code: 'unknown_field' },
        { fieldId: 'constructor', code: 'unknown_field' },
      ]);
      expect(Object.keys(Object.prototype)).toEqual([]);
      expect(Reflect.get({}, 'polluted')).toBeUndefined();

      // (d) to (i): 400.
      const bad: unknown[] = [
        { values: SVC_N },
        { version: '1', values: SVC_N },
        { version: 0, values: SVC_N },
        { version: 1, values: [] },
        { version: 1, values: SVC_N, candidateId: p4.id },
      ];
      for (const body of bad) {
        const res = await call(c, 'put', path, { cookie: p1.cookie, body });
        expectError(res, 400, 'bad_request');
      }
      expectError(
        await call(c, 'put', path, { cookie: p1.cookie, raw: '{"version":1,"values":' }),
        400,
        'bad_request',
      );

      // (k) 16385 bytes.
      const text = JSON.stringify({ version: 1, values: SVC_N });
      const over = await call(c, 'put', path, {
        cookie: p1.cookie,
        raw: text + ' '.repeat(16385 - text.length),
      });
      expectError(over, 413, 'payload_too_large');
    });

    // (j) 16384 bytes.
    const text = JSON.stringify({ version: 1, values: SVC_N });
    const res = await call(c, 'put', path, {
      cookie: p1.cookie,
      raw: text + ' '.repeat(16384 - text.length),
    });
    expect(res.status, res.text).toBe(200);
    expect(bodyOf(res).version).toBe(2);
  });

  it('TC-R1-14-37 the version of a save: 409 draft_changed; a retry of equal values gives 200', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    expect((await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N)).status).toBe(200);

    await expectNothingWritten(w, async () => {
      // (a) An old version with other values.
      expectError(await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_E), 409, 'draft_changed');
      // (b) An old version with the stored values: the retry after a lost answer.
      const b = await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N);
      expect(b.status, b.text).toBe(200);
      expect(bodyOf(b).version).toBe(2);
      // (c) A version from the future.
      expectError(await saveSection(c, p1.cookie, DBW, 'service', 3, SVC_E), 409, 'draft_changed');
    });

    // (d) The stored version.
    const d = await saveSection(c, p1.cookie, DBW, 'service', 2, SVC_E);
    expect(d.status, d.text).toBe(200);
    expect(bodyOf(d).version).toBe(3);
    expect(valuesOf(bodyOf(d)).service_group).toBe('E');
  });

  it('TC-R1-14-41 a save after the close of the window gives 409; a read is allowed', async () => {
    const w = world();
    setClock(w, T1);
    let c = await w.c();
    const p1 = await withDraft(w, c, P1);
    expect((await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N)).status).toBe(200);

    // (a) The last millisecond of the window.
    setClock(w, '2024-04-05T18:29:59.999Z');
    c = await w.c();
    const cookie = await w.login(c, p1.mobile, p1.password);
    const a = await saveSection(c, cookie, DBW, 'education', 2, EDU_W);
    expect(a.status, a.text).toBe(200);
    expect(bodyOf(a).version).toBe(3);

    // (b), (c), (e) The window is closed.
    setClock(w, '2024-04-05T18:30:00.000Z');
    await expectNothingWritten(w, async () => {
      expectError(
        await saveSection(c, cookie, DBW, 'service', 3, { ...SVC_N, nco: true }),
        409,
        'drive_not_open',
      );
      expectError(await saveSection(c, cookie, DBW, 'education', 3, EDU_W), 409, 'drive_not_open');
      // (d) The read.
      const d = await readDraft(c, cookie, DBW);
      expect(d.status, d.text).toBe(200);
      expect(bodyOf(d).version).toBe(3);
      expect(valuesOf(bodyOf(d))).toMatchObject({ ...SVC_N, ...EDU_W });
      expectError(await call(c, 'post', APP(DBW), { cookie, body: {} }), 409, 'drive_not_open');
    });
  });
});
