// The masters read routes of the candidate group (R1-12): the active states, the active districts
// and the active police stations of a district, sorted by the English name. They need a session,
// not an Origin. A missing or an inactive district gives 404; an active district with no active
// police station gives an empty list. There is no subdivision route (owner answer Q6 B).
import { runProfileCli } from '@prb/profile';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { P1, expectError, type ApiApp } from './account-world.js';
import { MASTERS, useProfileWorld, type MastersFile } from './profile-world.js';

const world = useProfileWorld();

const STATES = `${MASTERS}/states`;
const DISTRICTS = `${MASTERS}/districts`;
const policeStationsOf = (code: string) => `${MASTERS}/districts/${code}/police-stations`;
const ROUTES = [STATES, DISTRICTS, policeStationsOf('TD1')];

// No answer has a stack, a SQL text or a table name.
const TECHNICAL = /stack|select |SQLSTATE|police_station|subdivision_code|district_code/i;

// The M1 file of TC-R1-12-15: TP112 with a new nameBn, TP121 inactive, a new row TP113.
function m1(file: MastersFile): MastersFile {
  for (const row of file.policeStations) {
    if (row.code === 'TP112') row.nameBn = 'আসানসোল দক্ষিণ';
    if (row.code === 'TP121') row.active = false;
  }
  file.policeStations.push({
    code: 'TP113',
    subdivisionCode: 'TS11',
    nameEn: 'Asansol (Central)',
    nameBn: 'আসানসোল (মধ্য)',
    active: true,
  });
  return file;
}

async function loggedIn(): Promise<{ c: ApiApp; k1: string }> {
  const w = world();
  await w.seedA1();
  const c = await w.c();
  const k1 = await w.login(c, '9876500001', P1);
  return { c, k1 };
}

function codesOf(body: unknown): string[] {
  return (body as { code: string }[]).map((item) => item.code);
}

