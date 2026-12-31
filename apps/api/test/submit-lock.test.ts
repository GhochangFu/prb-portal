// The lock after the final submit (R1-16 lead decision L7): a save, an upload link and an upload
// confirm of a submitted application give 409 application_submitted and write nothing. The read
// and the start give the view of the application row (not of the current profile). A second
// submit gives the stored result.
import { F2 } from '@prb/files/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { expectError, type ApiApp, type Row } from './account-world.js';
import { confirm, fileRows, link, linkOf, putFile, readLink } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  B0,
  P1,
  SVC_H,
  T1,
  applicationOf,
  cand,
  countsOf,
  draftD4,
  draftRow,
  readDraft,
  removeAddress,
  saveSection,
  sequenceOf,
  setClock,
  start,
  submit,
  useSubmitWorld,
  type Cand,
} from './submit-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

// D4 of P1 and a 200 submit with B0. The account, the draft version and the body of the submit.
async function submitted(
  w: ProfileWorld,
  c: ApiApp,
): Promise<{ p1: Cand & { version: number }; body: Record<string, unknown> }> {
  const p1 = await draftD4(w, c);
  const res = await submit(c, p1.cookie, DBW, B0(p1.version));
  expect(res.status, res.text).toBe(200);
  return { p1, body: res.body as Record<string, unknown> };
}

function expectSubmittedView(res: request.Response): void {
  expect(res.status, res.text).toBe(200);
  const body = res.body as Record<string, unknown>;
  expect(body).toMatchObject({
    state: 'submitted',
    applicationNo: 'WC240000001',
    submittedAt: T1,
    place: 'Kolkata',
  });
  expect((body.values as Row).service_years).toBe(3);
}

describe('the lock after the submit', () => {
  it('TC-R1-16-32 a save after the submit is refused', async () => {
    const { w, c } = await setup();
    const { p1 } = await submitted(w, c);
    const counts = await countsOf(w, DBW, p1.id);
    const draft = await draftRow(w, DBW, p1.id);
    const res = await saveSection(c, p1.cookie, DBW, 'service', p1.version, SVC_H(5, 0, 0));
    expectError(res, 409, 'application_submitted');
    expect(await countsOf(w, DBW, p1.id)).toStrictEqual(counts);
    expect(await draftRow(w, DBW, p1.id)).toStrictEqual(draft);
    expect(((await applicationOf(w, DBW, p1.id))?.extra_fields as Row).service_years).toBe(3);
  });

  it('TC-R1-16-33 an upload after the submit is refused', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const U1 = linkOf(await link(c, p1.cookie, DBW, 'photo', F2));
    expect((await putFile(U1, F2)).status).toBe(200);
    const done = await submit(c, p1.cookie, DBW, B0(p1.version));
    expect(done.status, done.text).toBe(200);
    const counts = await countsOf(w, DBW, p1.id);
    const files = await fileRows(DBW, p1.id);
    expectError(await link(c, p1.cookie, DBW, 'photo', F2), 409, 'application_submitted');
    expectError(
      await confirm(c, p1.cookie, DBW, U1.uploadId, p1.version),
      409,
      'application_submitted',
    );
    expect(await fileRows(DBW, p1.id)).toStrictEqual(files);
    expect(files.find((row) => row.upload_id === U1.uploadId)?.state).toBe('pending');
    expect(await countsOf(w, DBW, p1.id)).toStrictEqual(counts);
    const read = await readLink(c, p1.cookie, DBW, 'photo');
    expect(read.status, read.text).toBe(200);
  });

  it('TC-R1-16-34 start and read after the submit', async () => {
    const { w, c } = await setup();
    const { p1 } = await submitted(w, c);
    const counts = await countsOf(w, DBW, p1.id);
    const started = await start(c, p1.cookie, DBW);
    expectSubmittedView(started);
    const read = await readDraft(c, p1.cookie, DBW);
    expectSubmittedView(read);
    expect(started.body).toStrictEqual(read.body);
    expect(await countsOf(w, DBW, p1.id)).toStrictEqual(counts);
    // The profile has no address now: the read still gives the application.
    await removeAddress(w, p1.id);
    const again = await readDraft(c, p1.cookie, DBW);
    expectSubmittedView(again);
    expect(again.body).toStrictEqual(read.body);
  });

  it('TC-R1-16-40 a second submit gives the same result', async () => {
    const { w, c } = await setup();
    const { p1, body } = await submitted(w, c);
    const counts = await countsOf(w, DBW, p1.id);
    const sequence = await sequenceOf(w, DBW);
    for (const second of [
      B0(p1.version),
      { ...B0(1), place: 'Howrah' },
      { ...B0(p1.version), declaration: false },
    ]) {
      const res = await submit(c, p1.cookie, DBW, second);
      expect(res.status, res.text).toBe(200);
      expect(res.body).toStrictEqual(body);
    }
    expect((await applicationOf(w, DBW, p1.id))?.place).toBe('Kolkata');
    expect(await countsOf(w, DBW, p1.id)).toStrictEqual(counts);
    expect(await sequenceOf(w, DBW)).toStrictEqual(sequence);
  });

  it('TC-R1-16-45 another candidate cannot submit or read it', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const other = await cand(w, c, P1);
    // (a) The second account with the id of P1 in the body, then with B0.
    const withId = await submit(c, other.cookie, DBW, { ...B0(p1.version), candidateId: p1.id });
    expectError(withId, 400, 'bad_request');
    expectError(await submit(c, other.cookie, DBW, B0(p1.version)), 404, 'draft_not_found');
    const draft = await draftRow(w, DBW, p1.id);
    expect(draft?.submitted_at).toBeNull();
    expect(draft?.version).toBe(p1.version);
    // (b) The read of the second account.
    expectError(await readDraft(c, other.cookie, DBW), 404, 'draft_not_found');
    // (c) After the submit of P1.
    expect((await submit(c, p1.cookie, DBW, B0(p1.version))).status).toBe(200);
    const read = await readDraft(c, other.cookie, DBW);
    expectError(read, 404, 'draft_not_found');
    for (const res of [withId, read]) {
      expect(res.text).not.toContain('WC240000001');
      expect(res.text).not.toContain('ANANYA');
    }
    expectError(await submit(c, p1.cookie, 'xx_2099', B0(p1.version)), 404, 'drive_not_found');
  });
});
