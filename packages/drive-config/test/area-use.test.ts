// R1-107 (planner decision P12): the recorded versions whose rules.profileAreas name a code.
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { loadMasters } from '@prb/profile';
import type { Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listVersionsOfArea } from '../src/read-entry.js';
import { publishForTest } from '../src/test-support/publish.js';
import { record, removeTrees, tree } from './support/record.js';
import type { JsonObject } from './support/trees.js';
import { startConfigWorld } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

const AREA = 't_area_2024';
const NUL = 't_nul_2024';

let world: ConfigWorld;
let app: Kysely<unknown>;

const row = (code: string, more: object = {}): object => ({
  code,
  nameEn: `Sample ${code}`,
  nameBn: `Sample ${code}`,
  active: true,
  ...more,
});

/** The exam 32 configuration with the yes_no field `hill_area`, the areas and the label. */
function edit(areas: JsonObject[] | null, label: string): (config: JsonObject) => void {
  return (config) => {
    const rules = config.rules as JsonObject;
    const form = rules.form as { sections: { id: string }[]; fields: unknown[] };
    form.fields.push({
      id: 'hill_area',
      section: form.sections[0]?.id ?? 'personal',
      type: 'yes_no',
      required: false,
      label: { en: label, bn: label },
    });
    if (areas !== null) rules.profileAreas = areas;
  };
}

const area = (districts: string[], subdivisions: string[]): JsonObject => ({
  field: 'hill_area',
  districts,
  subdivisions,
});

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  const migrator = openDatabase<unknown>(parseConnectionUrl(world.migratorUrl), 1);
  try {
    await loadMasters(migrator, {
      fileText: JSON.stringify({
        states: [row('IN-WB')],
        commissionerates: [],
        districts: [row('TD1'), row('TD2')],
        subdivisions: ['TS11', 'TS12'].map((code) => row(code, { districtCode: 'TD1' })),
        policeStations: [],
      }),
      reason: 'R1-107 test',
    });
  } finally {
    await migrator.destroy();
  }
  const versions: [string, number, (config: JsonObject) => void][] = [
    [AREA, 1, edit([area(['TD2'], ['TS11', 'TS12'])], 'Hill area')],
    [AREA, 2, edit([area([], ['TS11'])], 'Hill area')],
    [AREA, 3, edit(null, 'Hill area TS11')],
    // A label with U+0000: the text is a valid JSON text, but jsonb cannot hold it.
    [NUL, 1, edit([area([], ['TS12'])], 'Hill\u0000 area \\u0000 TS11')],
  ];
  const root = await tree(
    versions.map(([code, version, change]) => ({ code, version, edit: change })),
  );
  for (const [code, version] of versions) {
    const run = await record(world.migratorUrl, root, code, version);
    expect(run.err).toEqual([]);
    expect(run.code).toBe(0);
  }
  app = openDatabase<unknown>(parseConnectionUrl(world.appUrl), 2);
  await publishForTest(app, { driveCode: AREA, version: 1 });
}, 180_000);

afterAll(async () => {
  await app.destroy();
  await removeTrees();
  await world.stop();
});

describe('the drive versions that name an area code (prb_app)', () => {
  it('TC-R1-107-31 (store) only rules.profileAreas counts, not other text', async () => {
    const v1 = { driveCode: AREA, version: 1, state: 'published' };
    const v2 = { driveCode: AREA, version: 2, state: 'recorded' };
    expect(await listVersionsOfArea(app, 'subdivision', 'TS11')).toStrictEqual([v1, v2]);
    expect(await listVersionsOfArea(app, 'district', 'TD2')).toStrictEqual([v1]);
    expect(await listVersionsOfArea(app, 'district', 'TD1')).toStrictEqual([]);
    // The kind is part of the question: a subdivision code is not a district code.
    expect(await listVersionsOfArea(app, 'district', 'TS11')).toStrictEqual([]);
    expect(await listVersionsOfArea(app, 'subdivision', 'TD2')).toStrictEqual([]);
  });

  it('TC-R1-107-31 (store, U+0000) a version whose label has U+0000 does not stop the read', async () => {
    expect(await listVersionsOfArea(app, 'subdivision', 'TS12')).toStrictEqual([
      { driveCode: AREA, version: 1, state: 'published' },
      { driveCode: NUL, version: 1, state: 'recorded' },
    ]);
  });
});
