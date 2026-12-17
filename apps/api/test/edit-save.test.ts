// R1-22: the save of an edit (E): the allowed fields, the values, the edit count, the rules, the
// fee, the record of the edit, the audit event and the answers of a refusal.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ApiApp, Row } from './account-world.js';
import {
  B1,
  DE,
  DE10,
  DE2,
  DFEE,
  E1,
  E2,
  E4,
  E5,
  E_MID,
  again,
  applicationOf,
  body,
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
  fullFee,
  moveTo,
  plus,
  requestCode,
  rowsOf,
  save,
  submittedOn,
  type EditDrive,
  type Person,
  type Submitted,
} from './edit-world.js';
import { F1 } from '@prb/files/test-support';
import { APP as APP_LOGIN, driveDb, withLogin } from '@prb/test-world';
import { SVC_H, driveChanges, saveSection } from './draft-world.js';
import { fileRows, link } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import { countsOf, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

type JsonObject = Record<string, unknown>;

async function setup(...codes: EditDrive[]): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  const list: EditDrive[] = codes.length === 0 ? [DE] : codes;
  for (const code of list) await editDrive(w, code);
  return { w, c: await w.c() };
}

function bodyOf(res: request.Response): JsonObject {
  expect(res.status, res.text).toBe(200);
  return res.body as JsonObject;
}

function valuesOf(view: JsonObject): JsonObject {
  return (view.view as { values: JsonObject }).values;
}

function extraOf(row: Row | undefined): JsonObject {
  if (row === undefined) throw new Error('no application');
  return row.extra_fields as JsonObject;
}

/** A submitted application of the person on the drive, the clock at E_MID and a token. */
async function ready(
  w: ProfileWorld,
  c: ApiApp,
  person: Person,
  options: { code?: EditDrive; values?: JsonObject; service?: 'H' | 'N' } = {},
): Promise<{ a: Submitted; token: string; code: EditDrive }> {
  const code = options.code ?? DE;
  const a = await submittedOn(w, c, code, person, options);
  await moveTo(w, c, a, E_MID);
  const token = await editToken(w, c, a, code);
  return { a, token, code };
}

/** The row, the edit rows and the counts do not change (no write). */
async function unchanged(
  w: ProfileWorld,
  code: string,
  a: Submitted,
): Promise<() => Promise<void>> {
  const row = await applicationOf(w, code, a.id);
  const edits = await rowsOf(w, code, 'application_edit');
  const counts = await countsOf(w, code, a.id);
  return async () => {
    expect(await applicationOf(w, code, a.id)).toStrictEqual(row);
    expect(await rowsOf(w, code, 'application_edit')).toStrictEqual(edits);
    expect(await countsOf(w, code, a.id)).toStrictEqual(counts);
  };
}