describe('the masters read routes', () => {
  it('TC-R1-12-20 gives the active districts sorted by the English name', async () => {
    const { c, k1 } = await loggedIn();
    const res = await c.send('get', DISTRICTS, { cookie: k1 });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.text).toBe(
      '[{"code":"TD2","nameEn":"Nadia","nameBn":"নদিয়া"},{"code":"TD1","nameEn":"Paschim Bardhaman","nameBn":"পশ্চিম বর্ধমান"}]',
    );
    for (const item of res.body as { nameBn: string }[]) {
      expect(item.nameBn).toBe(item.nameBn.normalize('NFC'));
    }
  });

  it('TC-R1-12-83 gives the active states sorted by the English name', async () => {
    const w = world();
    const { c, k1 } = await loggedIn();
    // (a) IN-LD is inactive.
    const a = await c.send('get', STATES, { cookie: k1 });
    expect(a.status).toBe(200);
    expect(a.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(a.headers['cache-control']).toBe('no-store');
    expect(a.text).toBe(
      '[{"code":"IN-AS","nameEn":"Assam","nameBn":"আসাম"},{"code":"IN-DL","nameEn":"Delhi","nameBn":"দিল্লি"},{"code":"IN-WB","nameEn":"West Bengal","nameBn":"পশ্চিমবঙ্গ"}]',
    );
    for (const item of a.body as { nameBn: string }[]) {
      expect(item.nameBn).toBe(item.nameBn.normalize('NFC'));
    }
    // (b) No cookie.
    expectError(await c.send('get', STATES), 401, 'unauthorized');
    // (c) M6: IN-AS inactive. The same GET at once has no old list.
    const m6 = w.m0();
    for (const row of m6.states) if (row.code === 'IN-AS') row.active = false;
    await w.loadFile(m6, 'R1-12 test change');
    const c2 = await c.send('get', STATES, { cookie: k1 });
    expect(c2.status).toBe(200);
    expect(codesOf(c2.body)).toEqual(['IN-DL', 'IN-WB']);
    // (d) No route for the districts of a state.
    const d = await c.send('get', `${STATES}/IN-WB/districts`, { cookie: k1 });
    expectError(d, 404, 'not_found');
  });

  it('TC-R1-12-21 hides inactive rows and refuses a bad code', async () => {
    const { c, k1 } = await loggedIn();
    const get = (path: string) => c.send('get', path, { cookie: k1 });
    const answers = [];

    // (a) The active police stations of TD1: TP119 is inactive; TP191 is active, but its
    // subdivision TS19 is inactive. Each item has exactly 3 keys (no commissionerate).
    const a = await get(policeStationsOf('TD1'));
    expect(a.status).toBe(200);
    expect(a.text).toBe(
      '[{"code":"TP111","nameEn":"Asansol (North)","nameBn":"আসানসোল (উত্তর)"},{"code":"TP112","nameEn":"Asansol (South)","nameBn":"আসানসোল (দক্ষিণ)"},{"code":"TP121","nameEn":"Durgapur","nameBn":"দুর্গাপুর"}]',
    );
    for (const item of a.body as object[]) {
      expect(Object.keys(item)).toEqual(['code', 'nameEn', 'nameBn']);
    }
    answers.push(a);
    // (b) An inactive district; (c) a district that is not there.
    for (const code of ['TD9', 'TD3']) {
      const res = await get(policeStationsOf(code));
      expectError(res, 404, 'not_found');
      answers.push(res);
    }
    // (d) The police stations of TD2.
    const d = await get(policeStationsOf('TD2'));
    expect(d.status).toBe(200);
    expect(codesOf(d.body)).toEqual(['TP211']);
    answers.push(d);
    // (e), (f) The 2 subdivision routes are removed.
    for (const path of [
      `${MASTERS}/districts/TD1/subdivisions`,
      `${MASTERS}/subdivisions/TS11/police-stations`,
    ]) {
      const res = await get(path);
      expectError(res, 404, 'not_found');
      answers.push(res);
    }
    // (g) SQL text in the code (URL encoded); (h) a code in small letters.
    for (const path of [
      `${MASTERS}/districts/TD1'%20OR%20'1'%3D'1/police-stations`,
      policeStationsOf('td1'),
    ]) {
      const res = await get(path);
      expectError(res, 400, 'bad_request');
      answers.push(res);
    }
    for (const res of answers) expect(res.text).not.toMatch(TECHNICAL);
  });

  it('TC-R1-12-22 needs a session, not an Origin', async () => {
    const w = world();
    const { c, k1 } = await loggedIn();
    for (const path of ROUTES) {
      // (a) No cookie.
      expectError(await c.send('get', path), 401, 'unauthorized');
      // (b) K1 and no Origin.
      const res = await c.send('get', path, { cookie: k1, origin: null });
      expect(res.status, path).toBe(200);
    }
    // (c) A session that was idle 1801 s (SESSION_IDLE_SECONDS 1800).
    w.at(1801);
    for (const path of ROUTES) {
      expectError(await c.send('get', path, { cookie: k1 }), 401, 'unauthorized');
    }
  });

  it('TC-R1-12-23 gives no old list after a master load', async () => {
    const w = world();
    const { c, k1 } = await loggedIn();
    const path = policeStationsOf('TD1');
    const first = await c.send('get', path, { cookie: k1 });
    expect(first.status).toBe(200);
    expect(codesOf(first.body)).toContain('TP121');

    expect(await w.loadFile(m1(w.m0()), 'R1-12 test change')).toStrictEqual({
      inserted: 1,
      updated: 2,
      unchanged: 19,
    });
    const second = await c.send('get', path, { cookie: k1 });
    expect(second.status).toBe(200);
    expect(codesOf(second.body)).toEqual(['TP113', 'TP111', 'TP112']);

    // An active district with no police station at all gives an empty list; a district that is not
    // there gives 404 (the 2 cases are not the same).
    const file = m1(w.m0());
    file.districts.push({ code: 'TD4', nameEn: 'New District', nameBn: 'নতুন জেলা', active: true });
    await w.loadFile(file, 'R1-12 test change');
    const empty = await c.send('get', policeStationsOf('TD4'), { cookie: k1 });
    expect(empty.status).toBe(200);
    expect(empty.text).toBe('[]');
    expectError(await c.send('get', policeStationsOf('TD3'), { cookie: k1 }), 404, 'not_found');
  });

  it('TC-R1-12-18 a Bengali name in NFD and a name with SQL text are stored and given as text', async () => {
    const w = world();
    const { c, k1 } = await loggedIn();
    const nfc = 'কোতোয়ালি'.normalize('NFC');
    const nfd = nfc.normalize('NFD');
    expect(nfd).toContain('ো');
    const sqlName = "Kotwali'); DROP TABLE district;--";
    const m2 = w.m0();
    for (const row of m2.policeStations) {
      if (row.code === 'TP211') {
        row.nameBn = nfd;
        row.nameEn = sqlName;
      }
    }

    // The CLI function with the file M2: exit code 0 and 1 line on stdout.
    const dir = await mkdtemp(join(tmpdir(), 'prb-m2-'));
    try {
      const file = join(dir, 'm2.json');
      await writeFile(file, JSON.stringify(m2));
      const out: string[] = [];
      const err: string[] = [];
      const code = await runProfileCli(
        ['masters', 'load', '--file', file, '--reason', 'R1-12 test NFD'],
        { MIGRATION_DATABASE_URL: w.pg.migratorUrl },
        { out: (line) => out.push(line), err: (line) => err.push(line) },
      );
      expect({ code, out, err }).toStrictEqual({
        code: 0,
        out: ['{"event":"masters_loaded","inserted":0,"updated":1,"unchanged":20}'],
        err: [],
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    // The same file again changes nothing.
    expect(await w.loadFile(m2)).toStrictEqual({ inserted: 0, updated: 0, unchanged: 21 });

    const stored = await w.central(async (client) => {
      const districts = await client.query<{ count: number }>(
        'select count(*)::int as count from district',
      );
      const ps = await client.query<{ name_bn: string; name_en: string }>(
        "select name_bn, name_en from police_station where code = 'TP211'",
      );
      return { districts: districts.rows[0]?.count, ps: ps.rows[0] };
    });
    expect(stored.districts).toBe(3);
    expect(stored.ps?.name_en).toBe(sqlName);
    expect(stored.ps?.name_bn).toBe(nfc);
    expect(stored.ps?.name_bn).toContain('ো');
    expect(stored.ps?.name_bn).not.toContain('ো');

    const res = await c.send('get', policeStationsOf('TD2'), { cookie: k1 });
    expect(res.status).toBe(200);
    const items = res.body as { code: string; nameEn: string; nameBn: string }[];
    expect(items.map((item) => item.code)).toEqual(['TP211']);
    expect(items[0]?.nameEn).toBe(sqlName);
    expect(Buffer.from(items[0]?.nameBn ?? '', 'utf8')).toStrictEqual(Buffer.from(nfc, 'utf8'));
  });
});
