// R1-85: the confirm of an upload in the edit window, the save of the edit with the new document,
// the audit events, the log lines, and a confirm and a save at the same time.
import { ENCRYPTED_PDF, HTML, sha } from '@prb/files/test-support';
import { driveDb, withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { eventsOf, type ApiApp, type Row } from './account-world.js';
import { driveChanges, driveEvents } from './draft-world.js';
import {
  CASTE,
  CERT,
  CERT_2,
  SERVICE_CERT,
  TO_O,
  editConfirm,
  editLink,
  editPut,
  editUpload,
  linkBody,
  rowsOfSlot,
  statesOf,
} from './edit-files-world.js';
import {
  DDOC,
  DDOC2,
  E1,
  E3,
  E_MID,
  YEARS_OF_CERT,
  applicationOf,
  body,
  draftRowOf,
  editDrive,
  editToken,
  ev,
  expectCode,
  moveTo,
  plus,
  rowsOf,
  save,
  submittedOn,
  type EditDrive,
  type Submitted,
} from './edit-world.js';
import {
  expectNoFileSecret,
  expectNothingWritten,
  linkOf,
  logTexts,
  objectExists,
  putFile,
  rootPut,
  stopStore,
} from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import { holdApplication, untilLockWaiters, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

type JsonObject = Record<string, unknown>;

interface EditAnswer extends JsonObject {
  version: number;
  uploads: { slot: string; sizeBytes: number; contentType: string; checkedAt: string }[];
  view: { files: { slot: string; state: string }[]; values: JsonObject };
}

async function setup(code: EditDrive = DDOC): Promise<{
  w: ProfileWorld;
  c: ApiApp;
  a: Submitted;
}> {
  const w = world();
  await editDrive(w, code);
  const c = await w.c();
  const a = await submittedOn(w, c, code, E1);
  await moveTo(w, c, a, E_MID);
  return { w, c, a };
}

function answerOf(res: request.Response): EditAnswer {
  expect(res.status, res.text).toBe(200);
  return res.body as EditAnswer;
}

// The upload ID of a confirm that can not find its row.
const UNKNOWN = 'a'.repeat(26);

// 2 confirms of the same upload that are at the lock of the application row at the same time.
async function confirmTwice(
  w: ProfileWorld,
  c: ApiApp,
  a: Submitted,
  uploadId: string,
): Promise<request.Response[]> {
  const release = await holdApplication(w, DDOC, a.id);
  const both = Promise.all([
    editConfirm(c, a.cookie, DDOC, uploadId),
    editConfirm(c, a.cookie, DDOC, uploadId),
  ]);
  await untilLockWaiters(w, DDOC, 2, both);
  await release();
  return both;
}

async function withFailingFileAudit<T>(
  w: ProfileWorld,
  code: string,
  fn: () => Promise<T>,
): Promise<T> {
  await withAdmin(w.pg, driveDb(code), async (client) => {
    await client.query(
      "create function public.t_r1_85_fail() returns trigger language plpgsql as $$ begin raise exception 'test'; end $$",
    );
    await client.query(
      "create trigger t_r1_85_fail before insert on public.audit_event for each row when (new.action like 'application.file%') execute function public.t_r1_85_fail()",
    );
  });
  try {
    return await fn();
  } finally {
    await withAdmin(w.pg, driveDb(code), async (client) => {
      await client.query('drop trigger if exists t_r1_85_fail on public.audit_event');
      await client.query('drop function if exists public.t_r1_85_fail()');
    });
  }
}

describe('the confirm of an upload in the edit window', () => {
  it('TC-R1-85-01 the category G to O: the link, the upload, the 2 OTPs and the save', async () => {
    const { w, c, a } = await setup();
    expect(answerOf(await ev(c, a.cookie, DDOC)).uploads).toEqual([]);
    const view = answerOf(await editUpload(c, a.cookie, DDOC));
    expect(view.version).toBe(1);
    expect(view.uploads).toEqual([
      {
        slot: CASTE,
        sizeBytes: CERT.length,
        contentType: 'application/pdf',
        checkedAt: E_MID,
      },
    ]);
    expect(view.view.files.map((file) => file.slot)).toEqual(['photo', 'signature']);
    expect(answerOf(await ev(c, a.cookie, DDOC)).uploads).toEqual(view.uploads);

    const token = await editToken(w, c, a, DDOC);
    const saved = answerOf(await save(c, a.cookie, DDOC, body(token, TO_O)));
    expect(saved).toMatchObject({ version: 2, editsUsed: 1, editsLeft: 0, uploads: [] });
    expect(saved.view.values.category).toBe('O');
    expect(saved.view.files).toContainEqual(
      expect.objectContaining({ slot: CASTE, state: 'checked' }),
    );
    const row = await applicationOf(w, DDOC, a.id);
    expect(row).toMatchObject({ edit_count: 1, application_no: a.applicationNo });
  });

  it('TC-R1-85-09 no object, other bytes, not a PDF: 422; only a bad object is refused', async () => {
    const { w, c, a } = await setup();
    const none = linkOf(await editLink(c, a.cookie, DDOC, linkBody()));
    await expectNothingWritten(w, async () => {
      const res = await editConfirm(c, a.cookie, DDOC, none.uploadId);
      expect(res.status, res.text).toBe(422);
      expect(res.body).toMatchObject({ error: 'file_invalid', code: 'file_missing' });
    });
    expect(await statesOf(DDOC, a.id)).toEqual(['pending']);

    // The bytes are those of the link (size and checksum), but not a PDF.
    const html = HTML(153600);
    const wrong = await editUpload(c, a.cookie, DDOC, html, { sha256: sha(html) });
    expect(wrong.status, wrong.text).toBe(422);
    expect((wrong.body as { error: string }).error).toBe('file_invalid');
    expect(await statesOf(DDOC, a.id)).toEqual(['pending', 'refused']);
    expect(await driveEvents(w, DDOC, 'application.file_refused')).toHaveLength(1);
    const uploadId = String((await rowsOfSlot(DDOC, a.id))[1]?.upload_id);
    // The same confirm again: the same refusal, no write.
    await expectNothingWritten(w, async () => {
      expect((await editConfirm(c, a.cookie, DDOC, uploadId)).status).toBe(422);
    });

    // Other bytes than those of the link: the same size with an other checksum, and an other size.
    // The object is changed in the store, because the signed link takes only the declared bytes.
    const other = Uint8Array.from(CERT);
    other[1000] = (other[1000] ?? 0) ^ 1;
    for (const [bytes, code] of [
      [other, 'checksum_mismatch'],
      [CERT_2, 'size_mismatch'],
    ] as const) {
      const L = await editPut(c, a.cookie, DDOC);
      const key = (await rowsOfSlot(DDOC, a.id)).find((r) => r.upload_id === L.uploadId);
      await rootPut(String(key?.object_key), bytes, 'application/pdf');
      const res = await editConfirm(c, a.cookie, DDOC, L.uploadId);
      expect(res.status, res.text).toBe(422);
      expect(res.body).toMatchObject({ error: 'file_invalid', code });
      const row = (await rowsOfSlot(DDOC, a.id)).find((r) => r.upload_id === L.uploadId);
      expect([row?.state, row?.refusal_code]).toEqual(['refused', code]);
    }
    expect(await driveEvents(w, DDOC, 'application.file_refused')).toHaveLength(3);
  });

  it('TC-R1-174-22 a PDF that needs a password is refused; a copy that opens is accepted', async () => {
    const { w, c, a } = await setup();
    const locked = ENCRYPTED_PDF(4, 'user', 153_600);
    const res = await editUpload(c, a.cookie, DDOC, locked, { sha256: sha(locked) });
    expect(res.status, res.text).toBe(422);
    expect(res.body).toMatchObject({ error: 'file_invalid', code: 'password_protected' });
    expect(await rowsOfSlot(DDOC, a.id)).toMatchObject([
      { state: 'refused', refusal_code: 'password_protected' },
    ]);
    const events = await driveEvents(w, DDOC, 'application.file_refused');
    expect(events.map((event) => event.new_value)).toMatchObject([{ code: 'password_protected' }]);

    const opens = ENCRYPTED_PDF(4, 'owner', 153_600);
    answerOf(await editUpload(c, a.cookie, DDOC, opens, { sha256: sha(opens) }));
    expect(await statesOf(DDOC, a.id)).toEqual(['refused', 'checked']);
  });

  it('TC-R1-85-10 2 confirms of a bad file at the same time: the same refusal, 1 event', async () => {
    const { w, c, a } = await setup();
    const L = await editPut(c, a.cookie, DDOC);
    const key = (await rowsOfSlot(DDOC, a.id)).find((r) => r.upload_id === L.uploadId);
    await rootPut(String(key?.object_key), CERT_2, 'application/pdf');
    const answers = await confirmTwice(w, c, a, L.uploadId);
    for (const res of answers) {
      expect(res.status, res.text).toBe(422);
      expect(res.body).toMatchObject({ error: 'file_invalid', code: 'size_mismatch' });
    }
    expect(await statesOf(DDOC, a.id)).toEqual(['refused']);
    expect(await driveEvents(w, DDOC, 'application.file_refused')).toHaveLength(1);
  });

  it('TC-R1-85-10 the same confirm again, 2 at the same time, and one after the time limit', async () => {
    const { w, c, a } = await setup();
    const L = await editPut(c, a.cookie, DDOC);
    const answers = await confirmTwice(w, c, a, L.uploadId);
    const [one, two] = answers.map(answerOf);
    expect(one?.uploads).toEqual(two?.uploads);
    expect(one?.uploads).toHaveLength(1);
    expect(await driveEvents(w, DDOC, 'application.file_added')).toHaveLength(3);
    await expectNothingWritten(w, async () => {
      const again = answerOf(await editConfirm(c, a.cookie, DDOC, L.uploadId));
      expect(again.uploads).toEqual(one?.uploads);
    });

    const late = await editPut(c, a.cookie, DDOC, CERT_2);
    await moveTo(w, c, a, plus(E_MID, 1801));
    await expectNothingWritten(w, async () => {
      expectCode(await editConfirm(c, a.cookie, DDOC, late.uploadId), 409, 'upload_expired');
      // The confirm that came first keeps its answer.
      expect((await editConfirm(c, a.cookie, DDOC, L.uploadId)).status).toBe(200);
    });
    expect(await statesOf(DDOC, a.id)).toEqual(['checked', 'pending']);
  });

  it('TC-R1-85-11 a second upload before the save replaces the first; no object goes', async () => {
    const { w, c, a } = await setup();
    answerOf(await editUpload(c, a.cookie, DDOC));
    const view = answerOf(await editUpload(c, a.cookie, DDOC, CERT_2));
    expect(view.uploads.map((file) => [file.slot, file.sizeBytes])).toEqual([
      [CASTE, CERT_2.length],
    ]);
    const rows = await rowsOfSlot(DDOC, a.id);
    expect(rows.map((row) => row.state)).toEqual(['replaced', 'checked']);
    for (const row of rows) expect(await objectExists(String(row.object_key))).toBe(true);
    const events = await driveEvents(w, DDOC, 'application.file_added');
    expect(events.at(-1)?.old_value).toEqual({ uploadId: rows[0]?.upload_id });
  });

  it('TC-R1-85-13 the upload of a different candidate, an unknown ID, a wrong form: 404', async () => {
    const { w, c, a } = await setup();
    const L = await editPut(c, a.cookie, DDOC);
    const b = await submittedOn(w, c, DDOC, E3);
    await moveTo(w, c, b, plus(E_MID, 30));
    await expectNothingWritten(w, async () => {
      for (const id of [L.uploadId, UNKNOWN, 'x', 'A'.repeat(26)]) {
        const res = await editConfirm(c, b.cookie, DDOC, id);
        expectCode(res, 404, 'upload_not_found');
      }
    });
    expect(await statesOf(DDOC, a.id)).toEqual(['pending']);
  });

  it('TC-R1-85-15 the audit events, the row changes and the log lines', async () => {
    const { w, c, a } = await setup(DDOC2);
    const events = async (action: string): Promise<Row[]> =>
      (await driveEvents(w, DDOC2, action)).filter(
        (event) => (event.new_value as JsonObject).slot === CASTE,
      );
    const L = await editPut(c, a.cookie, DDOC2);
    answerOf(await editConfirm(c, a.cookie, DDOC2, L.uploadId));
    const html = HTML(153600);
    expect((await editUpload(c, a.cookie, DDOC2, html)).status).toBe(422);

    const issued = await events('application.file_link_issued');
    expect(issued).toHaveLength(2);
    expect(issued[0]).toMatchObject({
      object_type: 'application_file',
      object_id: a.id,
      actor_id: a.id,
      new_value: {
        slot: CASTE,
        uploadId: L.uploadId,
        contentType: 'application/pdf',
        sizeBytes: CERT.length,
        editNo: 1,
      },
    });
    const added = await events('application.file_added');
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      object_id: a.id,
      actor_id: a.id,
      new_value: { slot: CASTE, uploadId: L.uploadId, sha256: sha(CERT), editNo: 1 },
    });
    const refused = await events('application.file_refused');
    expect(refused).toHaveLength(1);
    expect(refused[0]?.new_value).toMatchObject({ slot: CASTE, editNo: 1 });

    const rows = await rowsOfSlot(DDOC2, a.id);
    const changed = (await driveChanges(w, DDOC2, 'application_file')).map((row) =>
      JSON.stringify(row),
    );
    for (const row of rows) {
      // 1 insert and 1 update.
      const own = changed.filter((text) => text.includes(String(row.upload_id)));
      expect(own.length).toBeGreaterThanOrEqual(2);
    }

    const { lines, spans } = logTexts();
    expectNoFileSecret(lines, spans);
    for (const line of lines) {
      expect(line).not.toContain('Kolkata Police');
      expect(line).not.toContain('"changes"');
    }
    for (const [event, slot] of [
      ['file_link_issued', CASTE],
      ['file_checked', CASTE],
      ['file_refused', CASTE],
    ] as const) {
      const own = eventsOf(c, event).filter((line) => line.slot === slot);
      expect(own.length, event).toBeGreaterThanOrEqual(1);
      expect(own[0]).toMatchObject({ accountId: a.id, driveCode: DDOC2, editNo: 1 });
    }
  });

  it('TC-R1-85-16 an audit event that fails: no file is checked', async () => {
    const { w, c, a } = await setup();
    const L = await editPut(c, a.cookie, DDOC);
    await expectNothingWritten(w, async () => {
      const failed = await withFailingFileAudit(w, DDOC, () =>
        editConfirm(c, a.cookie, DDOC, L.uploadId),
      );
      expect(failed.status, failed.text).toBe(500);
      const link = await withFailingFileAudit(w, DDOC, () =>
        editLink(c, a.cookie, DDOC, linkBody()),
      );
      expect(link.status, link.text).toBe(500);
    });
    expect(await statesOf(DDOC, a.id)).toEqual(['pending']);
    answerOf(await editConfirm(c, a.cookie, DDOC, L.uploadId));
  });

  it('TC-R1-85-17 a confirm waits for a save; the certificate of the saved version stays', async () => {
    const { w, c, a } = await setup(DDOC2);
    const first = await editPut(c, a.cookie, DDOC2);
    answerOf(await editConfirm(c, a.cookie, DDOC2, first.uploadId));
    const second = await editPut(c, a.cookie, DDOC2, CERT_2);
    const token = await editToken(w, c, a, DDOC2);

    const release = await holdApplication(w, DDOC2, a.id);
    const saving = save(c, a.cookie, DDOC2, body(token, TO_O));
    await untilLockWaiters(w, DDOC2, 1, saving);
    const confirming = editConfirm(c, a.cookie, DDOC2, second.uploadId);
    await untilLockWaiters(w, DDOC2, 2, Promise.all([saving, confirming]));
    await release();
    const [saved, late] = await Promise.all([saving, confirming]);
    expect(saved.status, saved.text).toBe(200);
    expectCode(late, 409, 'application_changed');
    expect(await statesOf(DDOC2, a.id)).toEqual(['checked', 'pending']);

    // Also with the new version: the certificate is part of the application now.
    await expectNothingWritten(w, async () => {
      expectCode(
        await editConfirm(c, a.cookie, DDOC2, second.uploadId, { version: 2 }),
        409,
        'document_not_needed',
      );
    });
  });

  it('TC-R1-85-17 (confirm first) a save waits for a confirm and takes its file', async () => {
    const { w, c, a } = await setup(DDOC2);
    const L = await editPut(c, a.cookie, DDOC2);
    const token = await editToken(w, c, a, DDOC2);
    const release = await holdApplication(w, DDOC2, a.id);
    const confirming = editConfirm(c, a.cookie, DDOC2, L.uploadId);
    await untilLockWaiters(w, DDOC2, 1, confirming);
    const saving = save(c, a.cookie, DDOC2, body(token, TO_O));
    await untilLockWaiters(w, DDOC2, 2, Promise.all([confirming, saving]));
    await release();
    const [confirmed, saved] = await Promise.all([confirming, saving]);
    expect(confirmed.status, confirmed.text).toBe(200);
    expect(answerOf(saved).view.files).toContainEqual(
      expect.objectContaining({ slot: CASTE, state: 'checked' }),
    );
    expect(await statesOf(DDOC2, a.id)).toEqual(['checked']);
  });

  it('TC-R1-85-17 (link) a link waits for a save and gives 409; no pending row', async () => {
    const { w, c, a } = await setup(DDOC2);
    const token = await editToken(w, c, a, DDOC2);
    const release = await holdApplication(w, DDOC2, a.id);
    const saving = save(c, a.cookie, DDOC2, body(token, { service_years: 5 }));
    await untilLockWaiters(w, DDOC2, 1, saving);
    const linking = editLink(c, a.cookie, DDOC2, linkBody());
    await untilLockWaiters(w, DDOC2, 2, Promise.all([saving, linking]));
    await release();
    const [saved, late] = await Promise.all([saving, linking]);
    expect(saved.status, saved.text).toBe(200);
    expectCode(late, 409, 'application_changed');
    expect(await statesOf(DDOC2, a.id)).toEqual([]);
  });

  it('TC-R1-85-18 a save with no upload; an upload with no save changes no application', async () => {
    const { w, c, a } = await setup(DDOC2);
    const row = await applicationOf(w, DDOC2, a.id);
    const draft = await draftRowOf(w, DDOC2, a.id);
    const todo = await rowsOf(w, DDOC2, 'document_todo');
    const outbox = await rowsOf(w, DDOC2, 'summary_outbox');
    const token = await editToken(w, c, a, DDOC2);
    const both = { category: 'O', service_years: YEARS_OF_CERT };
    const refused = await save(c, a.cookie, DDOC2, body(token, both));
    expectCode(refused, 409, 'document_needed', { documents: ['caste_cert', 'service_cert'] });

    answerOf(await editUpload(c, a.cookie, DDOC2));
    // 1 of the 2 documents is not there.
    const half = await save(c, a.cookie, DDOC2, body(token, both));
    expectCode(half, 409, 'document_needed', { documents: ['service_cert'] });
    expect(await applicationOf(w, DDOC2, a.id)).toStrictEqual(row);
    expect(await draftRowOf(w, DDOC2, a.id)).toStrictEqual(draft);
    expect(await rowsOf(w, DDOC2, 'document_todo')).toStrictEqual(todo);
    expect(await rowsOf(w, DDOC2, 'summary_outbox')).toStrictEqual(outbox);
    expect(await rowsOf(w, DDOC2, 'application_edit')).toEqual([]);
    expect(answerOf(await ev(c, a.cookie, DDOC2))).toMatchObject({
      version: 1,
      editsUsed: 0,
      editsLeft: 2,
    });

    // The refused saves kept the 2 tokens: the full edit goes on.
    answerOf(await editUpload(c, a.cookie, DDOC2, CERT_2, { slot: SERVICE_CERT, changes: both }));
    expect(answerOf(await save(c, a.cookie, DDOC2, body(token, both))).version).toBe(2);
  });

  it('TC-R1-85-20 the store does not answer: 503 storage_unavailable, 1 log line, no write', async () => {
    const { w, c, a } = await setup();
    const L = linkOf(await editLink(c, a.cookie, DDOC, linkBody()));
    expect((await putFile(L, CERT)).status).toBe(200);
    await stopStore();
    await expectNothingWritten(w, async () => {
      const res = await editConfirm(c, a.cookie, DDOC, L.uploadId);
      expect(res.status, res.text).toBe(503);
      expect((res.body as { error: string }).error).toBe('storage_unavailable');
      expect(res.headers['retry-after']).toBe('30');
    });
    expect(eventsOf(c, 'file_storage_unavailable')).toHaveLength(1);
    expect(await statesOf(DDOC, a.id)).toEqual(['pending']);
  });
});