describe('the allowed fields and the values of an edit', () => {
  it('TC-R1-22-14 E with B1: 200, version 2; only service_years changes in the row', async () => {
    const { w, c } = await setup();
    const { a, token } = await ready(w, c, E1);
    const before = await applicationOf(w, DE, a.id);
    const view = bodyOf(await save(c, a.cookie, DE, B1(token)));
    expect(view).toMatchObject({ version: 2, editsUsed: 1, editsLeft: 0 });
    expect(valuesOf(view).service_years).toBe(5);
    const after = await applicationOf(w, DE, a.id);
    expect(extraOf(after)).toStrictEqual({ ...extraOf(before), service_years: 5 });
    const skip = ['extra_fields', 'edit_count', 'summary_version', 'changed_at'];
    const rest = (row: Row | undefined): JsonObject =>
      Object.fromEntries(Object.entries(row ?? {}).filter(([key]) => !skip.includes(key)));
    expect(rest(after)).toStrictEqual(rest(before));
    expect(after).toMatchObject({
      application_no: 'TE24000001',
      config_version: 1,
      fee: '0.00',
      payment_state: 'not_required',
      edit_count: 1,
    });
  });

  it('TC-R1-22-15 a field not in the list: 422 field_not_editable with the field IDs; all or nothing', async () => {
    const { w, c } = await setup();
    const { a, token } = await ready(w, c, E1);
    const check = await unchanged(w, DE, a);
    const cases: [JsonObject, string[]][] = [
      [{ gender: 'F' }, ['gender']],
      [{ service_years: 5, gender: 'F' }, ['gender']],
      [{ birth_date: '1990-01-01', domicile_state: '10' }, ['birth_date', 'domicile_state']],
    ];
    for (const [changes, fields] of cases) {
      const res = await save(c, a.cookie, DE, body(token, changes));
      expectCode(res, 422, 'field_not_editable', { fields });
      expectPlainError(res, 'fields');
    }
    await check();
    // The token stays valid (TC-R1-22-26).
    expect(bodyOf(await save(c, a.cookie, DE, B1(token))).editsUsed).toBe(1);
  });

  it('TC-R1-22-16 an empty change gives 422 no_change; a bad body gives 400', async () => {
    const { w, c } = await setup();
    const { a, token } = await ready(w, c, E1);
    const check = await unchanged(w, DE, a);
    const empty = await save(c, a.cookie, DE, body(token, {}));
    expectCode(empty, 422, 'no_change');
    expectPlainError(empty);
    for (const bad of [
      { version: 1, verificationToken: token },
      body(token, { xyz: 1 }),
      { ...B1(token), applicationNo: 'TE24000002' },
    ]) {
      const res = await save(c, a.cookie, DE, bad);
      expectCode(res, 400, 'bad_request');
      expectPlainError(res);
    }
    await check();
  });

  it('TC-R1-22-18 the current value: 422 no_change; no count, no audit row; the token stays', async () => {
    const { w, c } = await setup();
    const { a, token } = await ready(w, c, E1);
    const check = await unchanged(w, DE, a);
    const res = await save(c, a.cookie, DE, body(token, { service_years: 3 }));
    expectCode(res, 422, 'no_change');
    await check();
    const view = bodyOf(await ev(c, a.cookie, DE));
    expect(view).toMatchObject({ editsUsed: 0, version: 1 });
    expect(bodyOf(await save(c, a.cookie, DE, B1(token))).version).toBe(2);
  });

  it('TC-R1-22-19 the text of govt_organisation is stored as the R1-14 section save stores it', async () => {
    const { w, c } = await setup();
    const bengali = '  কলকাতা পুলিশ  ';
    const cases: [string, string][] = [
      ['a', 'A'.repeat(200)],
      ['c', bengali],
      ['d', bengali.normalize('NFD')],
      ['e', 'Kolkata  Police'],
      ['f', '  Kolkata Police '],
    ];
    let n = 0;
    for (const [id, text] of cases) {
      n += 1;
      // The value that the section save of a draft stores for the same text.
      const draft = await draftOf(w, c, DE, again(E5, 40 + n), {
        values: { govt_organisation: text },
      });
      const saved = ((await draftRowOf(w, DE, draft.id))?.field_values as JsonObject)
        .govt_organisation;
      const { a, token } = await ready(w, c, again(E1, n));
      const res = await save(c, a.cookie, DE, body(token, { govt_organisation: text }));
      expect(res.status, `${id}: ${res.text}`).toBe(200);
      const stored = extraOf(await applicationOf(w, DE, a.id)).govt_organisation;
      expect(stored, id).toBe(saved);
      expect(stored, id).toBe(text.normalize('NFC'));
      const edits = await rowsOf(w, DE, 'application_edit');
      expect(edits.at(-1)?.new_values, id).toStrictEqual({ govt_organisation: stored });
    }
    // (b) 201 characters.
    const { a, token } = await ready(w, c, again(E1, 9));
    const check = await unchanged(w, DE, a);
    const res = await save(c, a.cookie, DE, body(token, { govt_organisation: 'A'.repeat(201) }));
    expect(res.status, res.text).toBe(422);
    expect((res.body as JsonObject).error).toBe('draft_invalid');
    expectPlainError(res, 'fields');
    await check();
  });

  it('TC-R1-22-20 a hidden field has no value: 422 draft_invalid with the field', async () => {
    const { w, c } = await setup();
    const { a, token } = await ready(w, c, E1, {
      values: { govt_employed: false, govt_organisation: null },
    });
    const check = await unchanged(w, DE, a);
    const res = await save(c, a.cookie, DE, body(token, { govt_organisation: 'Kolkata Police' }));
    expect(res.status, res.text).toBe(422);
    expect((res.body as JsonObject).error).toBe('draft_invalid');
    const fields = (res.body as { fields: { fieldId?: string }[] }).fields;
    expect(fields.map((item) => item.fieldId)).toStrictEqual(['govt_organisation']);
    expectPlainError(res, 'fields');
    await check();
  });

  it('TC-R1-22-21 an upload slot is not a form field (400); the upload of a submitted application gives 409', async () => {
    const { w, c } = await setup();
    const { a, token } = await ready(w, c, E1);
    const check = await unchanged(w, DE, a);
    const res = await save(c, a.cookie, DE, body(token, { photo: 'x' }));
    expectCode(res, 400, 'bad_request');
    // (b) A guard of the R1-16 lock.
    const files = await fileRows(DE, a.id);
    const upload = await link(c, a.cookie, DE, 'photo', F1);
    expectCode(upload, 409, 'application_submitted');
    expect(await fileRows(DE, a.id)).toStrictEqual(files);
    await check();
  });
});

