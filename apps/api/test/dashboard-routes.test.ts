// The dashboard read routes of the admin group (R1-24, design §6.4, §11.2 item 3): the ready
// drives with the time of their last statistics run, and the counts of 1 drive as sums by each
// column. Each value comes from 1 statement; a code from the path is a parameter only.
import { withAudit } from '@prb/audit';
import { publishForTest } from '@prb/drive-config/test-support';
import { loadDriveConfigText } from '@prb/drives';
import { sql } from 'kysely';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { StaffRouteCheck } from '../src/staff/route-check.js';
import {
  DRIVES,
  JOB_CONTEXT,
  KPSI26_BODY,
  LISTS,
  insertRows,
  lockStatistics,
  seedST,
  statRow,
  stats,
  upsertRun,
  useDashboardWorld,
} from './dashboard-world.js';
import { eventsOf, expectError } from './staff-world.js';
import { expectNotInText } from './helpers.js';

const world = useDashboardWorld();

const MAX_INT = 2147483647;

interface Body {
  applications: number;
  byState: { count: number }[];
  [list: string]: unknown;
}

function sumOf(body: Body, list: (typeof LISTS)[number]): number {
  return (body[list] as { count: number }[]).reduce((total, entry) => total + entry.count, 0);
}

const EMPTY_KPC26 = {
  driveCode: 'kpc26',
  calculatedAt: null,
  applications: 0,
  byStage: [],
  byState: [],
  byCategory: [],
  byGender: [],
  byDistrict: [],
  byPost: [],
};

