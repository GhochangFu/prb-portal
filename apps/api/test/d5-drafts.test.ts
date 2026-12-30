// R1-61 rule D5 (revamp §5): an old profile (no marital status, no marks and no grade) still sees
// the drives, starts a draft and fills it. Only the final submit refuses (d5-submit.test.ts). The
// start rule of today (REQUIRED_SECTIONS) stays.
import type { DraftView } from '@prb/application';
import type { ProfileInput } from '@prb/eligibility';
import { describe, expect, it } from 'vitest';
import { newDraftFactsOf } from '../src/application/application-draft.service.js';
import { itemOf, list } from './drive-list-world.js';
import {
  DBW,
  completeDraft,
  legacyAccount,
  profileView,
  type SubmitWorld,
} from './legacy-fields-world.js';
import {
  T1,
  driveRows,
  readDraft,
  removeAddress,
  setClock,
  start,
  useSubmitWorld,
} from './submit-world.js';
import type { ApiApp } from './account-world.js';

const world = useSubmitWorld();

async function setup(): Promise<{ w: SubmitWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

describe('R1-61 D5: drafts with an old profile', () => {
  it('TC-R1-61-53 drive list with an old profile', async () => {
    const { w, c } = await setup();
    const old = await legacyAccount(w, c, 'old');
    const full = await legacyAccount(w, c, {});
    const oldItem = itemOf(await list(c, old.cookie), DBW);
    const fullItem = itemOf(await list(c, full.cookie), DBW);
    expect(oldItem.eligibility.overall).toBe(fullItem.eligibility.overall);
    expect(oldItem.eligibility.overall).not.toBe('profile_incomplete');
    expect(oldItem.eligibility.missingSections).toStrictEqual([]);
  });

  it('TC-R1-61-54 start and fill a draft with an old profile', async () => {
    const { w, c } = await setup();
    const old = await legacyAccount(w, c, 'old');
    // completeDraft checks start 201, each save 200, the uploads and the 2 declarations 200.
    const done = await completeDraft(old);
    const read = await readDraft(c, old.cookie, DBW);
    expect(read.status, read.text).toBe(200);
    expect(read.text).not.toContain('profile_incomplete');
    const view = read.body as DraftView;
    expect(view.version).toBe(done.version);
    expect(view.sections.map((section) => section.state)).toStrictEqual([
      'complete',
      'complete',
      'complete',
    ]);
  });

  it('TC-R1-61-60 the start rule of today stays', async () => {
    const { w, c } = await setup();
    const pa = await legacyAccount(w, c, {});
    await removeAddress(w, pa.id);
    const item = itemOf(await list(c, pa.cookie), DBW);
    expect(item.eligibility.overall).toBe('profile_incomplete');
    expect(item.eligibility.missingSections).toContain('address');
    const res = await start(c, pa.cookie, DBW);
    expect(res.status, res.text).toBe(409);
    expect((res.body as { error: string }).error).toBe('profile_incomplete');
    expect((res.body as { missingSections: string[] }).missingSections).toContain('address');
    expect(await driveRows(w, DBW, 'application_draft')).toHaveLength(0);
  });

  it('TC-R1-61-34 newDraftFactsOf of the OLD input does not throw', async () => {
    const { w, c } = await setup();
    const old = await legacyAccount(w, c, 'old');
    const view = (await profileView(w, old.cookie)) as unknown as {
      personal: { dateOfBirth: string; gender: string; category: string };
      address: { permanent: { state: { code: string } } };
      completeSections: ProfileInput['completeSections'];
      pendingSections: ProfileInput['pendingSections'];
    };
    // R1-153: the marks are optional, so the old education is not pending.
    expect(view.pendingSections).toStrictEqual(['personal']);
    const input: ProfileInput = {
      dateOfBirth: view.personal.dateOfBirth,
      gender: view.personal.gender,
      category: view.personal.category,
      permanentStateCode: view.address.permanent.state.code,
      permanentDistrictCode: null,
      permanentSubdivisionCode: null,
      completeSections: view.completeSections,
      pendingSections: view.pendingSections,
    };
    expect(newDraftFactsOf(input)).toStrictEqual({
      dateOfBirth: '2003-08-14',
      gender: 'female',
      category: 'OBC',
      permanentStateCode: 'IN-WB',
      permanentDistrictCode: null,
      permanentSubdivisionCode: null,
    });
  });
});
