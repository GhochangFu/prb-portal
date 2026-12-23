// R1-107 (lead decision L4): make a row inactive or active again in the console.
import type { DraftView } from '@prb/application';
import { readConfigVersion } from '@prb/drive-config/read';
import { describe, expect, it } from 'vitest';
import {
  EFR,
  areaVersions,
  changeEvents,
  noWrite,
  reader,
  refused,
  seedProfiles,
  useMasterWorld,
} from './master-data-world.js';
import { MASTERS } from './profile-world.js';
import { readDraft, start } from './submit-world.js';

const world = useMasterWorld();

describe('make a row of the master data inactive or active again', () => {
  it('TC-R1-107-28 a district is inactive, then active again; the rows below it stay active', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const { cookie } = await w.account('A1', { draft: false });
    const c = await w.capp();
    const candidateCodes = async (): Promise<string[]> => {
      const res = await c.send('get', `${MASTERS}/districts`, { cookie });
      expect(res.status, res.text).toBe(200);
      return (res.body as { code: string }[]).map((item) => item.code).sort();
    };
    expect(await candidateCodes()).toEqual(['TD1', 'TD2']);
    for (const active of [false, true]) {
      const row = await sa1.change('districts/TD2/active', { active });
      expect(row).toMatchObject({ code: 'TD2', nameEn: 'Nadia', active });
      expect(await candidateCodes()).toEqual(active ? ['TD1', 'TD2'] : ['TD1']);
      for (const path of ['subdivisions/TS21', 'police-stations/TP211']) {
        const detail = await sa1.detail(path);
        expect(detail.row.active, path).toBe(true);
        expect(detail.parentInactive, path).toBe(!active);
      }
      expect((await sa1.page('districts')).total).toBe(3);
    }
  });

  it('TC-R1-107-32 a recorded drive version stays valid', async () => {
    const w = world();
    await areaVersions(w);
    const { c1 } = await seedProfiles(w);
    const c = await w.capp();
    const started = await start(c, c1.cookie, EFR);
    expect(started.status, started.text).toBe(201);
    const hillArea = async (): Promise<unknown> => {
      const res = await readDraft(c, c1.cookie, EFR);
      expect(res.status, res.text).toBe(200);
      return (res.body as DraftView).values.hill_area;
    };
    const versions = async () => [
      await readConfigVersion(w.centralDb(), EFR, 1),
      await readConfigVersion(w.centralDb(), EFR, 2),
    ];
    const before = await versions();
    expect(before.map((read) => read.ok)).toEqual([true, true]);
    expect(await hillArea()).toBe(true);

    const sa1 = await reader(w, 'SA1');
    const row = await sa1.change('subdivisions/TS11/active', { active: false });
    expect(row.active).toBe(false);
    // The same content, the same hash, and both load.
    expect(await versions()).toEqual(before);
    expect(await hillArea()).toBe(true);
  });

  it('TC-R1-107-33 West Bengal stays active', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const version = await sa1.version('states/IN-WB');
    await noWrite(w, async () => {
      const res = await sa1.post('states/IN-WB/active', { active: false, version });
      refused(res, 409, 'master_wb_required');
    });
    expect((await sa1.change('states/IN-AS/active', { active: false })).active).toBe(false);
  });

  it('TC-R1-107-34 a commissionerate that a police station names stays active', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    await sa1.change('police-stations/TP112/active', { active: false });
    const version = await sa1.version('commissionerates/17');
    const close = () => sa1.post('commissionerates/17/active', { active: false, version });
    await noWrite(w, async () => {
      refused(await close(), 409, 'master_in_use');
    });
    await sa1.change('police-stations/TP111/unit', { commissionerate: null });
    // TP112 is inactive and also counts.
    await noWrite(w, async () => {
      refused(await close(), 409, 'master_in_use');
    });
    await sa1.change('police-stations/TP112/unit', { commissionerate: null });
    const res = await close();
    expect(res.status, res.text).toBe(200);
    expect((await sa1.detail('commissionerates/17')).row.active).toBe(false);
  });

  it('TC-R1-107-35 a repeated request, and the form of the body', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const version = await sa1.version('districts/TD2');
    const closed = await sa1.version('districts/TD9');
    expect((await sa1.post('districts/TD2/active', { active: false, version })).status).toBe(200);
    await noWrite(w, async () => {
      const again = await sa1.post('districts/TD2/active', { active: false, version });
      refused(again, 409, 'master_changed');
      const same = await sa1.post('districts/TD9/active', { active: false, version: closed });
      refused(same, 409, 'no_change');
      for (const active of ['false', 0, null, undefined]) {
        const res = await sa1.post('districts/TD9/active', { active, version: closed });
        refused(res, 400, 'bad_request');
      }
    });
    expect((await changeEvents(w)).map((row) => row.action)).toEqual(['master.set_active']);
  });
});
