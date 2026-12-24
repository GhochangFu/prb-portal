// R1-107: a change of the master data leaves a saved address and a submitted application as they
// are; the next change of the address needs an active area.
import type { DraftView } from '@prb/application';
import { describe, expect, it } from 'vitest';
import {
  reader,
  seedProfiles,
  useMasterWorld,
  type HoldWorld,
  type Row,
} from './master-data-world.js';
import { ADDR1, expectFieldErrors } from './profile-world.js';
import { readDraft, saveSection, versionOf } from './submit-world.js';
import { Z0 } from './hold-world.js';

const world = useMasterWorld();

const NEW_NAMES = { nameEn: 'Asansol Uttar', nameBn: 'আসানসোল উত্তর' };
const OLD_NAME = 'Asansol (North)';

interface View {
  version: number;
  completeSections: string[];
  address: {
    permanent: { policeStation: { code: string; nameEn: string; nameBn: string } };
  };
}

async function viewOf(w: HoldWorld, cookie: string): Promise<View> {
  const res = await w.getProfile(cookie);
  expect(res.status, res.text).toBe(200);
  return res.body as View;
}

// The rows of candidate_profile, as the superuser.
function profileRows(w: HoldWorld): Promise<Row[]> {
  return w.central(
    async (c) =>
      (
        await c.query<Row>(
          'select to_jsonb(p)::text as row from candidate_profile p order by account_id',
        )
      ).rows,
  );
}

describe('a saved address after a change of the master data', () => {
  it('TC-R1-107-49 the rows of the profiles stay as they are', async () => {
    const w = world();
    const { c1 } = await seedProfiles(w);
    const sa1 = await reader(w, 'SA1');
    const rows = await profileRows(w);
    const changes = (await w.auditChanges('candidate_profile')).length;
    expect(rows).toHaveLength(4);
    expect((await viewOf(w, c1.cookie)).completeSections).toContain('address');

    await sa1.change('police-stations/TP111/names', NEW_NAMES);
    await sa1.change('police-stations/TP111/active', { active: false });
    expect(await profileRows(w)).toEqual(rows);
    expect(await w.auditChanges('candidate_profile')).toHaveLength(changes);
    const view = await viewOf(w, c1.cookie);
    expect(view.address.permanent.policeStation).toMatchObject({ code: 'TP111', ...NEW_NAMES });
    expect(view.completeSections).not.toContain('address');
  });

  it('TC-R1-107-50 the next change of the address and the submit need an active area', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const a1 = await w.account('A1');
    const c = await w.capp();
    await sa1.change('police-stations/TP111/active', { active: false });

    const draft = await saveSection(c, a1.cookie, Z0, 'personal', a1.version, {});
    expect(draft.status, draft.text).toBe(200);
    a1.version = (draft.body as { version: number }).version;
    const refusedSubmit = await w.s(a1);
    expect(refusedSubmit.status, refusedSubmit.text).toBe(409);
    expect((refusedSubmit.body as { error: string }).error).toBe('profile_incomplete');

    const cookie = await w.login(c, a1.mobile, a1.password);
    const save = async (code: string) =>
      w.put('address', cookie, {
        version: (await viewOf(w, cookie)).version,
        permanent: { ...ADDR1, policeStationCode: code },
        confirmPermanentStateCode: ADDR1.stateCode,
        communicationSameAsPermanent: true,
        communication: null,
      });
    expectFieldErrors(await save('TP111'), [
      { path: 'permanent.policeStationCode', code: 'master_inactive' },
    ]);
    const saved = await save('TP121');
    expect(saved.status, saved.text).toBe(200);
    a1.version = await versionOf(c, cookie, Z0);
    const last = await w.s(a1);
    expect(last.text).not.toContain('profile_incomplete');
    expect(last.status, last.text).toBe(200);
  });

  it('TC-R1-107-51 a submitted application keeps the old names and its state', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const a1 = await w.account('A1');
    const sent = await w.s(a1);
    expect(sent.status, sent.text).toBe(200);
    const c = await w.capp();
    const cookie = await w.login(c, a1.mobile, a1.password);
    const submitted = async (): Promise<DraftView> => {
      const res = await readDraft(c, cookie, Z0);
      expect(res.status, res.text).toBe(200);
      return res.body as DraftView;
    };
    const row = await w.app(a1);
    const view = await submitted();
    expect(row?.state).toBe('submitted');
    expect(JSON.stringify(row?.profile_snapshot)).toContain(OLD_NAME);
    expect(JSON.stringify(view)).toContain(OLD_NAME);

    const same = async (complete: boolean): Promise<void> => {
      expect(await w.app(a1)).toEqual(row);
      expect(await submitted()).toEqual(view);
      expect((await viewOf(w, cookie)).completeSections.includes('address')).toBe(complete);
    };
    await sa1.change('police-stations/TP111/names', NEW_NAMES);
    await same(true);
    await sa1.change('subdivisions/TS11/active', { active: false });
    await same(false);
    // The address is complete again with no action of the candidate.
    await sa1.change('subdivisions/TS11/active', { active: true });
    await same(true);
  });
});
