// The lock after the final submit for the upload declarations of R1-60 (R1-16 lead decision L7,
// owner decision 2026-12-15: R1-60 owns the declarations, R1-16 locks them with the draft). The PUT
// of a declaration of a submitted application gives 409 application_submitted and writes nothing,
// also when it started before the submit and waited for the lock of the submit (never 500).
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { expectError, type ApiApp, type Row } from './account-world.js';
import { DECL } from './declaration-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  B0,
  T1,
  applicationOf,
  countsOf,
  draftD4,
  draftRow,
  driveEvents,
  holdDraft,
  setClock,
  submit,
  untilLockWaiters,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

// The body of a PUT of a declaration at text version 1.
function body(version: number, ticked: boolean, textVersion = 1): Record<string, unknown> {
  return { version, textVersion, lang: 'en', ticked };
}

describe('the upload declarations after the submit', () => {
  it('TC-R1-16-66 a declaration PUT after the submit gives 409 application_submitted', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const sent = await submit(c, p1.cookie, DBW, B0(p1.version));
    expect(sent.status, sent.text).toBe(200);
    const counts = await countsOf(w, DBW, p1.id);
    const draft = await draftRow(w, DBW, p1.id);
    const stored = (await applicationOf(w, DBW, p1.id))?.declarations;
    const cases: [string, string, Record<string, unknown>][] = [
      // (a) An untick: a change of the draft.
      ['untick photo', 'photo', body(p1.version, false)],
      // (b) A tick of a stored declaration: the same state.
      ['tick signature again', 'signature', body(p1.version, true)],
      // (c) An old draft version, an old text version and an ID that is not a declaration: the
      // lock is checked first.
      ['old version', 'photo', body(1, false)],
      ['old text version', 'photo', body(p1.version, true, 2)],
      ['unknown ID', 'video', body(p1.version, true)],
    ];
    for (const [name, id, sentBody] of cases) {
      const res = await DECL(c, p1.cookie, DBW, id, sentBody);
      expect(res.status, `${name} ${res.text}`).not.toBe(500);
      expectError(res, 409, 'application_submitted');
    }
    // No write: the draft, the application copy and the counts stay.
    expect(await countsOf(w, DBW, p1.id)).toStrictEqual(counts);
    expect(await draftRow(w, DBW, p1.id)).toStrictEqual(draft);
    expect((await applicationOf(w, DBW, p1.id))?.declarations).toEqual(stored);
    expect(await driveEvents(w, DBW, 'application.declaration_unticked')).toEqual([]);
  });

  it(
    'TC-R1-16-66 (race) a declaration PUT that waited for the submit gives 409, not 500',
    { timeout: 60_000 },
    async () => {
      const w = world();
      setClock(w, T1);
      const apps: [ApiApp, ApiApp] = [await w.c(), await w.c()];
      const p1 = await draftD4(w, apps[0]);
      // The draft row is held; the submit waits for it; the PUT reads the draft before the submit
      // and then waits for the row too. The barrier goes and the submit commits first.
      const release = await holdDraft(w, DBW, p1.id);
      const sent = submit(apps[0], p1.cookie, DBW, B0(p1.version));
      await untilLockWaiters(w, DBW, 1, sent);
      const put: Promise<request.Response> = DECL(
        apps[1],
        p1.cookie,
        DBW,
        'photo',
        body(p1.version, false),
      );
      await untilLockWaiters(w, DBW, 2, put);
      await release();
      const [submitted, untick] = await Promise.all([sent, put]);
      expect(submitted.status, submitted.text).toBe(200);
      expect(untick.status, untick.text).not.toBe(500);
      expectError(untick, 409, 'application_submitted');
      const declarations = (await draftRow(w, DBW, p1.id))?.declarations as Row;
      expect(Object.keys(declarations).sort()).toEqual(['photo', 'signature']);
      expect((await applicationOf(w, DBW, p1.id))?.declarations).toEqual(declarations);
      expect(await driveEvents(w, DBW, 'application.declaration_unticked')).toEqual([]);
    },
  );
});
