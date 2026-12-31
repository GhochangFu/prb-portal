// R1-22: the read of the edit (EV), the window, the access rules and the state of the application
// (held, cancelled, only a draft) of the edit routes.
import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import type { ApiApp, Row } from './account-world.js';
import {
  B1,
  DE,
  DE2,
  DF,
  DN,
  E1,
  E3,
  E6,
  EDIT,
  EDIT_FIELDS,
  EDIT_OTP,
  EDIT_VERIFY,
  E_AFTER,
  E_BEFORE,
  E_LAST,
  E_MID,
  E_OPEN,
  account,
  again,
  applicationOf,
  body,
  call,
  draftOf,
  draftRowOf,
  editDrive,
  editSmsJobs,
  editToken,
  eo,
  eov,
  ev,
  expectCode,
  expectPlainError,
  moveTo,
  plus,
  rowsOf,
  save,
  setClock,
  setState,
  submittedOn,
  type EditDrive,
  type Person,
} from './edit-world.js';
import { routesOf } from './helpers.js';
import type { ProfileWorld } from './profile-world.js';
import { SECTION, countsOf, readDraft, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

const STAFF_COOKIE = '__Host-prb_staff';

async function setup(...codes: EditDrive[]): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  const list: EditDrive[] = codes.length === 0 ? [DE] : codes;
  for (const code of list) await editDrive(w, code);
  return { w, c: await w.c() };
}

function bodyOf(res: request.Response): Record<string, unknown> {
  expect(res.status, res.text).toBe(200);
  return res.body as Record<string, unknown>;
}

