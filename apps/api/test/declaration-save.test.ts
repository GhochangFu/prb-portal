// The save of an upload declaration (R1-60, lead decision L2): a tick or an untick is 1
// transaction with the draft version + 1 and the audit event; the same state again writes
// nothing; a new text version makes the old tick old; no log line and no span has a value of the
// candidate.
import { checkAuditChain } from '@prb/audit';
import { driveDb } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { eventsOf, expectError, type ApiApp } from './account-world.js';
import {
  DECL,
  P1,
  SAVED_KEYS,
  STORED_PHOTO,
  T1,
  draftRow,
  driveChanges,
  driveEvents,
  expectCleanLogs,
  expectNothingWritten,
  fullDraft,
  neverLogged,
  photoAt,
  readDraft,
  setClock,
  setTextVersions,
  tick,
  untick,
  useDeclarationWorld,
  withDraft,
  type Cand,
} from './declaration-world.js';
import type { ProfileWorld } from './profile-world.js';

const world = useDeclarationWorld();

const DBW = 'wbp_cons_2024';
const TABLES = ['audit_event', 'audit_change'] as const;
const LATER = '2024-03-11T06:30:00.000Z';

// P1 at T1 with the draft D3 in wbp_cons_2024 (version 4).
async function d3(w: ProfileWorld, c: ApiApp): Promise<Cand> {
  const p1 = await withDraft(w, c, P1);
  neverLogged(p1.mobile, p1.email);
  expect((await fullDraft(c, p1.cookie)).body).toMatchObject({ version: 4 });
  return p1;
}

function ok(res: request.Response): Record<string, unknown> {
  expect(res.status, res.text).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.body as Record<string, unknown>;
}

// The log lines application_declaration_saved of 1 answer.
function savedLines(c: ApiApp, res: request.Response): Record<string, unknown>[] {
  return eventsOf(c, 'application_declaration_saved').filter(
    (line) => line.requestId === res.headers['x-request-id'],
  );
}

