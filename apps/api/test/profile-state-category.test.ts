// R1-93 (owner decision 2026-12-21, point 3): a candidate whose permanent address is outside West
// Bengal is always UR. PUT /candidate/v1/profile/personal refuses another category for such an
// address (422 profile_invalid, category other_state_ur_only). PUT /candidate/v1/profile/address
// with another state sets the category UR in the same save, and clears the community Rajbansi
// (only SC permits it); the audit event of the address has the 2 changed values.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { P1 } from './account-world.js';
import {
  ADDR1,
  ADDR3,
  PERS1,
  expectFieldErrors,
  expectNoChange,
  useProfileWorld,
  type ProfileWorld,
} from './profile-world.js';

const world = useProfileWorld();

const ADDRESS_ACTION = 'profile.address_update';

interface Started {
  id: string;
  cookie: string;
}

async function start(w: ProfileWorld, personal: Record<string, unknown>): Promise<Started> {
  const account = await w.seedA1();
  const c = await w.c();
  const cookie = await w.login(c, '9876500001', P1);
  const res = await w.put('personal', cookie, { version: 0, ...PERS1, ...personal });
  expect(res.status).toBe(200);
  return { id: account.id, cookie };
}

function addressBody(version: number, permanent: { stateCode: string }): Record<string, unknown> {
  return {
    version,
    permanent,
    confirmPermanentStateCode: permanent.stateCode,
    communicationSameAsPermanent: true,
    communication: null,
  };
}

function personalOf(res: request.Response): { category: string | null; community: string | null } {
  return (res.body as { personal: { category: string | null; community: string | null } }).personal;
}

describe('R1-93 the category of an address in another state', () => {
  it('TC-R1-93-20 the personal details with a category that is not UR and an address in another state are refused', async () => {
    const w = world();
    const { id, cookie } = await start(w, { category: 'UR' });
    const saved = await w.put('address', cookie, addressBody(1, ADDR3));
    expect(saved.status).toBe(200);
    for (const category of ['SC', 'ST', 'OBC', 'EWS']) {
      await expectNoChange(w, id, async () => {
        expectFieldErrors(await w.put('personal', cookie, { version: 2, ...PERS1, category }), [
          { path: 'category', code: 'other_state_ur_only' },
        ]);
      });
    }
    const ur = await w.put('personal', cookie, {
      version: 2,
      ...PERS1,
      category: 'UR',
      fatherName: 'SUBRATA KUMAR MONDAL',
    });
    expect(ur.status).toBe(200);
    expect(personalOf(ur).category).toBe('UR');
  });

  it('TC-R1-93-21 an address in another state sets the category UR and clears Rajbansi in the same save', async () => {
    const w = world();
    const { id, cookie } = await start(w, { category: 'SC', community: 'rajbansi' });
    const res = await w.put('address', cookie, addressBody(1, ADDR3));
    expect(res.status).toBe(200);
    expect((res.body as { version: number }).version).toBe(2);
    expect(personalOf(res)).toMatchObject({ category: 'UR', community: null });
    const row = await w.profileRow(id);
    expect(row?.category).toBe('UR');
    expect(row?.community).toBeNull();
    expect(row?.perm_state_code).toBe('IN-AS');

    const events = await w.auditEvents(ADDRESS_ACTION);
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expect(event.old_value).toMatchObject({ category: 'SC', community: 'rajbansi' });
    expect(event.new_value).toMatchObject({ category: 'UR', community: null });
  });

  it('TC-R1-93-22 another community stays; the same address again writes nothing', async () => {
    const w = world();
    const { id, cookie } = await start(w, { category: 'OBC', community: 'gorkha' });
    const res = await w.put('address', cookie, addressBody(1, ADDR3));
    expect(res.status).toBe(200);
    expect(personalOf(res)).toMatchObject({ category: 'UR', community: 'gorkha' });
    await expectNoChange(w, id, async () => {
      const again = await w.put('address', cookie, addressBody(2, ADDR3));
      expect(again.status).toBe(200);
    });
  });

  it('TC-R1-93-23 an address in West Bengal keeps the category', async () => {
    const w = world();
    const { id, cookie } = await start(w, { category: 'SC', community: 'rajbansi' });
    const res = await w.put('address', cookie, addressBody(1, ADDR1));
    expect(res.status).toBe(200);
    expect(personalOf(res)).toMatchObject({ category: 'SC', community: 'rajbansi' });
    expect((await w.profileRow(id))?.category).toBe('SC');
    const events = await w.auditEvents(ADDRESS_ACTION);
    expect(events).toHaveLength(1);
    expect(Object.keys(events[0]?.new_value as object)).not.toContain('category');
  });
});
