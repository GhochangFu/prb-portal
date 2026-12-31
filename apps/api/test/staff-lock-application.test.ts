// The drafts and the applications of an account with a staff lock (R1-116, rules 4 and 7): the
// candidate saves nothing, submits nothing and edits nothing, and nothing of the candidate changes.
import { F1 } from '@prb/files/test-support';
import { checkAuditChain } from '@prb/audit';
import { driveDb, withAdmin } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import { expectError, type ApiApp } from './account-world.js';
import { link, linkOf, objectList } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  completeReset,
  forcedSession,
  resetToken,
  rowOf,
  useStaffLocks,
} from './staff-lock-world.js';
import {
  APP,
  B0,
  SECTION,
  SVC_H,
  T1,
  call,
  draftD4,
  driveRows,
  fillDraft,
  readDraft,
  setClock,
  submit,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();
const locks = useStaffLocks();

const DBW = 'wbp_cons_2024';
const DBS = 'wbp_si_2024';
const TABLES = ['application_draft', 'application', 'summary_outbox'] as const;

async function stateOf(w: ProfileWorld): Promise<unknown> {
  const rows: unknown[] = [];
  for (const code of [DBW, DBS]) {
    for (const table of TABLES) rows.push(await driveRows(w, code, table));
  }
  return rows;
}

const LOCK_COLUMNS = [
  'staff_locked_at',
  'staff_locked_by',
  'staff_lock_reason',
  'staff_access_ended_at',
];

type Rows = Record<string, unknown>[];

// The rows of each table of the schema public, 1 text for each table (1 fixed query).
function allRows(w: ProfileWorld, database: string): Promise<Record<string, string>> {
  return withAdmin(w.pg, database, async (client) => {
    const result = await client.query<{ name: string; rows: string }>(
      "select tablename::text as name, query_to_xml(format('select t.* from public.%I t order by t.*::text', tablename), true, false, '')::text as rows from pg_tables where schemaname = 'public' order by 1",
    );
    return Object.fromEntries(result.rows.map(({ name, rows }) => [name, rows]));
  });
}

// The rows of the accounts without the lock data.
async function accountRows(w: ProfileWorld): Promise<Rows> {
  const rows = await w.central(
    async (client) =>
      (
        await client.query<Record<string, unknown>>(
          'select * from public.candidate_account order by id',
        )
      ).rows,
  );
  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).filter(([key]) => !LOCK_COLUMNS.includes(key))),
  );
}

interface EventRow {
  action: string;
  object_type: string;
  object_id: string;
}

async function eventIds(w: ProfileWorld): Promise<Map<string, EventRow>> {
  const rows = await w.central(
    async (client) =>
      (
        await client.query<EventRow & { id: string }>(
          'select id::text as id, action, object_type, object_id from public.audit_event',
        )
      ).rows,
  );
  return new Map(rows.map(({ id, ...event }) => [id, event]));
}

