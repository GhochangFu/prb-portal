// R1-85: the link of an upload in the edit window. Only a document that the change makes
// necessary gets a link; each refusal writes nothing.
import { F2, sha } from '@prb/files/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import { driveEvents, seedVersion } from './draft-world.js';
import {
  CASTE,
  CERT,
  CERT_2,
  EDIT_FILES,
  SERVICE_CERT,
  editConfirm,
  editLink,
  editPut,
  editUpload,
  linkBody,
  rowsOfSlot,
  setIssuedAt,
  statesOf,
} from './edit-files-world.js';
import {
  DDOC,
  DDOC2,
  DN,
  E1,
  E2,
  E3,
  E_AFTER,
  E_BEFORE,
  E_MID,
  EDIT_DRIVES,
  YEARS_OF_CERT,
  again,
  body,
  call,
  draftOf,
  editDrive,
  editToken,
  expectCode,
  expectPlainError,
  moveTo,
  plus,
  save,
  setState,
  submitDraft,
  submittedOn,
  type EditDrive,
  type Submitted,
} from './edit-world.js';
import { FILES, expectNothingWritten, link, linkOf } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import { useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

async function setup(...codes: EditDrive[]): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  const list: EditDrive[] = codes.length === 0 ? [DDOC] : codes;
  for (const code of list) await editDrive(w, code);
  return { w, c: await w.c() };
}

async function inWindow(w: ProfileWorld, c: ApiApp, code: EditDrive = DDOC): Promise<Submitted> {
  const a = await submittedOn(w, c, code, E1);
  await moveTo(w, c, a, E_MID);
  return a;
}