describe('the save of an upload declaration', () => {
  it('TC-R1-60-43 a tick is 1 transaction with the audit row', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await d3(w, c);
    const before = await draftRow(w, DBW, p1.id);
    const events = (await driveEvents(w, DBW)).length;
    const changes = (await driveChanges(w, DBW, 'application_draft')).length;

    const res = await DECL(c, p1.cookie, DBW, 'photo', tick(4, 'bn'), {
      headers: { 'User-Agent': 'tc-r1-60-43' },
    });
    const body = ok(res);
    expect(body.version).toBe(5);
    expect(body.declarations).toStrictEqual({ photo: STORED_PHOTO });
    expect(body).toStrictEqual(ok(await readDraft(c, p1.cookie, DBW)));

    const row = await draftRow(w, DBW, p1.id);
    expect(row?.version).toBe(5);
    expect(row?.declarations).toStrictEqual({ photo: STORED_PHOTO });
    expect(row?.field_values).toStrictEqual(before?.field_values);
    expect(row?.saved_sections).toStrictEqual(before?.saved_sections);

    const added = (await driveEvents(w, DBW)).slice(events);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      action: 'application.declaration_ticked',
      actor_role: 'candidate',
      actor_id: p1.id,
      object_type: 'application_draft',
      object_id: p1.id,
      old_value: null,
      device: 'tc-r1-60-43',
    });
    expect(added[0]?.new_value).toStrictEqual({
      declaration: 'photo',
      textKey: 'upload.declaration.photo',
      textVersion: 1,
      lang: 'bn',
    });
    const updates = (await driveChanges(w, DBW, 'application_draft')).slice(changes);
    expect(updates.map((item) => item.operation)).toEqual(['UPDATE']);

    await w.pg.link(driveDb(DBW));
    for (const table of TABLES) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: driveDb(DBW), table });
      expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
    }
    expect(savedLines(c, res).map((line) => line.result)).toEqual(['changed']);
  });

  it('TC-R1-60-44 an untick removes the declaration and writes the audit row', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await d3(w, c);
    ok(await DECL(c, p1.cookie, DBW, 'photo', tick(4, 'bn')));
    const signed = ok(await DECL(c, p1.cookie, DBW, 'signature', tick(5, 'en')));
    expect(signed.version).toBe(6);
    const signature = (signed.declarations as Record<string, unknown>).signature;
    expect(signature).toStrictEqual({
      textKey: 'upload.declaration.signature',
      textVersion: 1,
      lang: 'en',
      tickedAt: T1,
    });
    const events = (await driveEvents(w, DBW)).length;

    const body = ok(await DECL(c, p1.cookie, DBW, 'photo', untick(6, 'en')));
    expect(body.version).toBe(7);
    expect(body.declarations).toStrictEqual({ signature });
    expect((await draftRow(w, DBW, p1.id))?.declarations).toStrictEqual({ signature });

    const added = (await driveEvents(w, DBW)).slice(events);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      action: 'application.declaration_unticked',
      actor_role: 'candidate',
      actor_id: p1.id,
      object_type: 'application_draft',
      object_id: p1.id,
    });
    expect(added[0]?.old_value).toStrictEqual({ declaration: 'photo', ...STORED_PHOTO });
    expect(added[0]?.new_value).toStrictEqual({ declaration: 'photo' });
  });

  it('TC-R1-60-48 the same state again gives 200 and writes nothing', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await d3(w, c);
    ok(await DECL(c, p1.cookie, DBW, 'photo', tick(4, 'bn')));
    // A later time: the first tick stays.
    setClock(w, LATER);
    const cookie = await w.login(c, p1.mobile, p1.password);

    const answers: request.Response[] = [];
    await expectNothingWritten(w, async () => {
      answers.push(
        await DECL(c, cookie, DBW, 'photo', tick(5, 'bn')),
        await DECL(c, cookie, DBW, 'photo', tick(3, 'bn')),
        await DECL(c, cookie, DBW, 'photo', tick(5, 'en')),
        await DECL(c, cookie, DBW, 'signature', untick(2)),
      );
    });
    for (const res of answers) {
      const body = ok(res);
      expect(body.version).toBe(5);
      expect(body.declarations).toStrictEqual({ photo: STORED_PHOTO });
      expect(savedLines(c, res).map((line) => line.result)).toEqual(['unchanged']);
    }
    const row = await draftRow(w, DBW, p1.id);
    expect(row?.version).toBe(5);
    expect(row?.declarations).toStrictEqual({ photo: STORED_PHOTO });
  });

  it('TC-R1-60-55 a new text version makes the old tick outdated', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await d3(w, c);
    ok(await DECL(c, p1.cookie, DBW, 'photo', tick(4, 'bn')));
    setClock(w, LATER);
    const cookie = await w.login(c, p1.mobile, p1.password);
    setTextVersions(c, photoAt(2));

    // (a) The view keeps the stored tick of text version 1.
    const read = ok(await readDraft(c, cookie, DBW));
    expect(read.declarations).toStrictEqual({ photo: STORED_PHOTO });
    // The old text version is refused now.
    expectError(await DECL(c, cookie, DBW, 'photo', tick(5, 'en', 1)), 409, 'declaration_outdated');

    // (b) A tick of text version 2.
    const events = (await driveEvents(w, DBW)).length;
    const body = ok(await DECL(c, cookie, DBW, 'photo', tick(5, 'en', 2)));
    const stored = {
      textKey: 'upload.declaration.photo',
      textVersion: 2,
      lang: 'en',
      tickedAt: LATER,
    };
    expect(body.version).toBe(6);
    expect(body.declarations).toStrictEqual({ photo: stored });
    expect((await draftRow(w, DBW, p1.id))?.declarations).toStrictEqual({ photo: stored });
    const added = (await driveEvents(w, DBW)).slice(events);
    expect(added.map((row) => row.action)).toEqual(['application.declaration_ticked']);
    expect(added[0]?.old_value).toStrictEqual({ declaration: 'photo', ...STORED_PHOTO });
    expect(added[0]?.new_value).toStrictEqual({
      declaration: 'photo',
      textKey: 'upload.declaration.photo',
      textVersion: 2,
      lang: 'en',
    });
  });

  it('TC-R1-60-53 no candidate value in a log line or a span', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await d3(w, c);

    const answers = [
      await DECL(c, p1.cookie, DBW, 'photo', tick(4, 'bn')),
      await DECL(c, p1.cookie, DBW, 'photo', untick(5)),
      await DECL(c, p1.cookie, DBW, 'photo', untick(6)),
    ];
    expect(answers.map((res) => res.status)).toEqual([200, 200, 200]);
    const conflict = await DECL(c, p1.cookie, DBW, 'signature', tick(4, 'en'));
    expectError(conflict, 409, 'draft_changed');

    const lines = answers.flatMap((res) => savedLines(c, res));
    expect(lines.map((line) => line.result)).toEqual(['changed', 'changed', 'unchanged']);
    for (const line of lines) {
      expect(line).toMatchObject({
        event: 'application_declaration_saved',
        accountId: p1.id,
        driveCode: DBW,
        declaration: 'photo',
      });
      expect(Object.keys(line)).toEqual(expect.arrayContaining(SAVED_KEYS));
    }
    const conflicts = eventsOf(c, 'application_draft_conflict').filter(
      (line) => line.requestId === conflict.headers['x-request-id'],
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      accountId: p1.id,
      driveCode: DBW,
      declaration: 'signature',
    });
    // The check of the world, here too (it runs again after the test).
    expectCleanLogs();
  });
});