describe('the edit count', () => {
  it('TC-R1-22-23 the count is reached: EO and E 409 edit_limit_reached with maxEdits', async () => {
    const { w, c } = await setup();
    const a = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a, E_MID);
    const early = await editToken(w, c, a, DE);
    await moveTo(w, c, a, plus(E_MID, 61));
    const token = await editToken(w, c, a, DE);
    expect(bodyOf(await save(c, a.cookie, DE, B1(token))).version).toBe(2);
    const jobs = (await editSmsJobs(w)).length;
    // (a) EO, after the resend time of the OTP.
    await moveTo(w, c, a, plus(E_MID, 122));
    const otp = await eo(c, a.cookie, DE);
    expectCode(otp, 409, 'edit_limit_reached', { maxEdits: 1 });
    expectPlainError(otp, 'maxEdits');
    expect(await editSmsJobs(w)).toHaveLength(jobs);
    // (b) E with version 2 and a token from before the edit.
    const res = await save(c, a.cookie, DE, body(early, { service_years: 6 }, 2));
    expectCode(res, 409, 'edit_limit_reached', { maxEdits: 1 });
    expect(extraOf(await applicationOf(w, DE, a.id)).service_years).toBe(5);
    expect(bodyOf(await ev(c, a.cookie, DE)).editsLeft).toBe(0);
  });

  it('TC-R1-22-24 maxEdits 2: edits 1 and 2 give 200; edit 3 gives 409 with maxEdits 2', async () => {
    const { w, c } = await setup(DE2);
    const a = await submittedOn(w, c, DE2, E1);
    let at = E_MID;
    for (const [n, years] of [
      [1, 5],
      [2, 6],
    ] as const) {
      await moveTo(w, c, a, at);
      const token = await editToken(w, c, a, DE2);
      const view = bodyOf(await save(c, a.cookie, DE2, body(token, { service_years: years }, n)));
      expect(view.version).toBe(n + 1);
      at = plus(at, 61);
    }
    await moveTo(w, c, a, at);
    const otp = await eo(c, a.cookie, DE2);
    expectCode(otp, 409, 'edit_limit_reached', { maxEdits: 2 });
    const edits = await rowsOf(w, DE2, 'application_edit');
    expect(edits.map((row) => row.edit_no)).toStrictEqual([1, 2]);
  });

  it('TC-R1-22-25 maxEdits 10: 10 edits give 200; the 11th gives 409 with maxEdits 10', async () => {
    const { w, c } = await setup(DE10);
    const a = await submittedOn(w, c, DE10, E1);
    let at = E_MID;
    for (let n = 1; n <= 10; n += 1) {
      await moveTo(w, c, a, at);
      const token = await editToken(w, c, a, DE10);
      const res = await save(c, a.cookie, DE10, body(token, { service_years: 3 + n }, n));
      expect(bodyOf(res).version, String(n)).toBe(n + 1);
      // 61 s before each EO; 1 hour after each fifth EO (the recipient limit of the OTP).
      at = plus(at, n % 5 === 0 ? 3600 : 61);
    }
    await moveTo(w, c, a, at);
    expectCode(await eo(c, a.cookie, DE10), 409, 'edit_limit_reached', { maxEdits: 10 });
    expect(await rowsOf(w, DE10, 'application_edit')).toHaveLength(10);
  });

  it('TC-R1-22-26 only a saved edit counts; a refusal of E keeps the token', async () => {
    const { w, c } = await setup();
    // Test-case difference: the not_eligible step needs a candidate that a change makes not
    // eligible; E5 (TC-R1-22-17) with service_years 0 is that candidate.
    const { a, token } = await ready(w, c, E5);
    const used = async (): Promise<unknown> => bodyOf(await ev(c, a.cookie, DE)).editsUsed;
    expect((await save(c, a.cookie, DE, body(token, { gender: 'F' }))).status).toBe(422);
    expect(await used()).toBe(0);
    expect((await save(c, a.cookie, DE, body(token, { service_years: 3 }))).status).toBe(422);
    expect(await used()).toBe(0);
    const rules = await save(c, a.cookie, DE, body(token, { service_years: 0 }));
    expect(rules.status, rules.text).toBe(409);
    expect((rules.body as JsonObject).error).toBe('not_eligible');
    expect(await used()).toBe(0);
    await moveTo(w, c, a, plus(E_MID, 61));
    const otp = await requestCode(w, c, a, DE);
    const wrong = otp === '000000' ? '111111' : '000000';
    expectCode(await eov(c, a.cookie, DE, wrong), 422, 'otp_invalid');
    expect(await used()).toBe(0);
    const view = bodyOf(await save(c, a.cookie, DE, B1(token)));
    expect(view.editsUsed).toBe(1);
    const edits = await rowsOf(w, DE, 'application_edit');
    expect(edits.map((row) => row.edit_no)).toStrictEqual([1]);
  });
});

