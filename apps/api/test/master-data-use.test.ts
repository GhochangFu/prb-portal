// R1-107: the use of a row (the profiles, the rows below it, the drive versions) and the audit
// events of the reads.
import { describe, expect, it } from 'vitest';
import { PERS1, ADDR1, ADDR2, ADDR3 } from './profile-world.js';
import {
  EFR,
  areaVersions,
  masterEvents,
  reader,
  refused,
  seedProfiles,
  useMasterWorld,
} from './master-data-world.js';

const world = useMasterWorld();

describe('the use of a row of the master data', () => {
  it('TC-R1-107-29 the number of profiles, with no candidate data', async () => {
    const w = world();
    const profiles = await seedProfiles(w);
    const pa1 = await reader(w);
    const answers: string[] = [];
    for (const [path, count, residents] of [
      ['states/IN-WB', 3, 2],
      ['states/IN-AS', 1, 1],
      ['states/IN-DL', 1, 1],
      ['districts/TD1', 2, null],
      ['subdivisions/TS11', 2, null],
      ['police-stations/TP111', 2, null],
      ['police-stations/TP112', 1, null],
      ['police-stations/TP211', 1, null],
      ['police-stations/TP121', 0, null],
      ['commissionerates/17', null, null],
    ] as const) {
      const detail = await pa1.detail(path);
      expect(detail.use.profiles, path).toBe(count);
      expect(detail.use.residents, path).toBe(residents);
      answers.push(JSON.stringify(detail));
    }
    const events = await masterEvents(w);
    expect(events).toHaveLength(10);
    const text = [...answers, JSON.stringify(events), pa1.m.logs.text].join('\n');
    for (const secret of [
      ...Object.values(profiles).flatMap((c) => [c.id, c.mobile, c.email]),
      'ANANYA MONDAL',
      PERS1.fatherName,
      PERS1.motherName,
      ...[ADDR1, ADDR2, ADDR3].flatMap((address) => [
        address.line,
        address.pinCode,
        address.railwayStation,
      ]),
    ]) {
      expect(text, secret).not.toContain(secret);
    }
  });

  it('TC-R1-107-30 the rows below a row', async () => {
    const pa1 = await reader(world());
    const use = async (path: string): Promise<unknown[]> => {
      const detail = await pa1.detail(path);
      return [detail.use.subdivisions, detail.use.policeStations];
    };
    expect(await use('districts/TD1')).toEqual([
      { total: 3, active: 2 },
      { total: 5, active: 4 },
    ]);
    expect(await use('subdivisions/TS11')).toEqual([null, { total: 3, active: 2 }]);
    expect(await use('police-stations/TP111')).toEqual([null, null]);
    expect(await use('states/IN-AS')).toEqual([null, null]);
    expect(await use('commissionerates/17')).toEqual([null, { total: 2, active: 2 }]);
    expect(await use('commissionerates/19')).toEqual([null, { total: 0, active: 0 }]);

    // The form of the answer, the inactive parent and the hint for "make inactive".
    const old = await pa1.detail('police-stations/TP911');
    expect(Object.keys(old).sort()).toEqual(['inactiveBlock', 'parentInactive', 'row', 'use']);
    expect(Object.keys(old.use).sort()).toEqual([
      'driveVersions',
      'policeStations',
      'profiles',
      'residents',
      'subdivisions',
    ]);
    expect(old.row).toMatchObject({ list: 'police-stations', code: 'TP911', active: true });
    expect([old.parentInactive, old.inactiveBlock]).toEqual([true, null]);
    expect((await pa1.detail('states/IN-WB')).inactiveBlock).toBe('master_wb_required');
    expect((await pa1.detail('commissionerates/17')).inactiveBlock).toBe('master_in_use');
  });

  it('TC-R1-107-30 (not found) a code that is not there gives 404 and no audit row', async () => {
    const w = world();
    const pa1 = await reader(w);
    for (const path of [
      'districts/ZZ9',
      'districts/td1',
      'districts/TD1%00',
      'states/TD1',
      'candidate_profile',
      'candidate_profile/TD1',
    ]) {
      refused(await pa1.get(path), 404, 'master_not_found');
    }
    expect(await masterEvents(w)).toEqual([]);
  });

  it('TC-R1-107-31 the drive versions whose rules name the code', async () => {
    const w = world();
    await areaVersions(w);
    const pa1 = await reader(w);
    const versions = async (path: string) => (await pa1.detail(path)).use.driveVersions;
    const v1 = { driveCode: EFR, version: 1, state: 'published' };
    const v2 = { driveCode: EFR, version: 2, state: 'recorded' };
    expect(await versions('subdivisions/TS11')).toStrictEqual([v1, v2]);
    expect(await versions('subdivisions/TS12')).toStrictEqual([v1]);
    expect(await versions('districts/TD2')).toStrictEqual([v1]);
    expect(await versions('districts/TD1')).toStrictEqual([]);
    for (const path of ['police-stations/TP111', 'states/IN-WB', 'commissionerates/17']) {
      expect(await versions(path), path).toBeNull();
    }
  });

  it('TC-R1-107-43 each read writes 1 audit event, and a refused call writes none', async () => {
    const w = world();
    const pa1 = await reader(w);
    await pa1.page('districts', { q: 'nadia' });
    await pa1.detail('districts/TD2');
    expect((await pa1.get('export')).status).toBe(200);
    refused(await pa1.get('districts', { limit: '0' }), 400, 'bad_request');
    refused(await pa1.get('districts', { parent: 'TD1' }), 400, 'bad_request');

    const events = await masterEvents(w);
    expect(events.map((row) => row.action)).toEqual([
      'master.list_read',
      'master.read',
      'master.export',
    ]);
    for (const event of events) {
      expect(event).toMatchObject({
        actor_id: pa1.seeded.account.id,
        actor_role: 'prb_admin',
        object_type: 'master',
      });
    }
    expect(events[0]).toMatchObject({ object_id: null });
    expect(events[0]?.new_value).toStrictEqual({
      list: 'districts',
      filter: { q: 'nadia' },
      limit: 50,
      returned: 1,
      total: 1,
    });
    expect(events[1]).toMatchObject({ object_id: 'districts/TD2' });
    expect(events[2]).toMatchObject({ object_id: null });
    expect(events[2]?.new_value).toStrictEqual({
      rows: {
        states: 4,
        commissionerates: 2,
        districts: 3,
        subdivisions: 5,
        policeStations: 7,
      },
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown,
    });
  });
});
