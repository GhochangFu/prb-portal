// The final submit at the same time as another request on the same rows (R1-16): the draft row
// of the candidate and the number sequence of the drive. 2 apps of the world (2 connection pools)
// send the requests; each run makes new accounts.
import { F2, J } from '@prb/files/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ApiApp, Row } from './account-world.js';
import { confirm, fileRows, link, linkOf, putFile } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  B0,
  SVC_H,
  T1,
  applicationOf,
  draftD4,
  draftRow,
  driveEvents,
  driveRows,
  holdDraft,
  saveSection,
  setClock,
  submit,
  untilLockWaiters,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';
const RUNS = 20;

// The submit and another request of the same candidate with a barrier: the draft row is held, the
// submit waits for it, then the other request starts (it reads the draft before the submit) and
// runs until it waits for the row or ends. Then the barrier goes and the submit commits first.
async function withSubmit(
  w: ProfileWorld,
  apps: [ApiApp, ApiApp],
  p1: { id: string; cookie: string; version: number },
  other: () => Promise<request.Response>,
): Promise<[request.Response, request.Response]> {
  const release = await holdDraft(w, DBW, p1.id);
  const sent = submit(apps[0], p1.cookie, DBW, B0(p1.version));
  await untilLockWaiters(w, DBW, 1, sent);
  const second = other();
  await untilLockWaiters(w, DBW, 2, second);
  await release();
  return Promise.all([sent, second]);
}

function expectError(res: request.Response, status: number, error: string): void {
  expect(res.status, res.text).toBe(status);
  expect(res.body).toStrictEqual({ error, requestId: res.headers['x-request-id'] });
}

