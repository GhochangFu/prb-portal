// R1-87: the drive list and the draft of a drive whose rules read the permanent subdivision of the
// profile (the area field hill_area of the fixture efr_test, here the drive t_efr_2024).
import type { DraftView } from '@prb/application';
import { describe, expect, it } from 'vitest';
import {
  ADDR_HILL,
  ADDR_OTHER,
  ADDR_PLAIN,
  EFR,
  areaCand,
  efrDrive,
  efrEdit,
  moveAddress,
  seedAreaMasters,
} from './area-world.js';
import { expectInvalid, testDrive } from './draft-world.js';
import { itemOf, list, ruleOf } from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  T1,
  draftRow,
  driveEvents,
  saveSection,
  setClock,
  start,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();

async function setup(): Promise<ProfileWorld> {
  const w = world();
  setClock(w, T1);
  await seedAreaMasters(w);
  await efrDrive(w);
  return w;
}

const FROM_PROFILE = ['birth_date', 'gender', 'category', 'domicile_state', 'hill_area'];

describe('R1-87 the drive list and the draft read the permanent subdivision', () => {
  it('TC-R1-87-51 a hill subdivision: eligible, no Bengali rule, the start is open', async () => {
    const w = await setup();
    const c = await w.c();
    const hill = await areaCand(w, c, ADDR_HILL);
    const res = await list(c, hill.cookie);
    expect(res.status, res.text).toBe(200);
    const item = itemOf(res, EFR);
    expect(item.eligibility.overall).toBe('eligible');
    expect(item.eligibility.rules.map((rule) => rule.ruleId)).not.toContain('bengali_required');
    expect(item.canStart).toBe(true);
    expect(item.fee).toStrictEqual({ onlinePaise: 0 });
  });

  it('TC-R1-87-53 no permanent address: profile_incomplete, as a drive without areas', async () => {
    const w = await setup();
    const plain = 't_efr0_2024';
    await testDrive(
      w,
      plain,
      efrEdit((config) => {
        const rules = config.rules as Record<string, unknown>;
        delete rules.profileAreas;
        (rules.eligibility as { rules: unknown[] }).rules = [];
      }),
    );
    const c = await w.c();
    const none = await areaCand(w, c, null);
    const res = await list(c, none.cookie);
    expect(res.status, res.text).toBe(200);
    const item = itemOf(res, EFR);
    expect(item.eligibility.overall).toBe('profile_incomplete');
    expect(item.eligibility.missingSections).toContain('address');
    expect(item.eligibility.rules).toStrictEqual([]);
    expect(item.canStart).toBe(false);
    const withoutNames = (entry: object): Record<string, unknown> =>
      Object.fromEntries(
        Object.entries(entry).filter(([key]) => !['driveCode', 'version', 'names'].includes(key)),
      );
    expect(withoutNames(item)).toStrictEqual(withoutNames(itemOf(res, plain)));
  });

  it('TC-R1-87-54 another state: the Bengali rule depends on the form', async () => {
    const w = await setup();
    const c = await w.c();
    const other = await areaCand(w, c, ADDR_OTHER);
    const item = itemOf(await list(c, other.cookie), EFR);
    const rule = ruleOf(item, 'bengali_required');
    expect(rule.outcome).toBe('unknown');
    expect(rule.reason).toBe('depends_on_form');
    expect(item.canStart).toBe(true);
  });

  it('TC-R1-87-55 the draft has the area value from the profile, read-only', async () => {
    const w = await setup();
    const c = await w.c();
    const hill = await areaCand(w, c, ADDR_HILL);
    const res = await start(c, hill.cookie, EFR);
    expect(res.status, res.text).toBe(201);
    const view = res.body as DraftView;
    expect(view.values.hill_area).toBe(true);
    expect(view.fromProfile).toStrictEqual(FROM_PROFILE);
    const events = await driveEvents(w, EFR, 'application.draft_started');
    expect(events).toHaveLength(1);
    const value = events[0]?.new_value as { values: Record<string, unknown> };
    expect(value.values.hill_area).toBe(true);
    const text = JSON.stringify(value);
    expect(text).not.toContain('"55"');
    expect(text).not.toContain('"8"');
    expect(text).not.toMatch(/"(district|subdivision)[^"]*":/i);
  });

  it('TC-R1-87-56 a body value of the area field is refused with from_profile', async () => {
    const w = await setup();
    const c = await w.c();
    const hill = await areaCand(w, c, ADDR_HILL);
    expect((await start(c, hill.cookie, EFR)).status).toBe(201);
    const before = await draftRow(w, EFR, hill.id);
    // The required field bengali has a value, so the area field gives the only issue.
    const res = await saveSection(c, hill.cookie, EFR, 'personal', 1, {
      bengali: true,
      hill_area: false,
    });
    expectInvalid(res, [{ fieldId: 'hill_area', code: 'from_profile' }]);
    expect(await draftRow(w, EFR, hill.id)).toStrictEqual(before);
    expect(await driveEvents(w, EFR, 'application.draft_saved')).toEqual([]);
  });

  it('TC-R1-87-63 a draft takes the new area value after a profile change', async () => {
    const w = await setup();
    const c = await w.c();
    const plain = await areaCand(w, c, ADDR_PLAIN);
    const first = await start(c, plain.cookie, EFR);
    expect(first.status, first.text).toBe(201);
    expect((first.body as DraftView).values.hill_area).toBe(false);
    const moved = await moveAddress(w, plain, ADDR_HILL);
    expect(moved.status, moved.text).toBe(200);
    const again = await start(c, plain.cookie, EFR);
    expect(again.status, again.text).toBe(200);
    expect((again.body as DraftView).values.hill_area).toBe(true);
    expect(await driveEvents(w, EFR, 'application.draft_started')).toHaveLength(1);
  });
});
