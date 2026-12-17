// R1-61 section L at the final submit (R1-16 OQ2 (b)): a draft on W2 has the full legacy checklist
// of the drive with the profile boxes; the submit checks the ticked boxes with the same function
// as the preview, and the digest holds the profile values (P11). A draft on version 1 keeps the
// default list.
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import {
  ADDRC,
  DBW,
  W2_BOXES,
  completeDraft,
  legacyAccount,
  publishW2,
  refusedWith,
  subBody,
  type SubmitWorld,
} from './legacy-fields-world.js';
import { ADDR1 } from './profile-world.js';
import {
  B0,
  CHECKLIST,
  T1,
  applicationOf,
  digestOf,
  readDraft,
  setClock,
  submit,
  useSubmitWorld,
} from './submit-world.js';
import type { DraftView } from '@prb/application';

const world = useSubmitWorld();

// The service values of a draft with the exempted category and a registration number.
const NCO = { nco: true, nco_registration_no: 'REG123' };

async function setup(): Promise<{ w: SubmitWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  await publishW2(w);
  return { w, c: await w.c() };
}

describe('R1-61 the v2 checklist at the submit', () => {
  it('TC-R1-61-128 submit refused with a box not ticked', async () => {
    const { w, c } = await setup();
    const a = await completeDraft(await legacyAccount(w, c, { community: 'garwali' }), NCO);
    const view = (await readDraft(c, a.cookie, DBW)).body as DraftView;
    expect(view.checklist.map((item) => item.id)).toStrictEqual(W2_BOXES);
    const without = (...ids: string[]) => W2_BOXES.filter((id) => !ids.includes(id));
    // (a) without perm_pin_code.
    await refusedWith(
      w,
      a,
      () => submit(c, a.cookie, DBW, subBody(a.version, without('perm_pin_code'))),
      422,
      'checklist_not_ticked',
      { items: ['perm_pin_code'] },
    );
    // (b) without nco_registration_no and community: the boxes in list order.
    await refusedWith(
      w,
      a,
      () =>
        submit(c, a.cookie, DBW, subBody(a.version, without('nco_registration_no', 'community'))),
      422,
      'checklist_not_ticked',
      { items: ['community', 'nco_registration_no'] },
    );
    // (c) all 17 IDs.
    const res = await submit(c, a.cookie, DBW, subBody(a.version, W2_BOXES));
    expect(res.status, res.text).toBe(200);
    expect((await applicationOf(w, DBW, a.id))?.checklist).toStrictEqual(W2_BOXES);
    // (d) a second draft with community null: all shown IDs plus community.
    const b = await completeDraft(await legacyAccount(w, c, {}), NCO);
    const shown = ((await readDraft(c, b.cookie, DBW)).body as DraftView).checklist.map(
      (item) => item.id,
    );
    expect(shown).toStrictEqual(without('community'));
    await refusedWith(
      w,
      b,
      () => submit(c, b.cookie, DBW, subBody(b.version, [...shown, 'community'])),
      400,
      'bad_request',
    );
  });

  it('TC-R1-61-129 a profile change between the preview and the submit', async () => {
    const { w, c } = await setup();
    const a = await completeDraft(await legacyAccount(w, c, { community: 'garwali' }), NCO);
    const old = await digestOf(c, a.cookie, DBW);
    const profile = await w.getProfile(a.cookie);
    const changed = await w.put('address', a.cookie, {
      ...ADDRC('IN-WB'),
      permanent: { ...ADDR1, postOffice: 'Asansol' },
      version: (profile.body as { version: number }).version,
    });
    expect(changed.status, changed.text).toBe(200);
    await refusedWith(
      w,
      a,
      () => submit(c, a.cookie, DBW, { ...subBody(a.version, W2_BOXES), checklistDigest: old }),
      409,
      'profile_changed',
    );
    const view = (await readDraft(c, a.cookie, DBW)).body as DraftView;
    expect(view.profile.address?.permanent.postOffice).toBe('Asansol');
    const digest = await digestOf(c, a.cookie, DBW);
    expect(digest).not.toBe(old);
    const res = await submit(c, a.cookie, DBW, {
      ...subBody(a.version, W2_BOXES),
      checklistDigest: digest,
    });
    expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-61-130 a version-1 draft uses the default list', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const a = await completeDraft(await legacyAccount(w, c, {}));
    const b = await completeDraft(await legacyAccount(w, c, {}));
    // (b) the 7 default IDs plus father_name.
    await refusedWith(
      w,
      b,
      () => submit(c, b.cookie, DBW, subBody(b.version, [...CHECKLIST, 'father_name'])),
      400,
      'bad_request',
    );
    // (a) the 7 default IDs.
    const res = await submit(c, a.cookie, DBW, B0(a.version));
    expect(res.status, res.text).toBe(200);
    expect((await applicationOf(w, DBW, a.id))?.config_version).toBe(1);
  });
});