describe('the final submit at the same time', () => {
  it('TC-R1-16-41 2 submits of 1 candidate at the same time', { timeout: 300_000 }, async () => {
    const w = world();
    setClock(w, T1);
    const [a, b] = [await w.c(), await w.c()];
    for (let run = 0; run < RUNS; run += 1) {
      const p1 = await draftD4(w, a);
      const answers = await Promise.all([
        submit(a, p1.cookie, DBW, B0(p1.version)),
        submit(b, p1.cookie, DBW, B0(p1.version)),
      ]);
      for (const res of answers) expect(res.status, res.text).toBe(200);
      const [first, second] = answers.map((res) => res.body as Row);
      expect(second?.applicationNo).toBe(first?.applicationNo);
      expect(second?.submittedAt).toBe(first?.submittedAt);
      const rows = (await driveRows(w, DBW, 'application')).filter(
        (row) => row.candidate_id === p1.id,
      );
      expect(rows).toHaveLength(1);
      // R1-23 (drive 0014): the start of the draft writes 1 row of the draft key too (the end of
      // the draft has candidate_id null).
      const outbox = (await driveRows(w, DBW, 'summary_outbox')).filter(
        (row) => (row.payload as Row).candidate_id === p1.id,
      );
      expect(outbox).toHaveLength(2);
      expect(outbox.filter((row) => Number(row.application_id) > 0)).toHaveLength(1);
      const events = (await driveEvents(w, DBW, 'application.submitted')).filter(
        (event) => event.actor_id === p1.id,
      );
      expect(events).toHaveLength(1);
    }
  });

  it('TC-R1-16-42 20 candidates submit at the same time', { timeout: 300_000 }, async () => {
    const w = world();
    setClock(w, T1);
    const [a, b] = [await w.c(), await w.c()];
    const drafts = [];
    for (let n = 0; n < RUNS; n += 1) drafts.push(await draftD4(w, a));
    const answers = await Promise.all(
      drafts.map((made, n) => submit(n % 2 === 0 ? a : b, made.cookie, DBW, B0(made.version))),
    );
    for (const res of answers) expect(res.status, res.text).toBe(200);
    const numbers = answers.map((res) => (res.body as { applicationNo: string }).applicationNo);
    for (const number of numbers) expect(number).toMatch(/^WC24\d{6}$/);
    expect(new Set(numbers).size).toBe(RUNS);
    expect(await driveRows(w, DBW, 'application')).toHaveLength(RUNS);
    // R1-23 (drive 0014, L17): for each candidate the start and the end of the draft and the
    // application.
    const outbox = await driveRows(w, DBW, 'summary_outbox');
    expect(outbox).toHaveLength(3 * RUNS);
    expect(outbox.filter((row) => Number(row.application_id) > 0)).toHaveLength(RUNS);
  });

  it('TC-R1-16-43 a save and a submit at the same time', { timeout: 300_000 }, async () => {
    const w = world();
    setClock(w, T1);
    const [a, b] = [await w.c(), await w.c()];
    for (let run = 0; run < RUNS; run += 1) {
      const p1 = await draftD4(w, a);
      const [save, sent] = await Promise.all([
        saveSection(a, p1.cookie, DBW, 'service', p1.version, SVC_H(5, 0, 0)),
        submit(b, p1.cookie, DBW, B0(p1.version)),
      ]);
      expect([save.status, sent.status]).not.toEqual([200, 200]);
      const application = await applicationOf(w, DBW, p1.id);
      if (save.status === 200) {
        // (a) The save came first.
        expect(sent.status, sent.text).toBe(409);
        expect((sent.body as Row).error).toBe('draft_changed');
        expect(application).toBeUndefined();
      } else {
        // (b) The submit came first.
        expect(sent.status, sent.text).toBe(200);
        expect(save.status, save.text).toBe(409);
        // The save waits for the lock of the submit and finds the draft submitted (review fix 2).
        expect((save.body as Row).error).toBe('application_submitted');
        expect((application?.extra_fields as Row).service_years).toBe(3);
        expect(((await draftRow(w, DBW, p1.id))?.field_values as Row).service_years).toBe(3);
      }
    }
  });

  it('TC-R1-16-33 (c) a confirm at the same time as the submit', { timeout: 60_000 }, async () => {
    const w = world();
    setClock(w, T1);
    const apps: [ApiApp, ApiApp] = [await w.c(), await w.c()];
    const p1 = await draftD4(w, apps[0]);
    const U1 = linkOf(await link(apps[1], p1.cookie, DBW, 'photo', F2));
    expect((await putFile(U1, F2)).status).toBe(200);
    const [sent, confirmed] = await withSubmit(w, apps, p1, () =>
      confirm(apps[1], p1.cookie, DBW, U1.uploadId, p1.version),
    );
    expect(sent.status, sent.text).toBe(200);
    expectError(confirmed, 409, 'application_submitted');
    const row = (await fileRows(DBW, p1.id)).find((file) => file.upload_id === U1.uploadId);
    expect(row?.state).toBe('pending');
    const added = await driveEvents(w, DBW, 'application.file_added');
    expect(added.filter((event) => (event.new_value as Row).uploadId === U1.uploadId)).toEqual([]);
  });

  it(
    'TC-R1-16-33 (d) a refused confirm at the same time as the submit',
    { timeout: 60_000 },
    async () => {
      const w = world();
      setClock(w, T1);
      const apps: [ApiApp, ApiApp] = [await w.c(), await w.c()];
      const p1 = await draftD4(w, apps[0]);
      // A signature of a wrong size: the check refuses it.
      const wrong = J(350, 63, 10240);
      const U1 = linkOf(await link(apps[1], p1.cookie, DBW, 'signature', wrong));
      expect((await putFile(U1, wrong)).status).toBe(200);
      const [sent, confirmed] = await withSubmit(w, apps, p1, () =>
        confirm(apps[1], p1.cookie, DBW, U1.uploadId, p1.version),
      );
      expect(sent.status, sent.text).toBe(200);
      expectError(confirmed, 409, 'application_submitted');
      const row = (await fileRows(DBW, p1.id)).find((file) => file.upload_id === U1.uploadId);
      expect(row?.state).toBe('pending');
      expect(await driveEvents(w, DBW, 'application.file_refused')).toEqual([]);
    },
  );

  it(
    'TC-R1-16-33 (e) an upload link at the same time as the submit',
    { timeout: 60_000 },
    async () => {
      const w = world();
      setClock(w, T1);
      const apps: [ApiApp, ApiApp] = [await w.c(), await w.c()];
      const p1 = await draftD4(w, apps[0]);
      const files = await fileRows(DBW, p1.id);
      const links = (await driveEvents(w, DBW, 'application.file_link_issued')).length;
      const [sent, linked] = await withSubmit(w, apps, p1, () =>
        link(apps[1], p1.cookie, DBW, 'photo', F2),
      );
      expect(sent.status, sent.text).toBe(200);
      // No link after the submit: no URL, no pending row, no audit row.
      expectError(linked, 409, 'application_submitted');
      expect(await fileRows(DBW, p1.id)).toStrictEqual(files);
      expect(await driveEvents(w, DBW, 'application.file_link_issued')).toHaveLength(links);
    },
  );
});
