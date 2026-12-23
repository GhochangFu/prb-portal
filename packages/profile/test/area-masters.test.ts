// R1-87 planner decision P4: the read of the district and subdivision masters for the drive rules
// (the codes of `rules.profileAreas` and the names of a rule text), on a real PostgreSQL server.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { listAreaMasters } from '../src/index.js';
import { startMastersWorld, type MasterFile, type MastersWorld } from './masters-world.js';

let w: MastersWorld;

beforeAll(async () => {
  w = await startMastersWorld();
});

afterAll(async () => {
  await w.stop();
});

beforeEach(async () => {
  await w.seed();
});

/** The codes of a list of the file, in the order of UTF-16 code units. */
function codesOf(rows: MasterFile['districts']): string[] {
  return rows.map((row) => row.code).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

describe('R1-87 P4 listAreaMasters', () => {
  it('R1-87 P4 listAreaMasters gives each district and each subdivision with the 2 names', async () => {
    const file = w.m0();
    const masters = await listAreaMasters(w.migratorDb);
    expect(masters.districts.map((item) => item.code)).toStrictEqual(codesOf(file.districts));
    expect(masters.subdivisions.map((item) => item.code)).toStrictEqual(codesOf(file.subdivisions));
    for (const item of [...masters.districts, ...masters.subdivisions]) {
      expect(Object.keys(item).sort()).toStrictEqual(['code', 'nameBn', 'nameEn']);
    }
    const first = file.subdivisions[0];
    if (first === undefined) throw new Error('M0 has no subdivision');
    expect(masters.subdivisions.find((item) => item.code === first.code)).toStrictEqual({
      code: first.code,
      nameEn: first.nameEn,
      nameBn: first.nameBn,
    });
  });

  it('R1-87 P4 a row that is not active is in the list', async () => {
    const file = w.m0();
    const row = file.subdivisions[0];
    if (row === undefined) throw new Error('M0 has no subdivision');
    row.active = false;
    const result = await w.load(file, 'R1-87 test');
    expect(result.code).toBe(0);
    const masters = await listAreaMasters(w.migratorDb);
    expect(masters.subdivisions.map((item) => item.code)).toContain(row.code);
  });

  it('R1-87 P4 the login prb_app can read the lists', async () => {
    const asAdmin = await listAreaMasters(w.appDb);
    const asMigrator = await listAreaMasters(w.migratorDb);
    expect(asAdmin).toStrictEqual(asMigrator);
    expect(asAdmin.districts.length).toBeGreaterThan(0);
  });

  it('R1-87 P4 the read writes no row', async () => {
    const before = await w.counts();
    await listAreaMasters(w.appDb);
    expect(await w.counts()).toStrictEqual(before);
  });
});
