// The helpdesk is read only (R1-25, design §11.2 item 4 "with no change of data"): the full flow of
// the 3 routes changes no row of any database; each new audit event is central and has 1 of the 3
// actions. A write method on these routes, and HEAD on the link route, is refused with no event.
import { driveDb } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import { printJobs } from './files-world.js';
import {
  CANDIDATES,
  FLOW_FILES,
  HELPDESK_DRIVES,
  L,
  SEARCH,
  call,
  dumpOf,
  flowOf,
  linkPath,
  useHelpdeskWorld,
  type FlowAnswers,
  type HelpdeskWorld,
} from './helpdesk-world.js';
import { expectError } from './staff-world.js';

const world = useHelpdeskWorld();

const ACTIONS = ['helpdesk.search', 'helpdesk.candidate_read', 'helpdesk.file_link_issued'];
const DATABASES = ['prb_central', ...HELPDESK_DRIVES.map((code) => driveDb(code))];

async function dumps(w: HelpdeskWorld): Promise<Record<string, Record<string, string[]>>> {
  const all: Record<string, Record<string, string[]>> = {};
  for (const database of DATABASES) all[database] = await dumpOf(w, database);
  return all;
}

// The statuses of the answers of a flow, by label.
function statuses(answers: FlowAnswers): Record<string, number> {
  return Object.fromEntries(answers.map(([label, res]) => [label, res.status]));
}

