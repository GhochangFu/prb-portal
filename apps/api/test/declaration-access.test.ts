// The access checks of the save of an upload declaration (R1-60): the route needs the session of
// a candidate and the Origin of the portal; the account comes only from the session; the other
// methods give 404 after the login guard.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import { expectError } from './account-world.js';
import {
  DECL,
  DECLARATION,
  P1,
  P7,
  STORED_PHOTO,
  T1,
  call,
  draftRow,
  driveEvents,
  expectNothingWritten,
  fullDraft,
  neverLogged,
  setClock,
  tick,
  useDeclarationWorld,
  withDraft,
} from './declaration-world.js';

const world = useDeclarationWorld();

const DBW = 'wbp_cons_2024';
const STAFF_COOKIE = '__Host-prb_staff';

describe('the access checks of the save of an upload declaration', () => {
  it('TC-R1-60-52 the login, the Origin and another candidate', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    neverLogged(p1.mobile, p1.email);
    expect((await fullDraft(c, p1.cookie)).status).toBe(200);
    const ticked = await DECL(c, p1.cookie, DBW, 'signature', tick(4, 'en'));
    expect(ticked.status, ticked.text).toBe(200);
    const p7 = await withDraft(w, c, P7);
    neverLogged(p7.mobile, p7.email);
    const m = await w.m();
    const { sessions } = m.app.get<StaffRuntime>(STAFF_RUNTIME, { strict: false });
    const staffId = randomUUID();
    const staff = await sessions.create(staffId, await sessions.generation(staffId));
    if (staff === undefined) throw new Error('no staff session');

    await expectNothingWritten(w, async () => {
      // (a) No session cookie.
      expectError(await DECL(c, undefined, DBW, 'photo', tick(5)), 401, 'unauthorized');
      // (c) Another Origin.
      expectError(
        await DECL(c, p1.cookie, DBW, 'photo', tick(5), { origin: 'https://evil.example' }),
        403,
        'forbidden',
      );
      // (e) A session of the admin console.
      expectError(
        await DECL(c, `${STAFF_COOKIE}=${staff.token}`, DBW, 'photo', tick(5)),
        401,
        'unauthorized',
      );
      // (f) The other methods: 404 after the login guard; 401 with no session.
      for (const method of ['get', 'post', 'patch', 'delete'] as const) {
        const path = DECLARATION(DBW, 'photo');
        expectError(
          await call(c, method, path, { cookie: p1.cookie, body: tick(5) }),
          404,
          'not_found',
        );
        expectError(await call(c, method, path, { body: tick(5) }), 401, 'unauthorized');
      }
    });

    // (d) The session of P7 with the version of the draft of P1: only the draft of P7 changes.
    const p1Row = await draftRow(w, DBW, p1.id);
    const p1Events = (await driveEvents(w, DBW)).filter((row) => row.object_id === p1.id);
    const other = await DECL(c, p7.cookie, DBW, 'photo', tick(5));
    // The draft of P7 has the version 1: the version 5 is old for it.
    expectError(other, 409, 'draft_changed');
    const own = await DECL(c, p7.cookie, DBW, 'photo', tick(1));
    expect(own.status, own.text).toBe(200);
    expect((own.body as { version: number }).version).toBe(2);
    expect((await draftRow(w, DBW, p7.id))?.declarations).toStrictEqual({ photo: STORED_PHOTO });
    expect(await draftRow(w, DBW, p1.id)).toStrictEqual(p1Row);
    expect((await driveEvents(w, DBW)).filter((row) => row.object_id === p1.id)).toStrictEqual(
      p1Events,
    );

    // (b) The session of P1 after its idle end.
    await expectNothingWritten(w, async () => {
      setClock(w, new Date(Date.parse(T1) + 1801_000).toISOString());
      expectError(await DECL(c, p1.cookie, DBW, 'photo', tick(5)), 401, 'unauthorized');
    });
    expect((await draftRow(w, DBW, p1.id))?.declarations).toStrictEqual({
      signature: {
        textKey: 'upload.declaration.signature',
        textVersion: 1,
        lang: 'en',
        tickedAt: T1,
      },
    });
  });
});
