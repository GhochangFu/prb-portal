// R1-61 P13 and P12 in the draft view of the API: a draft on W2 (version 2) has the declaration set
// constable2024_v2 with item d chosen by the field criminal_case; a draft on version 1 keeps the
// set constable2024. The view has the profile snapshot (no Aadhaar).
import type { DraftView } from '@prb/application';
import { describe, expect, it } from 'vitest';
import { DBW, completeDraft, legacyAccount, publishW2 } from './legacy-fields-world.js';
import { T1, readDraft, setClock, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

describe('R1-61 the draft view of the API', () => {
  it('TC-R1-61-64 declaration item (d) takes the answer of the form', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    // A draft on version 1, started before W2 is published.
    const one = await completeDraft(await legacyAccount(w, c, {}));
    await publishW2(w);
    const two = await completeDraft(await legacyAccount(w, c, {}), { criminal_case: false });

    const v2 = await readDraft(c, two.cookie, DBW);
    expect(v2.status, v2.text).toBe(200);
    const view2 = v2.body as DraftView;
    expect(view2.configVersion).toBe(2);
    expect(view2.values.criminal_case).toBe(false);
    expect(view2.declaration.set).toBe('constable2024_v2');
    expect(view2.declaration.items.find((item) => item.id === 'd')).toStrictEqual({
      id: 'd',
      text: null,
      choiceField: 'criminal_case',
    });

    const v1 = await readDraft(c, one.cookie, DBW);
    expect(v1.status, v1.text).toBe(200);
    const view1 = v1.body as DraftView;
    expect(view1.configVersion).toBe(1);
    expect(view1.declaration.set).toBe('constable2024');
    // The legacy "I have / have not" text: the portal text of the set, no choice field.
    expect(view1.declaration.items.find((item) => item.id === 'd')).toStrictEqual({
      id: 'd',
      text: null,
      choiceField: null,
    });
  });

  it('R1-61 P12 the draft view has the profile', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const a = await completeDraft(await legacyAccount(w, c, {}));
    const res = await readDraft(c, a.cookie, DBW);
    expect(res.status, res.text).toBe(200);
    const view = res.body as DraftView;
    expect(Object.keys(view.profile)).toStrictEqual([
      'personal',
      'contact',
      'address',
      'education',
      'languages',
    ]);
    expect(JSON.stringify(view.profile).toLowerCase()).not.toContain('aadhaar');
    expect(view.profile.personal).toMatchObject({
      name: 'ANANYA MONDAL',
      fatherName: 'SUBRATA MONDAL',
      maritalStatus: 'married',
      husbandName: 'RAHUL DAS',
    });
    // The same snapshot as the applicant.
    expect(view.applicant).toStrictEqual({
      name: view.profile.personal.name,
      fatherName: view.profile.personal.fatherName,
      motherName: view.profile.personal.motherName,
    });
  });
});