describe('the applications of an account with a staff lock', () => {
  it('TC-R1-116-22 no save, submit, edit, upload or download', async () => {
    const w = world();
    setClock(w, T1);
    const c: ApiApp = await w.c();
    const p1 = await draftD4(w, c);
    const sent = await submit(c, p1.cookie, DBW, B0(p1.version));
    expect(sent.status, sent.text).toBe(200);
    const p2 = await fillDraft(c, p1, DBS, [
      ['personal', {}],
      ['department', { departmental: false }],
    ]);
    // The upload link is from before the lock.
    const { uploadId } = linkOf(await link(c, p1.cookie, DBS, 'photo', F1));
    expect(uploadId).toMatch(/^[0-9a-z-]+$/);

    await locks.lock(w, p1.id);
    const before = await stateOf(w);
    const jobs = await w.jobPayloads();
    const steps: [Parameters<typeof call>[1], string, unknown][] = [
      ['put', SECTION(DBS, 'personal'), { version: p2.version, values: {} }],
      ['put', SECTION(DBW, 'service'), { version: p1.version, values: SVC_H(4, 0, 0) }],
      ['post', `${APP(DBS)}/submit`, B0(p2.version)],
      ['post', `${APP(DBS)}/files/${uploadId}/confirm`, undefined],
      ['post', `${APP(DBW)}/edit/otp`, {}],
      ['post', `${APP(DBW)}/edit/otp/verify`, { code: '482913' }],
      ['post', `${APP(DBW)}/edit`, { version: 1, values: {} }],
      ['get', `${APP(DBW)}/pdf`, undefined],
      ['get', `${APP(DBW)}/files/photo/link`, undefined],
    ];
    for (const [method, path, body] of steps) {
      const res = await call(c, method, path, {
        cookie: await forcedSession(c, p1.id),
        ...(body === undefined ? {} : { body }),
      });
      expect(res.status, path).toBe(401);
      expectError(res, 401, 'unauthorized');
    }
    expect(await stateOf(w)).toEqual(before);
    expect(await w.jobPayloads()).toEqual(jobs);
  });

  it('TC-R1-116-32 (draft) after the unlock and the new password the draft is there', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await draftD4(w, c);
    const before = await readDraft(c, p1.cookie, DBW);
    expect(before.status, before.text).toBe(200);
    await locks.cycle(w, p1.id);
    expectError(await readDraft(c, p1.cookie, DBW), 401, 'unauthorized');
    setClock(w, new Date(new Date(T1).getTime() + 60_000).toISOString());
    const { mobile } = await rowOf(w, p1.id);
    const done = await completeReset(
      c,
      mobile,
      await resetToken(w, mobile),
      'Monsoon-Window-88',
      '1995-06-15',
    );
    expect(done.status, done.text).toBe(204);
    const after = await readDraft(c, await forcedSession(c, p1.id), DBW);
    expect(after.status, after.text).toBe(200);
    expect(after.body).toEqual(before.body);
  });

  it('TC-R1-116-40 the lock and the unlock change only the lock data', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await draftD4(w, c);
    const sent = await submit(c, p1.cookie, DBW, B0(p1.version));
    expect(sent.status, sent.text).toBe(200);
    await fillDraft(c, p1, DBS, [['personal', {}]]);
    const databases = ['prb_central', driveDb(DBW), driveDb(DBS)];
    const before = await Promise.all(databases.map((name) => allRows(w, name)));

    const accounts = await accountRows(w);
    const objects = await objectList();
    expect(objects.length).toBeGreaterThan(0);
    const events = await eventIds(w);

    await locks.cycle(w, p1.id);
    const after = await Promise.all(databases.map((name) => allRows(w, name)));
    expect(after.slice(1)).toEqual(before.slice(1));
    const changed = Object.keys(after[0] ?? {}).filter(
      (table) => after[0]?.[table] !== before[0]?.[table],
    );
    // staff_account has the new staff member of the helper; audit_seal and its rows belong to the
    // audit log.
    expect(changed.filter((table) => !table.startsWith('audit_')).sort()).toEqual([
      'candidate_account',
      'staff_account',
    ]);
    expect(await accountRows(w)).toEqual(accounts);
    expect(await objectList()).toEqual(objects);
    // The audit log keeps each old event, and only the lock and the unlock of the account are new.
    const now = await eventIds(w);
    for (const [id, event] of events) expect(now.get(id)).toEqual(event);
    const added = [...now].filter(([id]) => !events.has(id)).map(([, event]) => event);
    const ofAccount = added.filter((event) => event.object_id === p1.id);
    expect(ofAccount.map(({ action }) => action).sort()).toEqual([
      'test.staff_lock',
      'test.staff_unlock',
    ]);
    expect(
      added.filter((event) => !ofAccount.includes(event)).map(({ object_type }) => object_type),
    ).toEqual([]);
    for (const database of databases) {
      for (const table of ['audit_event', 'audit_change'] as const) {
        const result = await checkAuditChain({ url: w.pg.appUrl, database, table });
        expect(result, `${database} ${table}`).toMatchObject({ status: 'ok' });
      }
    }
  });
});
