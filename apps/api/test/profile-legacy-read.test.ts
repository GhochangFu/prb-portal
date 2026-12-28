// The read of an old profile and the saves of the other sections (R1-61, Task 4): TC-R1-61-36 and
// TC-R1-61-45.
import { describe, expect, it } from 'vitest';
import { AA1, LANG1, useProfileWorld } from './profile-world.js';
import { ADDRC, seedOld, startAccount } from './legacy-fields-world.js';

const world = useProfileWorld();

describe('an old profile through the API', () => {
  it('TC-R1-61-36 the read of an old profile has the new keys and the pending sections', async () => {
    const w = world();
    const { id, cookie } = await startAccount(w);
    await seedOld(w, id);

    const res = await w.getProfile(cookie);
    expect(res.status).toBe(200);
    const body = res.body as {
      personal: Record<string, unknown>;
      education: Record<string, unknown>[];
      completeSections: string[];
      pendingSections: string[];
    };
    expect(JSON.stringify(Object.keys(body.personal))).toBe(
      JSON.stringify([
        'name',
        'dateOfBirth',
        'fatherName',
        'motherName',
        'gender',
        'category',
        'maritalStatus',
        'husbandName',
        'religion',
        'religionOther',
        'community',
        'obcCommunity',
      ]),
    );
    expect(body.personal).toMatchObject({
      maritalStatus: null,
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
    });
    expect(body.education).toHaveLength(2);
    for (const item of body.education) expect(item).toMatchObject({ marks: null, grade: null });
    expect(body.completeSections).toStrictEqual([
      'personal',
      'contact',
      'address',
      'education',
      'languages',
    ]);
    expect(body.pendingSections).toEqual(['personal', 'education']);
  });

  it('TC-R1-61-45 an old profile still saves the other sections', async () => {
    const w = world();
    const { id, cookie } = await startAccount(w);
    await seedOld(w, id);

    const address = await w.put('address', cookie, {
      version: 5,
      ...ADDRC('IN-WB'),
      permanent: { ...ADDRC('IN-WB').permanent, postOffice: 'Ushagram Bazar' },
    });
    expect(address.status).toBe(200);
    expect((address.body as { version: number }).version).toBe(6);
    const languages = await w.put('languages', cookie, { version: 6, items: LANG1 });
    expect(languages.status).toBe(200);
    expect((languages.body as { version: number }).version).toBe(7);
    const aadhaar = await w.put('aadhaar', cookie, { version: 7, aadhaar: AA1 });
    expect(aadhaar.status).toBe(200);
    const view = aadhaar.body as { version: number; pendingSections: string[] };
    expect(view.version).toBe(8);
    expect(view.pendingSections).toEqual(['personal', 'education']);

    const row = await w.profileRow(id);
    expect(row?.marital_status).toBeNull();
    expect(JSON.stringify(row?.education)).not.toContain('marks');
    expect(
      (await w.auditEvents())
        .map((event) => String(event.action))
        .filter((action) => action.startsWith('profile.')),
    ).toStrictEqual(['profile.address_update', 'profile.languages_update', 'profile.aadhaar_set']);
  });
});
