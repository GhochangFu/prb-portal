// The replace of a file and the repeated and concurrent confirms (R1-15): a new file replaces the
// old one (the old object stays in the store), a repeated confirm writes nothing, confirms at the
// same time make 1 change, and the confirm and the save of a section share the draft version.
import { F1, F2, sha } from '@prb/files/test-support';
import type { FileStore } from '@prb/files';
import { MIGRATOR, driveDb, sqlState, withLogin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { eventsOf, expectError, type ApiApp } from './account-world.js';
import {
  P1,
  SVC_N,
  T1,
  confirm,
  draftRow,
  driveEvents,
  expectNothingWritten,
  fileRows,
  link,
  linkOf,
  objectExists,
  printJobs,
  putFile,
  readDraft,
  readLink,
  saveSection,
  setClock,
  up,
  useFilesWorld,
  withDraft,
  wrapStore,
  type UploadLink,
} from './files-world.js';

const world = useFilesWorld();

const DBW = 'wbp_cons_2024';

// LINK, then PUTF of the same file: the link.
async function linkAndPut(
  c: ApiApp,
  cookie: string,
  slot: string,
  file: Uint8Array,
): Promise<UploadLink> {
  const L = linkOf(await link(c, cookie, DBW, slot, file));
  const put = await putFile(L, file);
  expect(put.status).toBe(200);
  return L;
}

// The version of the draft of an answer.
function versionOf(res: request.Response): number {
  expect(res.status, res.text).toBe(200);
  return (res.body as { version: number }).version;
}

// A file store whose sizeOf holds each call until `count` calls have come (at most 10 s). So
// `count` confirms read the row as pending before the first one commits: the others go into the
// transaction with an old row and roll back (the race of the confirm).
function holdChecks(c: ApiApp, count: number): () => number {
  let calls = 0;
  let release: () => void = () => undefined;
  const all = new Promise<void>((resolve) => {
    release = resolve;
  });
  const timer = setTimeout(() => {
    release();
  }, 10_000);
  void all.then(() => {
    clearTimeout(timer);
  });
  wrapStore(c, (store: FileStore) => ({
    ...store,
    async sizeOf(key: string) {
      calls += 1;
      if (calls >= count) release();
      await all;
      return store.sizeOf(key);
    },
  }));
  return () => calls;
}

describe('the replace of a file and the repeated confirms', () => {
  it('TC-R1-15-31 a new file replaces the old file', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    expect(versionOf(await up(c, p1.cookie, DBW, 'photo', F1))).toBe(2);
    const [u1] = await fileRows(DBW, p1.id);
    if (u1 === undefined) throw new Error('no row of U1');

    const res = await up(c, p1.cookie, DBW, 'photo', F2);
    expect(versionOf(res)).toBe(3);
    const rows = await fileRows(DBW, p1.id);
    expect(rows.map((row) => [row.upload_id, row.state])).toEqual([
      [u1.upload_id, 'replaced'],
      [rows[1]?.upload_id, 'checked'],
    ]);
    const u2 = rows[1];
    if (u2 === undefined) throw new Error('no row of U2');
    expect(u2.sha256).toBe(sha(F2));

    // The read link gives the bytes of F2.
    const L = await readLink(c, p1.cookie, DBW, 'photo');
    expect(L.status, L.text).toBe(200);
    const got = await fetch((L.body as { url: string }).url);
    expect(got.status).toBe(200);
    expect(Buffer.from(await got.arrayBuffer()).equals(Buffer.from(F2))).toBe(true);

    const added = await driveEvents(w, DBW, 'application.file_added');
    expect(added).toHaveLength(2);
    expect(added[1]?.old_value).toStrictEqual({ uploadId: u1.upload_id });
    expect(added[1]?.new_value).toMatchObject({ uploadId: u2.upload_id });

    // The object of U1 stays in the store (Q5).
    expect(await objectExists(String(u1.object_key))).toBe(true);

    // The database refuses a second checked row of the slot (the unique index).
    const second = withLogin(w.pg, MIGRATOR, driveDb(DBW), async (client) => {
      await client.query('begin');
      try {
        await client.query(
          "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
        );
        await client.query(
          "insert into application_file (candidate_id, upload_id, slot, object_key, content_type, size_bytes, sha256, config_version, state, issued_at, checked_at) select candidate_id, $2, slot, $3, content_type, size_bytes, sha256, config_version, 'checked', issued_at, checked_at from application_file where upload_id = $1",
          [u2.upload_id, 'a'.repeat(26), `files/${DBW}/${'a'.repeat(26)}`],
        );
      } finally {
        await client.query('rollback');
      }
    });
    expect(await sqlState(second)).toBe('23505');
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['replaced', 'checked']);
  });

  it('TC-R1-15-32 a repeated confirm writes nothing', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    // The state after TC-R1-15-20: U checked, draft version 2.
    const L = await linkAndPut(c, p1.cookie, 'photo', F1);
    expect(versionOf(await confirm(c, p1.cookie, DBW, L.uploadId, 1))).toBe(2);
    const view = await readDraft(c, p1.cookie, DBW);
    expect(view.status, view.text).toBe(200);

    await expectNothingWritten(w, async () => {
      for (const version of [1, 2]) {
        const res = await confirm(c, p1.cookie, DBW, L.uploadId, version);
        expect(versionOf(res)).toBe(2);
        expect(res.body).toStrictEqual(view.body);
      }
    });
    expect(await printJobs()).toHaveLength(1);
    expect(await driveEvents(w, DBW, 'application.file_added')).toHaveLength(1);
    expect(eventsOf(c, 'file_checked').map((line) => line.result)).toEqual([
      'added',
      'unchanged',
      'unchanged',
    ]);
  });

  it('TC-R1-15-33 10 confirms at the same time make 1 change', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const L = await linkAndPut(c, p1.cookie, 'photo', F1);
    const checks = holdChecks(c, 10);

    const answers = await Promise.all(
      Array.from({ length: 10 }, () => confirm(c, p1.cookie, DBW, L.uploadId, 1)),
    );
    for (const res of answers) expect(versionOf(res)).toBe(2);
    // Each confirm read the row as pending and checked the object: 9 rolled back.
    expect(checks()).toBe(10);
    expect(
      eventsOf(c, 'file_checked')
        .map((line) => line.result)
        .sort(),
    ).toEqual(['added', ...Array.from({ length: 9 }, () => 'unchanged')]);
    expect(await driveEvents(w, DBW, 'application.file_added')).toHaveLength(1);
    expect(await printJobs()).toHaveLength(1);
    expect((await draftRow(w, DBW, p1.id))?.version).toBe(2);
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['checked']);
  });

  it('TC-R1-15-34 2 confirms of 2 files with 1 version: 1 wins', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const La = await linkAndPut(c, p1.cookie, 'photo', F1);
    const Lb = await linkAndPut(c, p1.cookie, 'photo', F2);
    const checks = holdChecks(c, 2);

    const answers = await Promise.all([
      confirm(c, p1.cookie, DBW, La.uploadId, 1),
      confirm(c, p1.cookie, DBW, Lb.uploadId, 1),
    ]);
    // Both confirms checked the object: the loser rolled back.
    expect(checks()).toBe(2);
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    const winner = answers.findIndex((res) => res.status === 200);
    const loser = answers[1 - winner];
    if (loser === undefined) throw new Error('no loser');
    expectError(loser, 409, 'draft_changed');
    expect(versionOf(answers[winner] as request.Response)).toBe(2);

    const rows = await fileRows(DBW, p1.id);
    const won = [La, Lb][winner]?.uploadId;
    expect(rows.map((row) => [row.upload_id, row.state]).sort()).toEqual(
      [
        [La.uploadId, La.uploadId === won ? 'checked' : 'pending'],
        [Lb.uploadId, Lb.uploadId === won ? 'checked' : 'pending'],
      ].sort(),
    );
    expect((await draftRow(w, DBW, p1.id))?.version).toBe(2);
    expect(await driveEvents(w, DBW, 'application.file_added')).toHaveLength(1);
    expect(await printJobs()).toHaveLength(1);
  });

  it('TC-R1-15-35 a confirm and a section save share the draft version', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    const L = await linkAndPut(c, p1.cookie, 'photo', F1);

    // (a) The save first (version 1 to 2), then the confirm with version 1.
    expect(versionOf(await saveSection(c, p1.cookie, DBW, 'personal', 1, {}))).toBe(2);
    await expectNothingWritten(w, async () => {
      expectError(await confirm(c, p1.cookie, DBW, L.uploadId, 1), 409, 'draft_changed');
    });
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['pending']);

    // (b) The confirm with version 2 (to 3), then a save with version 2.
    expect(versionOf(await confirm(c, p1.cookie, DBW, L.uploadId, 2))).toBe(3);
    await expectNothingWritten(w, async () => {
      const res = await saveSection(c, p1.cookie, DBW, 'service', 2, SVC_N);
      expectError(res, 409, 'draft_changed');
    });
    expect((await fileRows(DBW, p1.id)).map((row) => row.state)).toEqual(['checked']);
    expect((await draftRow(w, DBW, p1.id))?.version).toBe(3);
  });
});