/** The document_todo rows of a kind for an application. */
async function todoOf(w: ProfileWorld, code: string, a: Submitted, kind: string): Promise<Row[]> {
  return (await rowsOf(w, code, 'document_todo')).filter(
    (row) => String(row.application_id) === a.applicationId && row.kind === kind,
  );
}

describe('the rules and the fee of an edit', () => {
  it('TC-R1-22-17 the field checks of R1-14: the limits, the type and the rules', async () => {
    const { w, c } = await setup();
    // "5": first the answer of the R1-14 section save for a text in a number field
    // (in the application window, at T1).
    const draft = await draftOf(w, c, DE, again(E1, 21));
    const section = await saveSection(c, draft.cookie, DE, 'service', draft.version, {
      ...SVC_H(3, 0, 0),
      service_years: '5',
    });
    // service_years 0 on E5 (a Home Guard of 33 years, eligible only with the service band).
    const e5 = await ready(w, c, E5);
    const keep = await unchanged(w, DE, e5.a);
    const rules = await save(c, e5.a.cookie, DE, body(e5.token, { service_years: 0 }));
    expectCode(rules, 409, 'not_eligible', { rules: ['min_service'] });
    expectPlainError(rules, 'rules');
    await keep();
    let n = 0;
    for (const changes of [
      { service_years: 4 },
      { service_years: 40 },
      { class_x_year: 1970 },
      { class_x_year: 2023 },
    ]) {
      n += 1;
      const { a, token } = await ready(w, c, again(E1, n));
      const res = await save(c, a.cookie, DE, body(token, changes));
      expect(res.status, `${JSON.stringify(changes)}: ${res.text}`).toBe(200);
    }
    const { a, token } = await ready(w, c, again(E1, 20));
    const check = await unchanged(w, DE, a);
    for (const [id, value] of [
      ['service_years', 41],
      ['service_years', -1],
      ['service_years', 5.5],
      ['class_x_year', 1969],
      ['class_x_year', 2024],
      ['category', null],
      ['category', ''],
      ['category', 'X'],
    ] as const) {
      const res = await save(c, a.cookie, DE, body(token, { [id]: value }));
      expect(res.status, `${id} ${String(value)}: ${res.text}`).toBe(422);
      expect((res.body as JsonObject).error).toBe('draft_invalid');
      const fields = (res.body as { fields: { fieldId?: string }[] }).fields;
      expect(
        fields.filter((item) => item.fieldId === id),
        `${id} ${String(value)}`,
      ).toHaveLength(1);
      expectPlainError(res, 'fields');
    }
    // "5" in the edit: the same answer.
    const text = await save(c, a.cookie, DE, body(token, { service_years: '5' }));
    expect(text.status, text.text).toBe(section.status);
    expect((text.body as JsonObject).error).toBe((section.body as JsonObject).error);
    await check();
  });

  it('TC-R1-22-36 a change that fails a rule: 409 not_eligible with the rule IDs only; the token stays', async () => {
    const { w, c } = await setup();
    const { a, token } = await ready(w, c, E2, { service: 'N' });
    const check = await unchanged(w, DE, a);
    const res = await save(c, a.cookie, DE, body(token, { category: 'G' }));
    expectCode(res, 409, 'not_eligible', { rules: ['age'] });
    expectPlainError(res, 'rules');
    expect(res.text).not.toContain('1992');
    await check();
    const view = bodyOf(await ev(c, a.cookie, DE));
    expect(view).toMatchObject({ editsUsed: 0, version: 1 });
    expect(valuesOf(view).category).toBe('O');
    expect((await save(c, a.cookie, DE, body(token, { category: 'C' }))).status).toBe(200);
  });

  it('TC-R1-22-37 a change of the category: the row and the view have the new category; fee 0 stays', async () => {
    const { w, c } = await setup();
    const { a, token } = await ready(w, c, E1);
    const confirmations = await todoOf(w, DE, a, 'confirmation');
    const view = bodyOf(await save(c, a.cookie, DE, body(token, { category: 'O' })));
    expect(valuesOf(view).category).toBe('O');
    expect(valuesOf(bodyOf(await ev(c, a.cookie, DE))).category).toBe('O');
    expect(await applicationOf(w, DE, a.id)).toMatchObject({
      caste: 'O',
      fee: '0.00',
      payment_state: 'not_required',
      config_version: 1,
    });
    expect(await todoOf(w, DE, a, 'confirmation')).toStrictEqual(confirmations);
  });

  it('TC-R1-22-38 a category pair that is not in the list: 422 category_change_not_allowed', async () => {
    const { w, c } = await setup();
    const e4 = await ready(w, c, E4);
    const check = await unchanged(w, DE, e4.a);
    for (const category of ['G', 'O']) {
      const res = await save(c, e4.a.cookie, DE, body(e4.token, { category }));
      expectCode(res, 422, 'category_change_not_allowed');
      expectPlainError(res);
    }
    await check();
    const e1 = await ready(w, c, E1);
    expect((await save(c, e1.a.cookie, DE, body(e1.token, { category: 'C' }))).status).toBe(200);
  });

  it('TC-R1-22-39 all rules run: service_years 0 fails the service band; the minimum service passes', async () => {
    const { w, c } = await setup();
    // E5: 33 years on 2024-01-01 (born 1990-02-20), category G, Home Guard with 4 years. The band
    // g_mf (18 to 30) does not match; the band ex_hv (18 to 40, minService 3 years) does.
    const { a, token } = await ready(w, c, E5, { values: { service_years: 4 } });
    const check = await unchanged(w, DE, a);
    expectCode(
      await save(c, a.cookie, DE, body(token, { service_years: 0 })),
      409,
      'not_eligible',
      {
        rules: ['min_service'],
      },
    );
    await check();
    const view = bodyOf(await save(c, a.cookie, DE, body(token, { service_years: 3 })));
    expect(valuesOf(view).service_years).toBe(3);
  });

  it('TC-R1-22-41 a lower fee: fee and payment_state change in 1 update; a higher fee: 409 fee_change_not_supported', async () => {
    const { w, c } = await setup(DFEE);
    const { a, token } = await ready(w, c, E1, { code: DFEE });
    expect(await applicationOf(w, DFEE, a.id)).toMatchObject({
      fee: fullFee(),
      payment_state: 'pending',
    });
    const marks = (await driveChanges(w, DFEE, 'application')).length;
    expect((await save(c, a.cookie, DFEE, body(token, { category: 'C' }))).status).toBe(200);
    expect(await applicationOf(w, DFEE, a.id)).toMatchObject({
      fee: '0.00',
      payment_state: 'not_required',
      caste: 'C',
    });
    const changes = (await driveChanges(w, DFEE, 'application')).slice(marks);
    expect(changes.map((row) => row.operation)).toStrictEqual(['UPDATE']);
    const [change] = changes;
    const oldRow = change?.old_row as JsonObject;
    const newRow = change?.new_row as JsonObject;
    expect([oldRow.payment_state, newRow.payment_state]).toStrictEqual(['pending', 'not_required']);
    expect(Number(oldRow.fee)).toBe(Number(fullFee()));
    expect(Number(newRow.fee)).toBe(0);
    // A direct update of the fee alone (as prb_app) breaks application_fee_payment_check.
    const second = await submittedOn(w, c, DFEE, again(E1, 1));
    await expect(
      withLogin(w.pg, APP_LOGIN, driveDb(DFEE), (client) =>
        client.query('update public.application set fee = 0 where id = $1', [second.applicationId]),
      ),
    ).rejects.toThrow(/application_fee_payment_check/);
    // C to G: a higher fee.
    const e4 = await ready(w, c, E4, { code: DFEE });
    const check = await unchanged(w, DFEE, e4.a);
    const res = await save(c, e4.a.cookie, DFEE, body(e4.token, { category: 'G' }));
    expectCode(res, 409, 'fee_change_not_supported');
    expectPlainError(res);
    await check();
  });

  it('TC-R1-22-43 the rules use the profile snapshot, not the current profile', async () => {
    const { w, c } = await setup();
    const { a, token } = await ready(w, c, E1);
    await w.pg.guardOff('prb_central', async (client) => {
      await client.query(
        "update public.candidate_account set date_of_birth = '1990-02-20' where id = $1",
        [a.id],
      );
    });
    const snapshot = (await applicationOf(w, DE, a.id))?.profile_snapshot;
    expect((await save(c, a.cookie, DE, body(token, { category: 'O' }))).status).toBe(200);
    expect((await applicationOf(w, DE, a.id))?.profile_snapshot).toStrictEqual(snapshot);
  });

  it('TC-R1-22-51 an edit of the category adds no confirmation todo row', async () => {
    const { w, c } = await setup();
    const { a, token } = await ready(w, c, E1);
    const before = await todoOf(w, DE, a, 'confirmation');
    expect((await save(c, a.cookie, DE, body(token, { category: 'O' }))).status).toBe(200);
    expect(await todoOf(w, DE, a, 'confirmation')).toStrictEqual(before);
  });
});
