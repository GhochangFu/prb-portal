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
  E1,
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
