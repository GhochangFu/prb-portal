// The version of the draft and the declarations (R1-60, lead decision L2): an old version gives
// 409 draft_changed; a declaration takes a version, so an R1-15 confirm with the old version gives
// 409; requests at the same time write exactly 1 time.
import { F1 } from '@prb/files/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { expectError, type ApiApp } from './account-world.js';
import {
  DECL,
  P1,
  STORED_PHOTO,
  T1,
  confirm,
  draftRow,
  driveEvents,
  expectNothingWritten,
  fullDraft,
  link,
  linkOf,
  neverLogged,
  putFile,
  saveSection,
  setClock,
  tick,
  useDeclarationWorld,
  withDraft,
  type Cand,
} from './declaration-world.js';
import type { ProfileWorld } from './profile-world.js';

const world = useDeclarationWorld();

const DBW = 'wbp_cons_2024';
const RUNS = 5;

// P1 at T1 with a draft in wbp_cons_2024 at version 4.
async function d3(w: ProfileWorld, c: ApiApp): Promise<Cand> {
  const p1 = await withDraft(w, c, P1);
  neverLogged(p1.mobile, p1.email);
  expect((await fullDraft(c, p1.cookie)).body).toMatchObject({ version: 4 });
  return p1;
}

// The calls start together: each waits for the barrier before it is sent.
async function together(calls: (() => Promise<request.Response>)[]): Promise<request.Response[]> {
  let open: () => void = () => undefined;
  const barrier = new Promise<void>((resolve) => {
    open = resolve;
  });
  const runs = calls.map((call) => barrier.then(call));
  open();
  return Promise.all(runs);
}

describe('the version of the draft and the declarations', () => {
  it('TC-R1-60-49 an old version gives 409 draft_changed', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    neverLogged(p1.mobile, p1.email);

    // (a) A save of a section takes the version 1 → 2; the declaration with the version 1.
    expect((await saveSection(c, p1.cookie, DBW, 'personal', 1, {})).status).toBe(200);
    await expectNothingWritten(w, async () => {
      expectError(await DECL(c, p1.cookie, DBW, 'photo', tick(1)), 409, 'draft_changed');
    });

    // (b) A link before the declaration; the declaration takes the version; the confirm with the
    // old version gives 409.
    const L = linkOf(await link(c, p1.cookie, DBW, 'photo', F1));
    expect((await putFile(L, F1)).status).toBe(200);
    const res = await DECL(c, p1.cookie, DBW, 'photo', tick(2));
    expect(res.status, res.text).toBe(200);
    expect((res.body as { version: number }).version).toBe(3);
    expectError(await confirm(c, p1.cookie, DBW, L.uploadId, 2), 409, 'draft_changed');
    const row = await draftRow(w, DBW, p1.id);
    expect(row?.version).toBe(3);
    expect(row?.declarations).toStrictEqual({ photo: STORED_PHOTO });
  });

  it('TC-R1-60-50 2 requests at the same time', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    for (let run = 0; run < RUNS; run += 1) {
      const name = `run ${String(run)}`;
      // (a) 10 equal ticks.
      const p1 = await d3(w, c);
      const answers = await together(
        Array.from({ length: 10 }, () => () => DECL(c, p1.cookie, DBW, 'photo', tick(4))),
      );
      for (const res of answers) {
        expect(res.status, `${name} ${res.text}`).toBe(200);
        expect((res.body as { version: number }).version, name).toBe(5);
        expect((res.body as { declarations: unknown }).declarations, name).toStrictEqual({
          photo: STORED_PHOTO,
        });
      }
      const ticked = (await driveEvents(w, DBW, 'application.declaration_ticked')).filter(
        (row) => row.object_id === p1.id,
      );
      expect(ticked, name).toHaveLength(1);
      expect((await draftRow(w, DBW, p1.id))?.version, name).toBe(5);

      // (b) The photo and the signature with the same version: exactly 1 writes.
      const p2 = await d3(w, c);
      const pair = await together([
        () => DECL(c, p2.cookie, DBW, 'photo', tick(4)),
        () => DECL(c, p2.cookie, DBW, 'signature', tick(4)),
      ]);
      expect(pair.map((res) => res.status).sort(), name).toEqual([200, 409]);
      const lost = pair.find((res) => res.status === 409);
      if (lost === undefined) throw new Error('no 409');
      expectError(lost, 409, 'draft_changed');
      const row = await draftRow(w, DBW, p2.id);
      expect(row?.version, name).toBe(5);
      expect(Object.keys(row?.declarations as object), name).toHaveLength(1);
      const events = (await driveEvents(w, DBW)).filter(
        (item) =>
          item.object_id === p2.id && String(item.action).startsWith('application.declaration'),
      );
      expect(events, name).toHaveLength(1);
    }
  });
});
