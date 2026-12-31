// "My applications" of the candidate group (R1-23): GET /candidate/v1/applications reads only the
// candidate summary of prb_central and the published drive configuration, with the next action of
// each application. It changes no data and reads no drive database.
import { parseApplicationsResponse, type ApplicationListItem } from '@prb/summary';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { IPA, ORIGIN, UA, eventsOf, expectError, type ApiApp } from './account-world.js';
import {
  APPLICATIONS,
  PDF,
  NOW,
  T1,
  apps,
  rows,
  seedSummary,
  summaryRows,
  t1Plus,
  useApplicationsWorld,
} from './applications-world.js';
import {
  bare,
  driveJson,
  expectNothingWritten,
  seedVersion,
  setClock,
} from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';

const world = useApplicationsWorld();

const DOB = '1995-06-15';

async function namesOf(code: string): Promise<{ en: string; bn: string }> {
  return (await driveJson(code)).names as { en: string; bn: string };
}

function entriesOf(res: request.Response): ApplicationListItem[] {
  return (res.body as { applications: ApplicationListItem[] }).applications;
}

function entryOf(res: request.Response, code: string): ApplicationListItem {
  const entry = entriesOf(res).find((item) => item.driveCode === code);
  if (entry === undefined) throw new Error(`no entry ${code}`);
  return entry;
}

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, NOW);
  const c = await w.c();
  return { w, c };
}

// The select right of prb_app on candidate_summary is taken away for the time of fn.
async function withoutSummaryRight(w: ProfileWorld, fn: () => Promise<void>): Promise<void> {
  await w.central((client) => client.query('revoke select on candidate_summary from prb_app'));
  try {
    await fn();
  } finally {
    await w.central((client) => client.query('grant select on candidate_summary to prb_app'));
  }
}

