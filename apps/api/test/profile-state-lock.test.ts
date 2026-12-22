// R1-93 (owner answer Q7 b, 2026-12-22): the state of permanent residence is locked for ever after
// the first save. PUT /candidate/v1/profile/personal takes the state and its confirmation (2
// optional keys); a body with no state does not change it. After the first save each change of
// the state is refused (422 profile_invalid, state_locked), in the personal details and in the
// address. A row with an address from before this rule has no state of residence: the state of
// that address is the locked state. There is no correction path.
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

const PERSONAL_ACTION = 'profile.personal_update';
const ADDRESS_ACTION = 'profile.address_update';

interface Started {
  id: string;
  cookie: string;
}

async function login(w: ProfileWorld): Promise<Started> {
  const account = await w.seedA1();
  const c = await w.c();
  const cookie = await w.login(c, '9876500001', P1);
  return { id: account.id, cookie };
}

function stateOf(code: string): Record<string, string> {
  return { permanentStateCode: code, confirmPermanentStateCode: code };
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

interface ViewPart {
  category: string | null;
  permanentState: { code: string; nameEn: string; nameBn: string; active: boolean } | null;
}

// The category of personal and the locked state of the view.
function personalOf(res: request.Response): ViewPart {
  const body = res.body as { personal: { category: string | null } } & Pick<
    ViewPart,
    'permanentState'
  >;
  return { category: body.personal.category, permanentState: body.permanentState };
}

describe('R1-93 the locked state of permanent residence', () => {
  it('TC-R1-93-80 a personal save with a new state stores the state; the view and the audit event have it', async () => {
    const w = world();
    const { id, cookie } = await login(w);
    const res = await w.put('personal', cookie, {
      version: 0,
      ...PERS1,
      category: 'UR',
      ...stateOf('IN-AS'),
    });
    expect(res.status).toBe(200);
    expect(personalOf(res).permanentState).toStrictEqual({
      code: 'IN-AS',
      nameEn: 'Assam',
      nameBn: expect.any(String) as string,
      active: true,
    });
    const row = await w.profileRow(id);
    expect(row?.residence_state_code).toBe('IN-AS');
    expect(row?.perm_state_code).toBeNull();
    const events = await w.auditEvents(PERSONAL_ACTION);
    expect(events).toHaveLength(1);
    expect(events[0]?.new_value).toMatchObject({ residenceStateCode: 'IN-AS' });
    const read = await w.getProfile(cookie);
    expect(personalOf(read).permanentState?.code).toBe('IN-AS');
  });

  it('TC-R1-93-81 a new state in another state permits only UR', async () => {
    const w = world();
    const { id, cookie } = await login(w);
    // The refusal writes nothing (item gate finding).
    await expectNoChange(w, id, async () => {
      expectFieldErrors(
        await w.put('personal', cookie, {
          version: 0,
          ...PERS1,
          category: 'SC',
          ...stateOf('IN-AS'),
        }),
        [{ path: 'category', code: 'other_state_ur_only' }],
      );
    });
    const wb = await w.put('personal', cookie, {
      version: 0,
      ...PERS1,
      category: 'SC',
      ...stateOf('IN-WB'),
    });
    expect(wb.status).toBe(200);
    expect(personalOf(wb).category).toBe('SC');
  });

  it('TC-R1-93-82 a personal save with another state after the state is stored is refused', async () => {
    const w = world();
    const { id, cookie } = await login(w);
    const first = await w.put('personal', cookie, { version: 0, ...PERS1, ...stateOf('IN-WB') });
    expect(first.status).toBe(200);
    await expectNoChange(w, id, async () => {
      expectFieldErrors(
        await w.put('personal', cookie, {
          version: 1,
          ...PERS1,
          category: 'UR',
          ...stateOf('IN-AS'),
        }),
        [{ path: 'permanentStateCode', code: 'state_locked' }],
      );
    });
    // The same state, or no state, saves the other values.
    const same = await w.put('personal', cookie, {
      version: 1,
      ...PERS1,
      fatherName: 'SUBRATA KUMAR MONDAL',
      ...stateOf('IN-WB'),
    });
    expect(same.status).toBe(200);
    const none = await w.put('personal', cookie, { version: 2, ...PERS1 });
    expect(none.status).toBe(200);
    expect((await w.profileRow(id))?.residence_state_code).toBe('IN-WB');
  });

  it('TC-R1-93-83 an address save with a state that is not the locked state is refused', async () => {
    const w = world();
    const { id, cookie } = await login(w);
    const first = await w.put('personal', cookie, { version: 0, ...PERS1, ...stateOf('IN-WB') });
    expect(first.status).toBe(200);
    await expectNoChange(w, id, async () => {
      expectFieldErrors(await w.put('address', cookie, addressBody(1, ADDR3)), [
        { path: 'permanent.stateCode', code: 'state_locked' },
      ]);
    });
    const wb = await w.put('address', cookie, addressBody(1, ADDR1));
    expect(wb.status).toBe(200);
    expect((await w.profileRow(id))?.perm_state_code).toBe('IN-WB');
  });

  it('TC-R1-93-84 a row with an address from before this rule: the address state is locked', async () => {
    const w = world();
    const { id, cookie } = await login(w);
    expect((await w.put('personal', cookie, { version: 0, ...PERS1 })).status).toBe(200);
    expect((await w.put('address', cookie, addressBody(1, ADDR1))).status).toBe(200);
    // The row of a candidate that saved the address before this rule: no state of residence.
    await w.central(async (c) => {
      await c.query(
        'update public.candidate_profile set residence_state_code = null where account_id = $1',
        [id],
      );
    });
    const read = await w.getProfile(cookie);
    expect(personalOf(read).permanentState?.code).toBe('IN-WB');
    await expectNoChange(w, id, async () => {
      expectFieldErrors(
        await w.put('personal', cookie, {
          version: 2,
          ...PERS1,
          category: 'UR',
          ...stateOf('IN-AS'),
        }),
        [{ path: 'permanentStateCode', code: 'state_locked' }],
      );
      expectFieldErrors(await w.put('address', cookie, addressBody(2, ADDR3)), [
        { path: 'permanent.stateCode', code: 'state_locked' },
      ]);
    });
  });

  it('TC-R1-93-85 an address save with no stored state stores the state of residence', async () => {
    const w = world();
    const { id, cookie } = await login(w);
    expect((await w.put('personal', cookie, { version: 0, ...PERS1, category: 'UR' })).status).toBe(
      200,
    );
    const res = await w.put('address', cookie, addressBody(1, ADDR3));
    expect(res.status).toBe(200);
    expect(personalOf(res).permanentState?.code).toBe('IN-AS');
    expect((await w.profileRow(id))?.residence_state_code).toBe('IN-AS');
    // The audit event of the address save has the stored state of residence (item gate finding).
    const events = await w.auditEvents(ADDRESS_ACTION);
    expect(events).toHaveLength(1);
    expect(events[0]?.old_value).toMatchObject({ residenceStateCode: null });
    expect(events[0]?.new_value).toMatchObject({ residenceStateCode: 'IN-AS' });
    await expectNoChange(w, id, async () => {
      expectFieldErrors(await w.put('address', cookie, addressBody(2, ADDR1)), [
        { path: 'permanent.stateCode', code: 'state_locked' },
      ]);
    });
  });

  it('TC-R1-93-86 a state that is not in the master or not active is refused', async () => {
    const w = world();
    const { id, cookie } = await login(w);
    // The refusals write nothing (item gate finding).
    await expectNoChange(w, id, async () => {
      expectFieldErrors(
        await w.put('personal', cookie, {
          version: 0,
          ...PERS1,
          category: 'UR',
          ...stateOf('IN-ZZ'),
        }),
        [{ path: 'permanentStateCode', code: 'master_unknown' }],
      );
      expectFieldErrors(
        await w.put('personal', cookie, {
          version: 0,
          ...PERS1,
          category: 'UR',
          ...stateOf('IN-LD'),
        }),
        [{ path: 'permanentStateCode', code: 'master_inactive' }],
      );
      // The address of a profile with no locked state has the same master checks (item gate nit).
      expectFieldErrors(
        await w.put('address', cookie, addressBody(0, { ...ADDR3, stateCode: 'IN-ZZ' })),
        [{ path: 'permanent.stateCode', code: 'master_unknown' }],
      );
      expectFieldErrors(
        await w.put('address', cookie, addressBody(0, { ...ADDR3, stateCode: 'IN-LD' })),
        [{ path: 'permanent.stateCode', code: 'master_inactive' }],
      );
    });
  });

  it('TC-R1-93-87 the database refuses an address state that is not the state of residence', async () => {
    const w = world();
    const { id, cookie } = await login(w);
    expect(
      (await w.put('personal', cookie, { version: 0, ...PERS1, ...stateOf('IN-WB') })).status,
    ).toBe(200);
    expect((await w.put('address', cookie, addressBody(1, ADDR1))).status).toBe(200);
    const code = await w.central(async (c) => {
      try {
        await c.query(
          "update public.candidate_profile set residence_state_code = 'IN-AS' where account_id = $1",
          [id],
        );
        return 'written';
      } catch (error) {
        return (error as { constraint?: string }).constraint ?? 'other';
      }
    });
    expect(code).toBe('candidate_profile_residence_state_check');
  });
});
