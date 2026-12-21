// R1-87: the final submit of a drive whose Bengali rule does not apply to a hill subdivision of
// the permanent address of the profile.
import type { DraftView } from '@prb/application';
import { describe, expect, it } from 'vitest';
import {
  ADDR_HILL,
  ADDR_PLAIN,
  EFR,
  areaCand,
  efrBody,
  efrDrive,
  fillEfr,
  moveAddress,
  seedAreaMasters,
} from './area-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  T1,
  applicationOf,
  digestOf,
  driveEvents,
  readDraft,
  saveSection,
  setClock,
  submit,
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

function extraOf(row: Record<string, unknown> | undefined): Record<string, unknown> {
  return row?.extra_fields as Record<string, unknown>;
}

describe('R1-87 the final submit reads the area value of the profile', () => {
  it('TC-R1-87-57 a hill subdivision submits without Bengali', async () => {
    const w = await setup();
    const c = await w.c();
    const hill = await areaCand(w, c, ADDR_HILL);
    const { version } = await fillEfr(c, hill, false);
    const res = await submit(c, hill.cookie, EFR, await efrBody(c, hill.cookie, version));
    expect(res.status, res.text).toBe(200);
    const row = await applicationOf(w, EFR, hill.id);
    expect(extraOf(row)).toMatchObject({ hill_area: true, bengali: false });
    expect(await driveEvents(w, EFR, 'application.submitted')).toHaveLength(1);
  });

  it('TC-R1-87-58 a plain subdivision without Bengali is not eligible', async () => {
    const w = await setup();
    const c = await w.c();
    const plain = await areaCand(w, c, ADDR_PLAIN);
    const { version } = await fillEfr(c, plain, false);
    const res = await submit(c, plain.cookie, EFR, await efrBody(c, plain.cookie, version));
    expect(res.status, res.text).toBe(409);
    expect(res.body).toStrictEqual({
      error: 'not_eligible',
      rules: ['bengali_required'],
      requestId: res.headers['x-request-id'],
    });
    expect(await applicationOf(w, EFR, plain.id)).toBeUndefined();
    expect(await driveEvents(w, EFR, 'application.submitted')).toEqual([]);
  });

  it('TC-R1-87-59 a move to a plain subdivision before the submit', async () => {
    const w = await setup();
    const c = await w.c();
    const hill = await areaCand(w, c, ADDR_HILL);
    const { version } = await fillEfr(c, hill, false);
    const d1 = await digestOf(c, hill.cookie, EFR);
    const body = await efrBody(c, hill.cookie, version);
    const moved = await moveAddress(w, hill, ADDR_PLAIN);
    expect(moved.status, moved.text).toBe(200);
    const view = await readDraft(c, hill.cookie, EFR);
    expect((view.body as DraftView).values.hill_area).toBe(false);
    const old = await submit(c, hill.cookie, EFR, { ...body, checklistDigest: d1 });
    expect(old.status, old.text).toBe(409);
    expect((old.body as { error: string }).error).toBe('profile_changed');
    // The stored area value differs from the profile value: the section personal is incomplete
    // until the candidate saves it again (the rule of R1-14 for each profile field).
    const fresh = await submit(c, hill.cookie, EFR, body);
    expect(fresh.status, fresh.text).toBe(409);
    expect(fresh.body).toStrictEqual({
      error: 'section_incomplete',
      sections: ['personal'],
      requestId: fresh.headers['x-request-id'],
    });
    const saved = await saveSection(c, hill.cookie, EFR, 'personal', version, { bengali: false });
    expect(saved.status, saved.text).toBe(200);
    const newVersion = (saved.body as { version: number }).version;
    const last = await submit(c, hill.cookie, EFR, { ...body, version: newVersion });
    expect(last.status, last.text).toBe(409);
    expect(last.body).toStrictEqual({
      error: 'not_eligible',
      rules: ['bengali_required'],
      requestId: last.headers['x-request-id'],
    });
  });
});