describe('the read of the edit and the window', () => {
  it('TC-R1-22-07 EV in the window: the edit facts and the current values; no audit row', async () => {
    const { w, c } = await setup();
    const a1 = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a1, E_MID);
    const before = await countsOf(w, DE, a1.id);
    const view = bodyOf(await ev(c, a1.cookie, DE));
    expect(view).toMatchObject({
      applicationNo: 'TE240000001',
      version: 1,
      window: 'open',
      held: false,
      cancelled: false,
      opensAt: '2024-04-08T00:00:00+05:30',
      closesAt: '2024-04-14T23:59:59+05:30',
      maxEdits: 1,
      editsUsed: 0,
      editsLeft: 1,
      fields: EDIT_FIELDS,
    });
    const values = (view.view as { values: Record<string, unknown> }).values;
    expect(values.service_years).toBe(3);
    expect(values.govt_organisation).toBe('Kolkata Police');
    expect(values.category).toBe('G');
    expect(await countsOf(w, DE, a1.id)).toStrictEqual(before);
  });

  it('TC-R1-97-71 (api) the draft has the edit facts of its drive; null with no window or no field', async () => {
    const { w, c } = await setup(DE, DN, DF);
    const view = async (code: string, person: Person) => {
      const made = await draftOf(w, c, code, person);
      return bodyOf(await readDraft(c, made.cookie, code)).editWindow;
    };
    expect(await view(DE, E1)).toEqual({
      opensAt: '2024-04-08T00:00:00+05:30',
      closesAt: '2024-04-14T23:59:59+05:30',
      maxEdits: 1,
      // The order of the form, not of the edit window.
      fields: ['category', 'govt_organisation', 'service_years', 'class_x_year'],
    });
    expect(await view(DN, E3)).toBeNull();
    expect(await view(DF, E6)).toBeNull();
  });

  it('TC-R1-121-02 the submitted application has the edit dates only while an edit is possible', async () => {
    const { w, c } = await setup(DE, DE2, DN, DF);
    const read = async (cookie: string, code: string) =>
      bodyOf(await readDraft(c, cookie, code)).editWindow;
    const dates = {
      opensAt: '2024-04-08T00:00:00+05:30',
      closesAt: '2024-04-14T23:59:59+05:30',
    };
    const fields = ['category', 'govt_organisation', 'service_years', 'class_x_year'];

    const a1 = await submittedOn(w, c, DE, E1);
    const before = await countsOf(w, DE, a1.id);
    // Before the window, in the window, and after its last second.
    for (const [at, shown] of [
      [E_BEFORE, true],
      [E_MID, true],
      [E_LAST, true],
      [E_AFTER, false],
    ] as const) {
      await moveTo(w, c, a1, at);
      expect(await read(a1.cookie, DE), at).toEqual(
        shown ? { ...dates, maxEdits: 1, fields } : null,
      );
    }
    // The server refuses each edit of a held or a cancelled application.
    await moveTo(w, c, a1, E_MID);
    for (const state of ['held', 'cancelled'] as const) {
      await setState(w, DE, a1.id, state);
      expect(await read(a1.cookie, DE), state).toBeNull();
    }
    await setState(w, DE, a1.id, 'submitted');
    expect(await countsOf(w, DE, a1.id)).toStrictEqual(before);

    // No window, and a window with no field.
    const a3 = await submittedOn(w, c, DN, E3);
    expect(await read(a3.cookie, DN)).toBeNull();
    const a6 = await submittedOn(w, c, DF, E6);
    expect(await read(a6.cookie, DF)).toBeNull();

    // The count is the count that is left: 2, then 1, then no dates.
    const a2 = await submittedOn(w, c, DE2, again(E1, 2));
    await moveTo(w, c, a2, E_MID);
    expect(await read(a2.cookie, DE2)).toEqual({ ...dates, maxEdits: 2, fields });
    for (const [version, years, left] of [
      [1, 5, { ...dates, maxEdits: 1, fields }],
      [2, 6, null],
    ] as const) {
      setClock(w, plus(E_MID, 120 * version));
      const token = await editToken(w, c, a2, DE2);
      const saved = await save(c, a2.cookie, DE2, body(token, { service_years: years }, version));
      expect(saved.status, saved.text).toBe(200);
      expect(await read(a2.cookie, DE2), `after edit ${String(version)}`).toEqual(left);
    }
  });

  for (const [id, code] of [
    ['TC-R1-22-08', DN],
    ['TC-R1-22-09', DF],
  ] as const) {
    it(`${id} no edit window or no editable field: window none, EO and E 409 edit_not_available`, async () => {
      const { w, c } = await setup(code);
      const a1 = await submittedOn(w, c, code, E1);
      await moveTo(w, c, a1, E_MID);
      const row = await applicationOf(w, code, a1.id);
      const view = bodyOf(await ev(c, a1.cookie, code));
      expect(view.window).toBe('none');
      expect(view).not.toHaveProperty('fields');
      expect(view.editsLeft).toBe(0);
      const otp = await eo(c, a1.cookie, code);
      expectCode(otp, 409, 'edit_not_available');
      expectPlainError(otp);
      expectCode(await save(c, a1.cookie, code, B1('x'.repeat(43))), 409, 'edit_not_available');
      expect(await editSmsJobs(w)).toEqual([]);
      expect(await applicationOf(w, code, a1.id)).toStrictEqual(row);
    });
  }

  it('TC-R1-22-10 the window: not open before opensAt; open at opensAt', async () => {
    const { w, c } = await setup();
    const a1 = await submittedOn(w, c, DE, E1);
    // (a) E_BEFORE.
    await moveTo(w, c, a1, E_BEFORE);
    expectCode(await eo(c, a1.cookie, DE), 409, 'edit_window_not_open');
    expect(await editSmsJobs(w)).toEqual([]);
    expect(bodyOf(await ev(c, a1.cookie, DE)).window).toBe('not_open');
    // (b) E_OPEN.
    await moveTo(w, c, a1, E_OPEN);
    const token = await editToken(w, c, a1, DE);
    expect(bodyOf(await save(c, a1.cookie, DE, B1(token))).version).toBe(2);
    const edits = await rowsOf(w, DE, 'application_edit');
    expect(edits.map((row) => (row.edited_at as Date).toISOString())).toEqual([
      '2024-04-07T18:30:00.000Z',
    ]);
  });

  it('TC-R1-22-11 the window: open at the last moment; closed after it', async () => {
    const { w, c } = await setup();
    // (a) The token from E_LAST - 60 s; E at E_LAST.
    const a1 = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a1, plus(E_LAST, -60));
    const token = await editToken(w, c, a1, DE);
    await moveTo(w, c, a1, E_LAST);
    expect(bodyOf(await save(c, a1.cookie, DE, B1(token))).version).toBe(2);
    const edits = await rowsOf(w, DE, 'application_edit');
    expect(edits.map((row) => (row.edited_at as Date).toISOString())).toEqual([
      '2024-04-14T18:29:59.999Z',
    ]);
    // (b) A new A1: E at E_AFTER with a token from E_LAST - 60 s.
    const b1 = await submittedOn(w, c, DE, again(E1, 1));
    await moveTo(w, c, b1, plus(E_LAST, -60));
    const late = await editToken(w, c, b1, DE);
    await moveTo(w, c, b1, E_AFTER);
    const row = await applicationOf(w, DE, b1.id);
    const jobs = (await editSmsJobs(w)).length;
    expectCode(await save(c, b1.cookie, DE, B1(late)), 409, 'edit_window_closed');
    expect(await applicationOf(w, DE, b1.id)).toStrictEqual(row);
    expectCode(await eo(c, b1.cookie, DE), 409, 'edit_window_closed');
    expect(await editSmsJobs(w)).toHaveLength(jobs);
    expect(await rowsOf(w, DE, 'application_edit')).toHaveLength(1);
  });

  it('TC-R1-22-12 the window is checked at the save, not only at the OTP', async () => {
    const { w, c } = await setup();
    const a1 = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a1, '2024-04-14T18:29:50.000Z');
    const token = await editToken(w, c, a1, DE);
    await moveTo(w, c, a1, E_AFTER);
    const row = await applicationOf(w, DE, a1.id);
    const before = await countsOf(w, DE, a1.id);
    expectCode(await save(c, a1.cookie, DE, B1(token)), 409, 'edit_window_closed');
    expect(await applicationOf(w, DE, a1.id)).toStrictEqual(row);
    expect((await applicationOf(w, DE, a1.id))?.edit_count).toBe(0);
    expect(await countsOf(w, DE, a1.id)).toStrictEqual(before);
  });

  it('TC-R1-22-13 the section save of a submitted application stays locked in the window', async () => {
    const { w, c } = await setup();
    const a1 = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a1, E_MID);
    const draft = await draftRowOf(w, DE, a1.id);
    const row = await applicationOf(w, DE, a1.id);
    const res = await call(c, 'put', SECTION(DE, 'service'), {
      cookie: a1.cookie,
      body: { version: Number(draft?.version), values: { service_group: 'H', service_years: 5 } },
    });
    expectCode(res, 409, 'application_submitted');
    expect(await draftRowOf(w, DE, a1.id)).toStrictEqual(draft);
    expect(await applicationOf(w, DE, a1.id)).toStrictEqual(row);
  });
});