describe('the helpdesk changes no data', () => {
  it('TC-R1-25-34 the flow of SA1, PU1 and PU6 changes no row; PA1 gets 403 and writes no event', async () => {
    const w = world();
    const ids = await w.hw();
    await w.profiles(ids);
    const files = await w.files(ids);
    expect(Object.keys(files)).toHaveLength(7);
    const sa1 = await w.signedIn('SA1');
    const m = sa1.m;
    const pu1 = await w.signedIn('PU1', m);
    const pu6 = await w.signedIn('PU6', m);
    const pa1 = await w.signedIn('PA1', m);
    const before = await dumps(w);
    // The dump has the rows (6 accounts, the 6 summary rows, the 5 files of kpsi26).
    expect(before.prb_central?.candidate_account).toHaveLength(6);
    expect(before.prb_central?.candidate_summary).toHaveLength(6);
    expect(before[driveDb('kpsi26')]?.application_file).toHaveLength(5);
    const counts = await w.counts();
    const jobs = (await printJobs()).length;
    const centralEvents = (await w.auditEvents()).length;

    const sa1Flow = await flowOf(m, sa1.cookie, ids, FLOW_FILES.SA1);
    for (const [label, res] of sa1Flow) expect(res.status, `SA1 ${label}`).toBe(200);
    // TC-R1-117-22: the helpdesk opens the drives with the login of the admin group.
    const logins = await w.central(async (c) => {
      const result = await c.query<{ name: string }>(
        "select distinct usename::text as name from pg_stat_activity where datname like 'prb\\_drive\\_%' and usename = 'prb_admin'",
      );
      return result.rows.map((row) => row.name);
    });
    expect(logins).toEqual(['prb_admin']);
    const pu1Flow = statuses(await flowOf(m, pu1.cookie, ids, FLOW_FILES.PU1));
    expect(pu1Flow).toMatchObject({ 'G H1': 200, 'G H2': 404, 'G H3': 200, 'G H4': 404 });
    expect(pu1Flow).toMatchObject({ 'G H5': 404, 'G H6': 200 });
    for (const [label, status] of Object.entries(pu1Flow)) {
      if (!label.startsWith('G ')) expect(status, `PU1 ${label}`).toBe(200);
    }
    const pu6Flow = statuses(await flowOf(m, pu6.cookie, ids, FLOW_FILES.PU6));
    expect(pu6Flow).toMatchObject({ 'G H1': 200, 'G H2': 200, 'G H3': 404, 'G H4': 404 });
    expect(pu6Flow).toMatchObject({ 'G H5': 404, 'G H6': 404 });
    for (const [label, status] of Object.entries(pu6Flow)) {
      if (!label.startsWith('G ')) expect(status, `PU6 ${label}`).toBe(200);
    }
    const helpdeskBefore = (await w.helpdeskEvents()).length;
    for (const [label, res] of await flowOf(m, pa1.cookie, ids, FLOW_FILES.SA1)) {
      expectError(res, 403, 'forbidden');
      expect(label).not.toBe('');
    }
    expect(await w.helpdeskEvents()).toHaveLength(helpdeskBefore);

    expect(await dumps(w)).toStrictEqual(before);
    const after = await w.counts();
    for (const code of HELPDESK_DRIVES) {
      expect(after[`${code}.audit_event`], code).toBe(counts[`${code}.audit_event`]);
      expect(after[`${code}.audit_change`], code).toBe(counts[`${code}.audit_change`]);
    }
    expect(after['prb_central.audit_change']).toBe(counts['prb_central.audit_change']);
    const events = (await w.auditEvents()).slice(centralEvents);
    // SA1: 5 + 6 + 4; PU1: 5 + 3 + 3; PU6: 5 + 2 + 1 (a refused detail writes no event).
    expect(events).toHaveLength(15 + 11 + 8);
    for (const row of events) expect(ACTIONS).toContain(row.action);
    expect((await printJobs()).length).toBe(jobs);
  });

  it('TC-R1-25-35 a write method on the 3 routes is refused with no data change and no event', async () => {
    const w = world();
    const ids = await w.hw();
    await w.files(ids);
    const { m, cookie } = await w.signedIn('SA1');
    const detail = `${CANDIDATES}/${ids.H1}`;
    const link = linkPath(ids.H1, 'kpsi26', 'photo');
    const before = await dumps(w);
    const counts = await w.counts();
    const sends: ['put' | 'patch' | 'delete' | 'post' | 'get', string][] = [];
    for (const method of ['put', 'patch', 'delete'] as const) {
      for (const path of [SEARCH, detail, link]) sends.push([method, path]);
    }
    sends.push(['post', detail], ['post', link], ['get', SEARCH]);
    for (const [method, path] of sends) {
      const res = await call(m, method, path, { cookie, body: { name: 'X' } });
      expect([404, 405], `${method} ${path}`).toContain(res.status);
      expectError(res, res.status, res.status === 404 ? 'not_found' : 'method_not_allowed');
    }
    expect(await dumps(w)).toStrictEqual(before);
    expect(await w.counts()).toStrictEqual(counts);
    expect(await w.helpdeskEvents()).toEqual([]);
  });

  it('TC-R1-25-35 (HEAD) HEAD on the link route gives 405 with no link and no event', async () => {
    const w = world();
    const ids = await w.hw();
    await w.files(ids);
    const { m, cookie } = await w.signedIn('SA1');
    const counts = await w.counts();
    const res = await L(m, cookie, ids.H1, 'kpsi26', 'photo', { method: 'head' });
    expect(res.status).toBe(405);
    expect(res.body).toStrictEqual({});
    expect(res.headers['location']).toBeUndefined();
    expect(await w.counts()).toStrictEqual(counts);
    expect(await w.helpdeskEvents()).toEqual([]);
    // The GET of the same link still works.
    expect((await L(m, cookie, ids.H1, 'kpsi26', 'photo')).status).toBe(200);
  });

  it('TC-R1-25-35 (HEAD detail) HEAD on the detail route gives 405 with no data and no event', async () => {
    const w = world();
    const ids = await w.hw();
    const { m, cookie } = await w.signedIn('SA1');
    const counts = await w.counts();
    const res = await call(m, 'head', `${CANDIDATES}/${ids.H1}`, { cookie });
    expect(res.status).toBe(405);
    expect(res.body).toStrictEqual({});
    expect(await w.counts()).toStrictEqual(counts);
    expect(await w.helpdeskEvents()).toEqual([]);
    // The GET of the same detail still works and writes its event.
    expect((await call(m, 'get', `${CANDIDATES}/${ids.H1}`, { cookie })).status).toBe(200);
    expect((await w.helpdeskEvents()).map((row) => row.action)).toEqual([
      'helpdesk.candidate_read',
    ]);
  });
});