describe('GET /candidate/v1/applications', () => {
  it('TC-R1-23-11 the applications of the session', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    const { R1, R2 } = rows(p1.id, 'other');
    await seedSummary(w, [R1, R2]);
    const res = await apps(c, p1.cookie);
    expect(res.status, res.text).toBe(200);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(entriesOf(res)).toHaveLength(2);
    expect(entryOf(res, 'wbp_cons_2024')).toStrictEqual({
      driveCode: 'wbp_cons_2024',
      names: await namesOf('wbp_cons_2024'),
      applicationNo: 'WC000001',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: '2024-03-10T06:30:00.000Z',
      nextAction: { kind: 'download', href: PDF('wbp_cons_2024') },
    });
    const kp = entryOf(res, 'kp_cons_2024');
    expect(kp).toMatchObject({
      applicationNo: 'KC000007',
      nextAction: { kind: 'pay', inactive: true },
    });
    expect(kp.nextAction).toStrictEqual({ kind: 'pay', inactive: true });
    for (const entry of entriesOf(res)) {
      expect(entry.names.bn).toBe(entry.names.bn.normalize('NFC'));
    }
    expect(parseApplicationsResponse(res.body)).not.toBeNull();
  });

  it('TC-R1-23-12 no row of another candidate and no deleted row', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    const p3 = await bare(w, c, DOB);
    const r = rows(p1.id, p3.id);
    await seedSummary(w, [r.R1, r.R2, r.R3, r.R4, r.R5]);
    const res = await apps(c, p1.cookie);
    expect(res.status, res.text).toBe(200);
    expect(entriesOf(res)).toHaveLength(3);
    expect(new Set(entriesOf(res).map((entry) => entry.applicationNo))).toStrictEqual(
      new Set(['WC000001', 'KC000007', null]),
    );
    expect(entryOf(res, 'wbp_si_2024')).toMatchObject({
      state: 'draft',
      applicationNo: null,
      nextAction: { kind: 'continue', href: '/drives/wbp_si_2024/apply' },
    });
    for (const text of ['WC000002', 'WS000003', p3.id]) {
      expect(res.text).not.toContain(text);
    }
  });

  it('TC-R1-23-16 the order of the list', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    const r = rows(p1.id, 'other');
    await seedSummary(w, [
      r.R1,
      r.R2,
      r.R3,
      {
        driveCode: 'kp_si_2023',
        applicationId: 9,
        candidateId: p1.id,
        applicationNo: 'KS000009',
        state: 'submitted',
        paymentState: 'not_required',
        changedAt: t1Plus(1),
      },
    ]);
    const res = await apps(c, p1.cookie);
    expect(res.status, res.text).toBe(200);
    expect(entriesOf(res).map((entry) => entry.driveCode)).toStrictEqual([
      'wbp_si_2024',
      'kp_cons_2024',
      'kp_si_2023',
      'wbp_cons_2024',
    ]);
  });

  it('TC-R1-23-17 a read changes no data; only GET has a result', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    const { R1, R2 } = rows(p1.id, 'other');
    await seedSummary(w, [R1, R2]);
    const before = await summaryRows(w);
    const counts = await w.auditCounts();
    await expectNothingWritten(w, async () => {
      const texts: string[] = [];
      for (let i = 0; i < 3; i += 1) {
        const res = await apps(c, p1.cookie);
        expect(res.status).toBe(200);
        texts.push(res.text);
      }
      expect(new Set(texts).size).toBe(1);
      expect(await w.auditCounts()).toStrictEqual(counts);
      for (const method of ['post', 'put', 'patch', 'delete'] as const) {
        for (const [origin, status, error] of [
          [ORIGIN, 404, 'not_found'],
          ['https://evil.example.test', 403, 'forbidden'],
        ] as const) {
          const res = await request(c.server)
            [method](APPLICATIONS)
            .set('X-Forwarded-For', IPA)
            .set('User-Agent', UA)
            .set('Origin', origin)
            .set('Cookie', p1.cookie);
          expectError(res, status, error);
        }
      }
    });
    expect(await summaryRows(w)).toStrictEqual(before);
  });

  it('TC-R1-23-19 an unknown state does not break the answer', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    await seedSummary(w, [{ ...rows(p1.id, 'other').R1, state: 'held', version: 2 }]);
    const res = await apps(c, p1.cookie);
    expect(res.status, res.text).toBe(200);
    expect(entryOf(res, 'wbp_cons_2024')).toMatchObject({
      state: 'held',
      applicationNo: 'WC000001',
      nextAction: { kind: 'none' },
    });
  });

  it('TC-R1-23-20 no drive database is read', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    const r = rows(p1.id, 'other');
    await seedSummary(w, [r.R1, r.R2, r.R3]);
    const saved = await w.central(
      async (client) =>
        (
          await client.query<{ drive_code: string; host: string; port: number }>(
            'select drive_code, host, port from public.drive_database',
          )
        ).rows,
    );
    expect(saved.length).toBeGreaterThan(0);
    await w.pg.guardOff('prb_central', async (client) => {
      await client.query("update public.drive_database set host = '127.0.0.1', port = 1");
    });
    try {
      const res = await apps(c, p1.cookie);
      expect(res.status, res.text).toBe(200);
      expect(entriesOf(res)).toHaveLength(3);
      for (const code of ['wbp_cons_2024', 'kp_cons_2024', 'wbp_si_2024']) {
        expect(entryOf(res, code).names).toStrictEqual(await namesOf(code));
      }
      expect(entryOf(res, 'wbp_si_2024').nextAction).toStrictEqual({
        kind: 'continue',
        href: '/drives/wbp_si_2024/apply',
      });
      expect(eventsOf(c, 'applications_failed')).toEqual([]);
    } finally {
      await w.pg.guardOff('prb_central', async (client) => {
        for (const row of saved) {
          await client.query(
            'update public.drive_database set host = $2, port = $3 where drive_code = $1',
            [row.drive_code, row.host, row.port],
          );
        }
      });
    }
  });

  it('TC-R1-23-21 an error of the central database gives no detail', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    await seedSummary(w, [rows(p1.id, 'other').R1]);
    await withoutSummaryRight(w, async () => {
      const res = await apps(c, p1.cookie);
      expectError(res, 500, 'internal_error');
      expect(res.headers['cache-control']).toBe('no-store');
      for (const text of [
        'candidate_summary',
        'select',
        'permission',
        'prb_app',
        'localhost',
        '127.0.0.1',
        'at ',
        'WC000001',
      ]) {
        expect(res.text).not.toContain(text);
      }
    });
    expect(eventsOf(c, 'applications_failed')).toHaveLength(1);
  });

  it('TC-R1-23-22 no candidate value in a log', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    const { R1, R2 } = rows(p1.id, 'other');
    await seedSummary(w, [R1, R2]);
    const base = Object.keys(eventsOf(c, 'login_succeeded')[0] ?? {}).filter(
      (key) => !['accountId', 'loginMasked', 'ip', 'requestId'].includes(key),
    );
    expect(base.length).toBeGreaterThan(0);
    const mark = c.logs.lines.length;
    expect((await apps(c, p1.cookie)).status).toBe(200);
    await withoutSummaryRight(w, async () => {
      expectError(await apps(c, p1.cookie), 500, 'internal_error');
    });
    const text = c.logs.lines.slice(mark).join('\n');
    for (const value of ['WC000001', 'KC000007', 'ANANYA MONDAL', p1.mobile, p1.email, p1.id]) {
      expect(text).not.toContain(value);
    }
    const lines = eventsOf(c, 'applications_failed');
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? {};
    expect(line).not.toHaveProperty('accountId');
    const allowed = new Set([...base, 'event', 'errorName', 'errorCode', 'requestId']);
    for (const key of Object.keys(line)) expect(allowed, key).toContain(key);
    for (const key of ['event', 'errorName', 'requestId']) expect(line).toHaveProperty(key);
  });

  it('R1-23 L1 a drive with no readable published configuration still shows', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    await seedVersion(w, { code: 't_gone_2024', version: 1, publish: false });
    await seedSummary(w, [
      {
        driveCode: 't_gone_2024',
        applicationId: -1,
        candidateId: p1.id,
        applicationNo: null,
        state: 'draft',
        paymentState: null,
        changedAt: T1,
      },
      rows(p1.id, 'other').R1,
    ]);
    const res = await apps(c, p1.cookie);
    expect(res.status, res.text).toBe(200);
    expect(entriesOf(res)).toHaveLength(2);
    expect(entryOf(res, 't_gone_2024')).toMatchObject({
      names: { en: 't_gone_2024', bn: 't_gone_2024' },
      nextAction: { kind: 'none' },
    });
    expect(entryOf(res, 'wbp_cons_2024').nextAction).toStrictEqual({
      kind: 'download',
      href: PDF('wbp_cons_2024'),
    });
    const lines = eventsOf(c, 'applications_drive_config_unreadable');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ driveCode: 't_gone_2024' });
    expect(lines[0]).not.toHaveProperty('accountId');

    // Lead fix 2 of 2026-12-16: at most 1 line per drive code (and code) per process.
    const again = await apps(c, p1.cookie);
    expect(again.status, again.text).toBe(200);
    expect(entryOf(again, 't_gone_2024').nextAction).toStrictEqual({ kind: 'none' });
    expect(eventsOf(c, 'applications_drive_config_unreadable')).toHaveLength(1);
  });

  it('R1-23 L1 no application gives an empty list', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    const res = await apps(c, p1.cookie);
    expect(res.status).toBe(200);
    expect(res.text).toBe('{"applications":[]}');
  });
  it('R1-22 P21 b a complete application in the open edit window of t_edit_2024 has the edit link', async () => {
    const w = world();
    // E_MID of the R1-22 test cases: in the edit window of the drive file (8 to 14 April 2024).
    setClock(w, '2024-04-10T06:30:00.000Z');
    const c = await w.c();
    const p1 = await bare(w, c, DOB);
    await seedVersion(w, {
      code: 't_edit_2024',
      version: 1,
      edit: (config) => {
        const window = config.editWindow as Record<string, unknown>;
        config.editWindow = {
          ...window,
          fields: ['category', 'class_x_year'],
          categoryChanges: [{ from: 'G', to: ['O'] }],
        };
      },
    });
    await seedSummary(w, [
      {
        driveCode: 't_edit_2024',
        applicationId: 1,
        candidateId: p1.id,
        applicationNo: 'TE240000001',
        state: 'submitted',
        paymentState: 'not_required',
        changedAt: T1,
      },
      rows(p1.id, 'other').R1,
    ]);
    const res = await apps(c, p1.cookie);
    expect(res.status, res.text).toBe(200);
    expect(entryOf(res, 't_edit_2024').nextAction).toStrictEqual({
      kind: 'download',
      href: PDF('t_edit_2024'),
      edit: '/drives/t_edit_2024/apply?section=edit',
    });
    // wbp_cons_2024 v1 has an edit window with no fields: no edit link.
    expect(entryOf(res, 'wbp_cons_2024').nextAction).toStrictEqual({
      kind: 'download',
      href: PDF('wbp_cons_2024'),
    });
    expect(parseApplicationsResponse(res.body)).toStrictEqual(res.body);
    // The permission gate of the route: no session, no list.
    const anonymous = await apps(c, undefined);
    expect(anonymous.status).toBe(401);
  });

  it('TC-R1-86-03 an own version that is not readable gives no edit link and 1 log line', async () => {
    const { w, c } = await setup();
    const p1 = await bare(w, c, DOB);
    const { R1, R2 } = rows(p1.id, 'other');
    await seedSummary(w, [
      { ...R1, configVersion: 99 },
      { ...R2, paymentState: 'not_required' },
    ]);
    for (let i = 0; i < 2; i += 1) {
      const res = await apps(c, p1.cookie);
      expect(res.status, res.text).toBe(200);
      expect(entryOf(res, 'wbp_cons_2024')).toMatchObject({
        names: await namesOf('wbp_cons_2024'),
        nextAction: { kind: 'download', href: PDF('wbp_cons_2024') },
      });
      expect(entryOf(res, 'wbp_cons_2024').nextAction).not.toHaveProperty('edit');
      expect(entryOf(res, 'kp_cons_2024').nextAction).toMatchObject({ kind: 'download' });
    }
    const lines = eventsOf(c, 'applications_drive_config_unreadable');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ driveCode: 'wbp_cons_2024', code: 'version_not_found' });
    // The drive code and the read code only: no other field than those of each log line.
    const base = Object.keys(eventsOf(c, 'login_succeeded')[0] ?? {}).filter(
      (key) => !['accountId', 'loginMasked', 'ip'].includes(key),
    );
    const allowed = new Set([...base, 'event', 'driveCode', 'code', 'requestId']);
    expect(Object.keys(lines[0] ?? {}).filter((key) => !allowed.has(key))).toEqual([]);
    for (const text of [p1.id, 'WC000001']) expect(JSON.stringify(lines)).not.toContain(text);
  });
});