describe('the access rules of the edit routes', () => {
  it('TC-R1-22-63 no session gives 401; another Origin or no Origin gives 403; no write', async () => {
    const { w, c } = await setup();
    const a1 = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a1, E_MID);
    const row = await applicationOf(w, DE, a1.id);
    const answers: request.Response[] = [];
    // (a) No cookie.
    for (const res of [
      await ev(c, undefined, DE),
      await eo(c, undefined, DE),
      await eov(c, undefined, DE, '123456'),
      await save(c, undefined, DE, B1('x'.repeat(43))),
    ]) {
      expectCode(res, 401, 'unauthorized');
      answers.push(res);
    }
    // (b) Another Origin and (c) no Origin on the 3 POST.
    for (const origin of ['https://evil.example', null]) {
      for (const res of [
        await eo(c, a1.cookie, DE, {}, { origin }),
        await eov(c, a1.cookie, DE, '123456', { origin }),
        await save(c, a1.cookie, DE, B1('x'.repeat(43)), { origin }),
      ]) {
        expectCode(res, 403, 'forbidden');
        answers.push(res);
      }
    }
    // A read with another Origin: the Origin rule is for a method that changes data only
    // (originAllowed of @prb/http), so EV gives 200 and writes nothing.
    const evil = await call(c, 'get', EDIT(DE), {
      cookie: a1.cookie,
      origin: 'https://evil.example',
    });
    expect(evil.status, evil.text).toBe(200);
    expect(await editSmsJobs(w)).toEqual([]);
    expect(await applicationOf(w, DE, a1.id)).toStrictEqual(row);
    expect(await rowsOf(w, DE, 'application_edit')).toEqual([]);
    for (const res of answers) {
      expect(res.text).not.toContain('TE240000001');
      expect(res.text).not.toContain('RITWIK');
    }
  });

  it('TC-R1-22-64 another candidate, IDs from the browser, a staff session and an unknown drive', async () => {
    const { w, c } = await setup();
    const a1 = await submittedOn(w, c, DE, E1);
    setClock(w, E_MID);
    const e3 = await account(w, c, E3);
    const row = await applicationOf(w, DE, a1.id);
    expectCode(await ev(c, e3.cookie, DE), 404, 'application_not_found');
    expectCode(await eo(c, e3.cookie, DE), 404, 'application_not_found');
    expect(await editSmsJobs(w)).toEqual([]);
    const ids = await save(c, e3.cookie, DE, {
      ...B1('x'.repeat(43)),
      candidateId: a1.id,
      applicationId: a1.applicationId,
    });
    expectCode(ids, 400, 'bad_request');
    // A staff session of the admin group is not a candidate session.
    const m = await w.m();
    const { sessions } = m.app.get<StaffRuntime>(STAFF_RUNTIME, { strict: false });
    const staffId = randomUUID();
    const staff = await sessions.create(staffId, await sessions.generation(staffId));
    if (staff === undefined) throw new Error('no staff session');
    const staffRes = await ev(c, `${STAFF_COOKIE}=${staff.token}`, DE);
    expectCode(staffRes, 401, 'unauthorized');
    // An unknown drive.
    expectCode(await ev(c, e3.cookie, 't_none_2024'), 404, 'drive_not_found');
    expect(await applicationOf(w, DE, a1.id)).toStrictEqual(row);
    for (const res of [ids, staffRes]) expect(res.text).not.toContain('TE240000001');
  });

  it('TC-R1-22-65 only a draft: EV, EO and E give 409 application_not_submitted', async () => {
    const { w, c } = await setup();
    const e6 = await draftOf(w, c, DE, E6);
    await moveTo(w, c, e6, E_MID);
    const draft = await draftRowOf(w, DE, e6.id);
    expectCode(await ev(c, e6.cookie, DE), 409, 'application_not_submitted');
    expectCode(await eo(c, e6.cookie, DE), 409, 'application_not_submitted');
    expectCode(await save(c, e6.cookie, DE, B1('x'.repeat(43))), 409, 'application_not_submitted');
    expect(await editSmsJobs(w)).toEqual([]);
    expect(await draftRowOf(w, DE, e6.id)).toStrictEqual(draft);
  });

  it('TC-R1-22-67 no route takes an application number and a date of birth in place of a session', async () => {
    const { c } = await setup();
    const res = await call(c, 'get', `${EDIT(DE)}?applicationNo=TE240000001&dob=1996-02-20`);
    expectCode(res, 401, 'unauthorized');
    const edit = routesOf(c.app).filter((route) => route.includes('/application/edit'));
    expect(edit).toStrictEqual(
      [
        'GET /candidate/v1/drives/:driveCode/application/edit',
        'POST /candidate/v1/drives/:driveCode/application/edit',
        'PUT /candidate/v1/drives/:driveCode/application/edit',
        'PATCH /candidate/v1/drives/:driveCode/application/edit',
        'DELETE /candidate/v1/drives/:driveCode/application/edit',
        'POST /candidate/v1/drives/:driveCode/application/edit/otp',
        'GET /candidate/v1/drives/:driveCode/application/edit/otp',
        'PUT /candidate/v1/drives/:driveCode/application/edit/otp',
        'PATCH /candidate/v1/drives/:driveCode/application/edit/otp',
        'DELETE /candidate/v1/drives/:driveCode/application/edit/otp',
        'POST /candidate/v1/drives/:driveCode/application/edit/otp/verify',
        'GET /candidate/v1/drives/:driveCode/application/edit/otp/verify',
        'PUT /candidate/v1/drives/:driveCode/application/edit/otp/verify',
        'PATCH /candidate/v1/drives/:driveCode/application/edit/otp/verify',
        'DELETE /candidate/v1/drives/:driveCode/application/edit/otp/verify',
        // R1-85: the uploads of the edit window.
        'POST /candidate/v1/drives/:driveCode/application/edit/files',
        'GET /candidate/v1/drives/:driveCode/application/edit/files',
        'PUT /candidate/v1/drives/:driveCode/application/edit/files',
        'PATCH /candidate/v1/drives/:driveCode/application/edit/files',
        'DELETE /candidate/v1/drives/:driveCode/application/edit/files',
        'POST /candidate/v1/drives/:driveCode/application/edit/files/:uploadId/confirm',
        'GET /candidate/v1/drives/:driveCode/application/edit/files/:uploadId/confirm',
        'PUT /candidate/v1/drives/:driveCode/application/edit/files/:uploadId/confirm',
        'PATCH /candidate/v1/drives/:driveCode/application/edit/files/:uploadId/confirm',
        'DELETE /candidate/v1/drives/:driveCode/application/edit/files/:uploadId/confirm',
      ].sort(),
    );
    // Each of them is under the session guard: no cookie gives 401.
    for (const route of edit) {
      const [method = '', path = ''] = route.split(' ');
      const res = await call(
        c,
        method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete',
        path.replace(':driveCode', DE),
        method === 'GET' ? {} : { body: {} },
      );
      expect(res.status, route).toBe(401);
    }
  });

  it('TC-R1-22-67 (b) with a session, the methods that are not served give 404', async () => {
    const { w, c } = await setup();
    const a1 = await submittedOn(w, c, DE, E1);
    const routes: [string, 'get' | 'put' | 'patch' | 'delete'][] = [
      [EDIT(DE), 'put'],
      [EDIT(DE), 'patch'],
      [EDIT(DE), 'delete'],
      [EDIT_OTP(DE), 'get'],
      [EDIT_OTP(DE), 'put'],
      [EDIT_OTP(DE), 'patch'],
      [EDIT_OTP(DE), 'delete'],
      [EDIT_VERIFY(DE), 'get'],
      [EDIT_VERIFY(DE), 'put'],
      [EDIT_VERIFY(DE), 'patch'],
      [EDIT_VERIFY(DE), 'delete'],
    ];
    for (const [path, method] of routes) {
      const res = await call(c, method, path, {
        cookie: a1.cookie,
        ...(method === 'get' ? {} : { body: {} }),
      });
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });
});

