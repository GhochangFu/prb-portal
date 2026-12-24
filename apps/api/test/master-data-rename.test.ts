// R1-107 (lead decisions L2, L3, L6): correct the names of a row in the console.
import { describe, expect, it } from 'vitest';
import {
  VERSION,
  changeEvents,
  masterTables,
  noWrite,
  reader,
  readerOf,
  refused,
  sa2,
  useMasterWorld,
  type HoldWorld,
} from './master-data-world.js';
import { MASTERS } from './profile-world.js';

const world = useMasterWorld();

type Json = Record<string, unknown>;

// The rows of the 5 tables by `<table>/<code>`.
async function rowsOf(w: HoldWorld): Promise<Map<string, Json>> {
  const rows = await masterTables(w);
  return new Map(
    rows.map((row) => [
      `${String(row.list)}/${String(row.code)}`,
      JSON.parse(String(row.row)) as Json,
    ]),
  );
}

describe('correct the names of a row of the master data', () => {
  it('TC-R1-107-23 only the 2 names and updated_at change', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const old = await sa1.version('districts/TD2');
    const before = await rowsOf(w);
    const names = { nameEn: 'Nadia District', nameBn: 'নদিয়া জেলা'.normalize('NFC') };
    const row = await sa1.change('districts/TD2/names', { ...names, reason: 'Spelling order 12' });
    expect(row).toMatchObject({ list: 'districts', code: 'TD2', active: true, ...names });
    expect(row.version).toMatch(VERSION);
    expect(row.version).not.toBe(old);
    expect(await sa1.version('districts/TD2')).toBe(row.version);

    const after = await rowsOf(w);
    const changed = after.get('district/TD2');
    expect(changed?.updated_at).not.toBe(before.get('district/TD2')?.updated_at);
    before.set('district/TD2', {
      ...before.get('district/TD2'),
      name_en: names.nameEn,
      name_bn: names.nameBn,
      updated_at: changed?.updated_at,
    });
    expect(after).toEqual(before);

    const { cookie } = await w.account('A1', { draft: false });
    const c = await w.capp();
    const list = await c.send('get', `${MASTERS}/districts`, { cookie });
    expect(list.body).toContainEqual({ code: 'TD2', ...names });
  });

  it('TC-R1-107-24 only the names are in the body, and the name rules', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const version = await sa1.version('subdivisions/TS11');
    const good = { nameEn: 'Asansol', nameBn: 'আসানসোল', version };
    const rename = (body: Json) => sa1.post('subdivisions/TS11/names', { ...good, ...body });
    await noWrite(w, async () => {
      for (const body of [
        { code: 'TS99' },
        { parent: 'TD2' },
        { active: false },
        { nameEn: 'Asansol\u0000' },
        { nameBn: '\u0000আসানসোল' },
        { nameEn: null },
        { nameBn: undefined },
        { nameEn: 'N'.repeat(401) },
      ]) {
        refused(await rename(body), 400, 'bad_request');
      }
      for (const nameBn of ['', 'ক'.repeat(101), '   ']) {
        refused(await rename({ nameBn }), 422, 'master_name_invalid');
      }
    });
    const res = await rename({ nameBn: 'ক'.repeat(100) });
    expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-107-25 a rename that changes nothing', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const { row } = await sa1.detail('districts/TD2');
    // U+09DF and its 2 parts have the same NFC text.
    const other = row.nameBn.includes('\u09df')
      ? row.nameBn.replaceAll('\u09df', '\u09af\u09bc')
      : row.nameBn.replaceAll('\u09af\u09bc', '\u09df');
    expect(other).not.toBe(row.nameBn);
    expect(other.normalize('NFC')).toBe(row.nameBn);
    await noWrite(w, async () => {
      for (const nameBn of [row.nameBn, other]) {
        const body = { nameEn: row.nameEn, nameBn, version: row.version };
        refused(await sa1.post('districts/TD2/names', body), 409, 'no_change');
      }
    });
  });

  it('TC-R1-107-26 a stale page does not overwrite a newer change', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const second = readerOf(await sa2(w));
    const v1 = await sa1.version('districts/TD2');
    expect(await second.version('districts/TD2')).toBe(v1);
    const first = { nameEn: 'Nadia A', nameBn: 'নদিয়া', version: v1 };
    expect((await sa1.post('districts/TD2/names', first)).status).toBe(200);
    await noWrite(w, async () => {
      const other = { ...first, nameEn: 'Nadia B' };
      refused(await second.post('districts/TD2/names', other), 409, 'master_changed');
      refused(await sa1.post('districts/TD2/names', first), 409, 'master_changed');
    });
    expect((await sa1.detail('districts/TD2')).row.nameEn).toBe('Nadia A');
    expect((await changeEvents(w)).map((row) => row.action)).toEqual(['master.rename']);
  });

  it('TC-R1-107-27 the version has microseconds', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const set = () =>
      w.pg.guardOff('prb_central', async (c) => {
        await c.query(
          "update public.district set updated_at = '2026-12-23 10:00:00.123456+00' where code = 'TD2'",
        );
      });
    const rename = (nameEn: string, version: string) =>
      sa1.post('districts/TD2/names', { nameEn, nameBn: 'নদিয়া', version });
    await set();
    const version = await sa1.version('districts/TD2');
    expect(version).toBe('2026-12-23T10:00:00.123456Z');
    expect((await rename('Nadia A', version)).status).toBe(200);

    await set();
    await noWrite(w, async () => {
      refused(await rename('Nadia B', '2026-12-23T10:00:00.123457Z'), 409, 'master_changed');
      for (const bad of ['x', '', `${version}\n`, '2026-12-23T10:00:00.123Z']) {
        refused(await rename('Nadia B', bad), 400, 'bad_request');
      }
    });
  });
});