describe('the link of an upload in the edit window', () => {
  it('TC-R1-85-02 a change that needs no new document, and a different slot: 409, no row', async () => {
    const { w, c } = await setup(DDOC2);
    const a = await inWindow(w, c, DDOC2);
    await expectNothingWritten(w, async () => {
      for (const over of [
        { changes: { service_years: 5 } },
        { slot: SERVICE_CERT },
        { changes: { service_years: YEARS_OF_CERT } },
      ]) {
        const res = await editLink(c, a.cookie, DDOC2, linkBody(CERT, over));
        expectCode(res, 409, 'document_not_needed');
        expectPlainError(res);
      }
    });
    // Each of the 2 documents of 1 change gets a link.
    const both = { category: 'O', service_years: YEARS_OF_CERT };
    for (const slot of [CASTE, SERVICE_CERT]) {
      const res = await editLink(c, a.cookie, DDOC2, linkBody(CERT, { slot, changes: both }));
      expect(linkOf(res).slot).toBe(slot);
    }
  });

  it('TC-R1-85-03 the pictures and an unknown slot: no link', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    await expectNothingWritten(w, async () => {
      for (const slot of ['photo', 'signature']) {
        const res = await editLink(c, a.cookie, DDOC, linkBody(CERT, { slot }));
        expectCode(res, 409, 'document_not_needed');
      }
      for (const slot of ['document.zz_unknown', 'document', 'video', 'Photo']) {
        const res = await editLink(c, a.cookie, DDOC, linkBody(CERT, { slot }));
        expectCode(res, 404, 'slot_not_found');
      }
    });
  });

  it('TC-R1-85-04 a document of the submitted application can not be replaced', async () => {
    const { w, c } = await setup(DDOC2);
    const a = await submittedOn(w, c, DDOC2, E2, { files: [[CASTE, CERT]] });
    await moveTo(w, c, a, E_MID);
    const before = await rowsOfSlot(DDOC2, a.id);
    expect(before.map((row) => row.state)).toEqual(['checked']);
    await expectNothingWritten(w, async () => {
      for (const changes of [{ category: 'O' }, { category: 'C' }, { service_years: 5 }]) {
        const res = await editLink(c, a.cookie, DDOC2, linkBody(CERT_2, { changes }));
        expect(res.status, res.text).toBeGreaterThanOrEqual(409);
        expect((res.body as { error: string }).error, JSON.stringify(changes)).toBe(
          changes.category === 'O' ? 'no_change' : 'document_not_needed',
        );
      }
    });
    expect(await rowsOfSlot(DDOC2, a.id)).toStrictEqual(before);
  });

  it('TC-R1-85-04 (confirm) a link of the draft can not replace a document or a picture', async () => {
    const { w, c } = await setup(DDOC2);
    const made = await draftOf(w, c, DDOC2, E2, { files: [[CASTE, CERT]] });
    const old: string[] = [];
    for (const slot of [CASTE, 'photo']) {
      const file = slot === CASTE ? CERT_2 : F2;
      old.push(linkOf(await link(c, made.cookie, DDOC2, slot, file)).uploadId);
    }
    await submitDraft(w, c, DDOC2, made);
    await moveTo(w, c, made, E_MID);
    for (const uploadId of old) await setIssuedAt(w, DDOC2, uploadId, plus(E_MID, -60));
    await expectNothingWritten(w, async () => {
      for (const uploadId of old) {
        const res = await editConfirm(c, made.cookie, DDOC2, uploadId);
        expectCode(res, 409, 'document_not_needed');
      }
    });
    expect(await statesOf(DDOC2, made.id)).toEqual(['checked', 'pending']);
  });

  it('TC-R1-85-05 the state, the window and the count: the codes of the edit; no write', async () => {
    const { w, c } = await setup(DDOC, DN);
    const a = await submittedOn(w, c, DDOC, E1);
    // A pending link of the draft on DN, for the confirm on a drive with no window.
    const n = await draftOf(w, c, DN, E3);
    const { uploadId: draftUpload } = linkOf(await link(c, n.cookie, DN, 'photo', F2));
    await submitDraft(w, c, DN, n);
    const d = await draftOf(w, c, DDOC, again(E3, 2));

    await moveTo(w, c, a, E_MID);
    const L = await editPut(c, a.cookie, DDOC);

    const both = async (who: { cookie: string }, code: EditDrive, status: number, error: string) =>
      expectNothingWritten(w, async () => {
        const extra = error === 'edit_limit_reached' ? { maxEdits: 1 } : {};
        const one = await editLink(c, who.cookie, code, linkBody());
        expectCode(one, status, error, extra);
        const two = await editConfirm(c, who.cookie, code, L.uploadId);
        expectCode(two, status, error, extra);
      });

    await moveTo(w, c, a, E_BEFORE);
    await both(a, DDOC, 409, 'edit_window_not_open');
    await moveTo(w, c, a, E_AFTER);
    await both(a, DDOC, 409, 'edit_window_closed');
    await moveTo(w, c, a, plus(E_MID, 60));
    await setState(w, DDOC, a.id, 'held');
    await both(a, DDOC, 409, 'application_held');
    await setState(w, DDOC, a.id, 'cancelled');
    await both(a, DDOC, 409, 'application_cancelled');
    await setState(w, DDOC, a.id, 'submitted');

    await moveTo(w, c, d, plus(E_MID, 61));
    await both(d, DDOC, 409, 'application_not_submitted');
    await moveTo(w, c, n, plus(E_MID, 62));
    await setIssuedAt(w, DN, draftUpload, E_MID);
    await expectNothingWritten(w, async () => {
      const res = await editLink(c, n.cookie, DN, linkBody());
      expectCode(res, 409, 'edit_not_available');
      const confirmed = await editConfirm(c, n.cookie, DN, draftUpload);
      expectCode(confirmed, 409, 'edit_not_available');
      expectCode(await editLink(c, n.cookie, DDOC, linkBody()), 404, 'application_not_found');
      expectCode(await editLink(c, n.cookie, 'zz_none_2024', linkBody()), 404, 'drive_not_found');
      const other = await editConfirm(c, n.cookie, DDOC, L.uploadId);
      expectCode(other, 404, 'application_not_found');
    });

    // The only edit is used (with no new document): the pending upload stays pending.
    const token = await editToken(w, c, a, DDOC);
    const saved = await save(c, a.cookie, DDOC, body(token, { service_years: 5 }));
    expect(saved.status, saved.text).toBe(200);
    await both(a, DDOC, 409, 'edit_limit_reached');
    expect(await statesOf(DDOC, a.id)).toEqual(['pending']);
  });

  it('TC-R1-85-06 an old or a later version: 409 application_changed; no write', async () => {
    const { w, c } = await setup(DDOC2);
    const a = await inWindow(w, c, DDOC2);
    const L = await editPut(c, a.cookie, DDOC2);
    await expectNothingWritten(w, async () => {
      expectCode(
        await editLink(c, a.cookie, DDOC2, linkBody(CERT, { version: 2 })),
        409,
        'application_changed',
      );
      expectCode(
        await editConfirm(c, a.cookie, DDOC2, L.uploadId, { version: 2 }),
        409,
        'application_changed',
      );
    });
    const token = await editToken(w, c, a, DDOC2);
    const saved = await save(c, a.cookie, DDOC2, body(token, { service_years: 5 }));
    expect(saved.status, saved.text).toBe(200);
    await expectNothingWritten(w, async () => {
      expectCode(await editLink(c, a.cookie, DDOC2, linkBody()), 409, 'application_changed');
      expectCode(await editConfirm(c, a.cookie, DDOC2, L.uploadId), 409, 'application_changed');
    });
    // The upload with the new version goes on.
    const done = await editConfirm(c, a.cookie, DDOC2, L.uploadId, { version: 2 });
    expect(done.status, done.text).toBe(200);
  });

  it('TC-R1-85-07 changes that the edit refuses: the refusal of the edit; no row', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const send = (changes: Record<string, unknown>): Promise<request.Response> =>
      editLink(c, a.cookie, DDOC, linkBody(CERT, { changes }));
    await expectNothingWritten(w, async () => {
      expectCode(await send({ gender: 'F' }), 422, 'field_not_editable', { fields: ['gender'] });
      const wrong = await send({ category: 'O', service_years: 'five' });
      expect(wrong.status, wrong.text).toBe(422);
      expect((wrong.body as { error: string }).error).toBe('draft_invalid');
      expectPlainError(wrong, 'fields');
      expectCode(await send({}), 422, 'no_change');
      expect((await send({ zz_unknown: 1 })).status).toBe(400);
    });
    const o = await submittedOn(w, c, DDOC, E2, { files: [[CASTE, CERT]] });
    await moveTo(w, c, o, plus(E_MID, 60));
    const before = await rowsOfSlot(DDOC, o.id);
    await expectNothingWritten(w, async () => {
      const wrong = await editLink(
        c,
        o.cookie,
        DDOC,
        linkBody(CERT, { changes: { category: 'X' } }),
      );
      expect(wrong.status, wrong.text).toBe(422);
      expect((wrong.body as { error: string }).error).toBe('draft_invalid');
      // B is an option of the category field, but the pair O to B is not in the list.
      const pair = await editLink(
        c,
        o.cookie,
        DDOC,
        linkBody(CERT, { changes: { category: 'B' } }),
      );
      expectCode(pair, 422, 'category_change_not_allowed');
      expectPlainError(pair);
    });
    expect(await rowsOfSlot(DDOC, o.id)).toStrictEqual(before);
  });

  it('TC-R1-85-08 a wrong type or size: 422 file_invalid with the limits; no row', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    await expectNothingWritten(w, async () => {
      const limits = { minBytes: 102400, maxBytes: 307200 };
      const cases: [Record<string, unknown>, string, Record<string, unknown>][] = [
        [{ contentType: 'image/jpeg' }, 'type_not_allowed', { allowed: ['application/pdf'] }],
        [{ sizeBytes: 102399 }, 'too_small', { ...limits, sizeBytes: 102399 }],
        [{ sizeBytes: 307201 }, 'too_large', { ...limits, sizeBytes: 307201 }],
      ];
      for (const [over, code, params] of cases) {
        const res = await editLink(c, a.cookie, DDOC, linkBody(CERT, over));
        expect(res.status, res.text).toBe(422);
        expect(res.body).toStrictEqual({
          error: 'file_invalid',
          code,
          params,
          requestId: res.headers['x-request-id'],
        });
      }
    });
    expect(await rowsOfSlot(DDOC, a.id)).toEqual([]);
    // A later version of the drive with other limits: the limits of the own version stay.
    await seedVersion(w, {
      code: DDOC,
      version: 2,
      edit: (config) => {
        EDIT_DRIVES[DDOC](config);
        const { documents } = config.rules as { documents: Record<string, unknown>[] };
        Object.assign(documents[0] ?? {}, { minKb: 10, maxKb: 120 });
      },
    });
    await expectNothingWritten(w, async () => {
      const small = await editLink(c, a.cookie, DDOC, linkBody(CERT, { sizeBytes: 20480 }));
      expect(small.body).toMatchObject({
        error: 'file_invalid',
        code: 'too_small',
        params: { minBytes: 102400, maxBytes: 307200, sizeBytes: 20480 },
      });
    });
    expect(linkOf(await editLink(c, a.cookie, DDOC, linkBody())).slot).toBe(CASTE);
  });

  it('TC-R1-85-12 the limit of the links counts the links of the draft and of the edit', async () => {
    const { w, c } = await setup();
    const made = await draftOf(w, c, DDOC, E1);
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await call(c, 'post', FILES(DDOC), {
        cookie: made.cookie,
        body: {
          slot: 'photo',
          contentType: 'image/jpeg',
          sizeBytes: 20480,
          sha256: sha(CERT.subarray(0, i + 1)),
        },
      });
      ids.push(linkOf(res).uploadId);
    }
    await submitDraft(w, c, DDOC, made);
    await moveTo(w, c, made, E_MID);
    for (const id of ids) await setIssuedAt(w, DDOC, id, plus(E_MID, -600));
    for (let i = 0; i < 17; i += 1) {
      const res = await editLink(c, made.cookie, DDOC, linkBody());
      expect(res.status, `${String(i)} ${res.text}`).toBe(201);
    }
    await expectNothingWritten(w, async () => {
      const res = await editLink(c, made.cookie, DDOC, linkBody());
      expectCode(res, 429, 'too_many_uploads');
      expect(res.headers['retry-after']).toBe('3000');
    });
  });

  it('TC-R1-85-14 the session, the Origin, the body and the other methods', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const id = 'a'.repeat(26);
    await expectNothingWritten(w, async () => {
      expect((await editLink(c, undefined, DDOC, linkBody())).status).toBe(401);
      expect((await editConfirm(c, undefined, DDOC, id)).status).toBe(401);
      const evil = { origin: 'https://evil.example' };
      expect((await editLink(c, a.cookie, DDOC, linkBody(), evil)).status).toBe(403);
      expect((await editConfirm(c, a.cookie, DDOC, id, { version: 1 }, evil)).status).toBe(403);
      const noChanges: Record<string, unknown> = linkBody();
      Reflect.deleteProperty(noChanges, 'changes');
      for (const wrong of [
        {},
        [],
        noChanges,
        linkBody(CERT, { objectKey: 'x' }),
        linkBody(CERT, { version: 0 }),
        linkBody(CERT, { version: '1' }),
        linkBody(CERT, { changes: [] }),
        linkBody(CERT, { changes: { category: { op: 'O' } } }),
        linkBody(CERT, { sizeBytes: 1.5 }),
        linkBody(CERT, { sha256: 'zz' }),
        linkBody(CERT, { slot: '' }),
      ]) {
        const res = await editLink(c, a.cookie, DDOC, wrong);
        expect(res.status, JSON.stringify(wrong)).toBe(400);
      }
      for (const wrong of [{}, { version: 0 }, { version: 1, slot: CASTE }]) {
        const res = await editConfirm(c, a.cookie, DDOC, id, wrong);
        expect(res.status, JSON.stringify(wrong)).toBe(400);
      }
      for (const method of ['get', 'put', 'patch', 'delete'] as const) {
        for (const path of [EDIT_FILES(DDOC), `${EDIT_FILES(DDOC)}/${id}/confirm`]) {
          expect((await call(c, method, path, { cookie: a.cookie })).status, method).toBe(404);
        }
      }
    });
  });

  it('TC-R1-85-19 the upload routes of the draft stay locked in the edit window', async () => {
    const { w, c } = await setup();
    const a = await inWindow(w, c);
    const L = await editPut(c, a.cookie, DDOC);
    await expectNothingWritten(w, async () => {
      expectCode(await link(c, a.cookie, DDOC, CASTE, CERT), 409, 'application_submitted');
      const res = await call(c, 'post', `${FILES(DDOC)}/${L.uploadId}/confirm`, {
        cookie: a.cookie,
        body: { version: 1 },
      });
      expectCode(res, 409, 'application_submitted');
    });
    expect(await driveEvents(w, DDOC, 'application.file_link_issued')).toHaveLength(3);
    expect((await editUpload(c, a.cookie, DDOC)).status).toBe(200);
  });
});