describe('a held or a cancelled application', () => {
  it('TC-R1-22-69 held: EV shows held; EO and E 409 application_held; after the release E 200', async () => {
    const { w, c } = await setup();
    const a1 = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a1, E_MID);
    const token = await editToken(w, c, a1, DE);
    await setState(w, DE, a1.id, 'held');
    const view = bodyOf(await ev(c, a1.cookie, DE));
    expect(view).toMatchObject({ window: 'open', held: true });
    const jobs = (await editSmsJobs(w)).length;
    await moveTo(w, c, a1, plus(E_MID, 61));
    expectCode(await eo(c, a1.cookie, DE), 409, 'application_held');
    expectCode(await save(c, a1.cookie, DE, B1(token)), 409, 'application_held');
    expect(await editSmsJobs(w)).toHaveLength(jobs);
    expect(await rowsOf(w, DE, 'application_edit')).toEqual([]);
    // The release by the PRB admin (the state of the row goes back to submitted).
    await setState(w, DE, a1.id, 'submitted');
    const again1 = await editToken(w, c, a1, DE);
    expect(bodyOf(await save(c, a1.cookie, DE, B1(again1))).version).toBe(2);
  });

  it('TC-R1-22-70 cancelled: EV shows cancelled; EO and E 409 application_cancelled; no write', async () => {
    const { w, c } = await setup();
    const a1 = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a1, E_MID);
    const token = await editToken(w, c, a1, DE);
    await setState(w, DE, a1.id, 'cancelled');
    expect(bodyOf(await ev(c, a1.cookie, DE))).toMatchObject({ held: false, cancelled: true });
    const row: Row | undefined = await applicationOf(w, DE, a1.id);
    const jobs = (await editSmsJobs(w)).length;
    await moveTo(w, c, a1, plus(E_MID, 61));
    expectCode(await eo(c, a1.cookie, DE), 409, 'application_cancelled');
    expectCode(await save(c, a1.cookie, DE, B1(token)), 409, 'application_cancelled');
    expect(await editSmsJobs(w)).toHaveLength(jobs);
    expect(await applicationOf(w, DE, a1.id)).toStrictEqual(row);
  });
});