describe('the dashboard routes', () => {
  it('TC-R1-24-45 (a) the 2 routes have exactly their marker', async () => {
    const w = world();
    const m = await w.m();
    const routes = m.app.get(StaffRouteCheck).routes();
    const list = routes.find((route) => route.method === 'GET' && route.path === DRIVES);
    const statistics = routes.find(
      (route) =>
        route.method === 'GET' && route.path === '/admin/v1/dashboard/drives/:driveCode/statistics',
    );
    expect(statistics?.access).toStrictEqual([
      {
        kind: 'permission',
        code: 'dashboard.read',
        scope: { kind: 'drive', drive: 'driveCode' },
      },
    ]);
    expect(list?.access).toStrictEqual([{ kind: 'session', whenPasswordMustChange: false }]);
    expect(statistics?.isPublic).toBe(false);
    expect(list?.isPublic).toBe(false);
  });

  it('TC-R1-24-38 the list of the ready drives with the time of the run', async () => {
    const w = world();
    await seedST(w);
    const pa1 = await w.signedIn('PA1');
    const sa1 = await w.signedIn('SA1', pa1.m);
    for (const { cookie } of [pa1, sa1]) {
      const res = await pa1.m.send('get', DRIVES, { cookie });
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toStrictEqual({
        drives: [
          { driveCode: 'kpc26', calculatedAt: null },
          { driveCode: 'kpsi26', calculatedAt: '2026-12-08T09:59:30.000Z' },
          { driveCode: 'wbpc26', calculatedAt: '2026-12-08T09:59:40.000Z' },
        ],
      });
    }
  });

  it('TC-R1-24-39 the sums of each column', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('PA1');
    const res = await m.send('get', stats('kpsi26'), { cookie });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toStrictEqual(KPSI26_BODY);
    for (const list of LISTS) expect(sumOf(res.body as Body, list), list).toBe(165);
  });

  it('TC-R1-24-40 a drive with no row and no run row', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('PA1');
    const res = await m.send('get', stats('kpc26'), { cookie });
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual(EMPTY_KPC26);
  });

  it('TC-R1-24-41 a run with 0 applications', async () => {
    const w = world();
    await seedST(w);
    await w.writeRun('kpc26', '2026-12-08T09:59:50.000Z', 0, 0);
    const { m, cookie } = await w.signedIn('PA1');
    const res = await m.send('get', stats('kpc26'), { cookie });
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ ...EMPTY_KPC26, calculatedAt: '2026-12-08T09:59:50.000Z' });
  });

  it('TC-R1-24-42 a code that is not a ready drive gives 404 and no SQL error', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('SA1');
    await w.signedIn('PA1', m);
    const before = await w.statisticRows();
    const codes = [
      'zz99',
      'wbps26',
      'wbx26',
      'KPSI26',
      'kpsi26%27--',
      'kpsi26%20or%201%3D1',
      'a' + 'b'.repeat(52),
      'a' + 'b'.repeat(53),
      '%00',
    ];
    for (const code of codes) {
      const res = await m.send('get', stats(code), { cookie });
      expect(res.status, code).not.toBe(500);
      expectError(res, 404, 'drive_not_found');
    }
    expect(m.logs.text).not.toMatch(/syntax error|SQLSTATE|errorCode/);
    expect(await w.statisticRows()).toEqual(before);
    expect(await w.auditEvents('dashboard.statistics_read')).toEqual([]);
  });

  it('TC-R1-24-47 the read does not wait for the lock of the job', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('PA1');
    const job = w.pg.appDb('prb_central', 1);
    let written!: () => void;
    let commit!: () => void;
    const isWritten = new Promise<void>((resolve) => (written = resolve));
    const committed = new Promise<void>((resolve) => (commit = resolve));
    // The transaction J of the job: it holds the lock and does not commit yet.
    const done = withAudit(job, { ...JOB_CONTEXT, objectId: 'kpsi26' }, async (trx) => {
      await lockStatistics(trx, 'kpsi26');
      await sql`delete from public.drive_statistic where drive_code = 'kpsi26'`.execute(trx);
      await insertRows(trx, 'kpsi26', [
        statRow('application', 'submitted', 'GEN', 'M', 'DJL', 'SI', 200),
      ]);
      await upsertRun(trx, 'kpsi26', '2026-12-08T10:00:00.000Z', 200, 1);
      written();
      await committed;
    });
    try {
      await isWritten;
      const started = Date.now();
      const during = await m.send('get', stats('kpsi26'), { cookie });
      expect(Date.now() - started).toBeLessThan(1000);
      expect(during.status).toBe(200);
      expect(during.body).toStrictEqual(KPSI26_BODY);
      expect(sumOf(during.body as Body, 'byState')).toBe((during.body as Body).applications);
    } finally {
      commit();
      await done;
    }
    const after = await m.send('get', stats('kpsi26'), { cookie });
    expect(after.status).toBe(200);
    expect(after.body).toMatchObject({
      calculatedAt: '2026-12-08T10:00:00.000Z',
      applications: 200,
    });
    expect(sumOf(after.body as Body, 'byState')).toBe(200);
  });

  it('TC-R1-24-48 2 requests at the same time', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('PA1');
    const before = await w.statisticRows();
    const answers = await Promise.all([
      m.send('get', stats('kpsi26'), { cookie }),
      m.send('get', stats('kpsi26'), { cookie }),
    ]);
    for (const res of answers) {
      expect(res.status).toBe(200);
      expect(res.body).toStrictEqual(KPSI26_BODY);
    }
    const events = await w.auditEvents('dashboard.statistics_read');
    expect(events).toHaveLength(2);
    expect(new Set(events.map((event) => event.request_id)).size).toBe(2);
    expect(await w.statisticRows()).toEqual(before);
  });

  it('TC-R1-24-49 the largest count has no overflow', async () => {
    const w = world();
    await w.writeRows('wbpc26', [
      statRow('application', 'submitted', 'GEN', 'M', 'DJL', 'SI', MAX_INT),
      statRow('application', 'submitted', 'GEN', 'M', 'DJL', 'Constable', MAX_INT),
    ]);
    await w.writeRun('wbpc26', '2026-12-08T09:59:40.000Z', MAX_INT, 2);
    const { m, cookie } = await w.signedIn('PA1');
    const res = await m.send('get', stats('wbpc26'), { cookie });
    expect(res.status).toBe(200);
    expect(res.text).toContain('"applications":4294967294');
    expect((res.body as Body).applications).toBe(4294967294);
    expect(res.body).toMatchObject({
      byPost: [
        { value: 'Constable', count: MAX_INT },
        { value: 'SI', count: MAX_INT },
      ],
    });
    expect(res.text).toContain(`"count":${String(MAX_INT)}`);
  });

  it('TC-R1-162-05 the answer has the names of the configuration and of the district', async () => {
    const w = world();
    const config = JSON.parse(
      await readFile(new URL('../../../drives/wbp_cons_2024/v1.json', import.meta.url), 'utf8'),
    ) as { driveCode: string; rules: { version: string } };
    config.driveCode = 'kpsi26';
    config.rules.version = 'kpsi26.v1';
    const loaded = loadDriveConfigText(JSON.stringify(config));
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
    await w.reset(async (c) => {
      await c.query(
        'insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 1, $2, $3, $4)',
        ['kpsi26', loaded.contentHash, loaded.canonicalText, 'kpsi26.v1'],
      );
      await c.query(
        "insert into public.district (code, name_en, name_bn, active) values ('998', 'Test district', 'টেস্ট', false)",
      );
    });
    try {
      await publishForTest(w.appDb, { driveCode: 'kpsi26', version: 1 });
      await w.writeRows('kpsi26', [
        statRow('application', 'submitted', 'C', 'M', '998', null, 4),
        statRow('application', 'submitted', 'ZZ', 'F', '999', null, 2),
      ]);
      const { m, cookie } = await w.signedIn('PA1');
      const res = await m.send('get', stats('kpsi26'), { cookie });
      expect(res.status).toBe(200);
      const body = res.body as Record<string, unknown>;
      expect(body.byCategory).toStrictEqual([
        { value: 'C', name: 'SC', count: 4 },
        { value: 'ZZ', count: 2 },
      ]);
      expect(body.byGender).toStrictEqual([
        { value: 'M', name: 'Male', count: 4 },
        { value: 'F', name: 'Female', count: 2 },
      ]);
      expect(body.byDistrict).toStrictEqual([
        { value: '998', name: 'Test district', count: 4 },
        { value: '999', count: 2 },
      ]);
    } finally {
      await w.reset(async (c) => {
        await c.query("delete from public.drive_config_publish where drive_code = 'kpsi26'");
        await c.query("delete from public.drive_config_version where drive_code = 'kpsi26'");
        await c.query("delete from public.district where code = '998'");
      });
    }
  });

  it('TC-R1-162-06 an error of the names leaves the figures with the codes', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('PA1');
    await w.reset((c) => c.query('revoke select on public.district from prb_app'));
    try {
      const res = await m.send('get', stats('kpsi26'), { cookie });
      expect(res.status).toBe(200);
      expect(res.body).toStrictEqual(KPSI26_BODY);
    } finally {
      await w.reset((c) => c.query('grant select on public.district to prb_app'));
    }
  });

  it('TC-R1-24-50 the Bengali text of the data', async () => {
    const w = world();
    await seedST(w);
    const district = 'দার্জিলিং'.normalize('NFC');
    const post = 'কনস্টেবল'.normalize('NFC');
    await w.writeRows('kpsi26', [
      statRow('application', 'submitted', 'GEN', 'M', district, post, 4),
    ]);
    const { m, cookie } = await w.signedIn('PA1');
    const res = await m.send('get', stats('kpsi26'), { cookie });
    expect(res.status).toBe(200);
    const body = res.body as Body & {
      byDistrict: { value: string | null; count: number }[];
      byPost: { value: string | null; count: number }[];
    };
    expect(body.applications).toBe(169);
    expect(body.byDistrict).toContainEqual({ value: district, count: 4 });
    expect(body.byPost).toContainEqual({ value: post, count: 4 });
    expect(Buffer.from(res.text, 'utf8').includes(Buffer.from(district, 'utf8'))).toBe(true);
    expect(Buffer.from(res.text, 'utf8').includes(Buffer.from(post, 'utf8'))).toBe(true);
  });

  it('TC-R1-24-51 a query parameter from the browser gives 400', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('PA1');
    for (const query of ['?groupBy=aadhaar', '?drive=wbpc26', '?column=application_no']) {
      const res = await m.send('get', `${stats('kpsi26')}${query}`, { cookie });
      expectError(res, 400, 'bad_request');
      expectNotInText(res.text, '1234567');
      const list = await m.send('get', `${DRIVES}${query}`, { cookie });
      expectError(list, 400, 'bad_request');
    }
    const empty = await m.send('get', `${stats('kpsi26')}?`, { cookie });
    expect(empty.status).toBe(200);
    expect(empty.body).toStrictEqual(KPSI26_BODY);
    expectNotInText(empty.text, '1234567');
  });

  it('TC-R1-24-52 a database error gives 500 with no detail and 1 log line', async () => {
    const w = world();
    await seedST(w);
    const { m, cookie } = await w.signedIn('PA1');
    await w.reset((c) => c.query('revoke select on public.drive_statistic from prb_app'));
    const res = await m.send('get', stats('kpsi26'), { cookie });
    expectError(res, 500, 'internal_error');
    expect(res.text).not.toContain('drive_statistic');
    expect(res.text.toLowerCase()).not.toContain('select');
    const lines = eventsOf(m, 'dashboard_read_error');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      requestId: res.headers['x-request-id'],
      errorName: expect.any(String) as unknown,
    });
    expect(await w.auditEvents('dashboard.statistics_read')).toEqual([]);
  });
});
