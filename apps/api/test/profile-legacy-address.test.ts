// The state confirmation of the address through the API (R1-61, Task 4): TC-R1-61-42 and -43.
import { describe, expect, it } from 'vitest';
import { eventsOf } from './account-world.js';
import { ADDR3, expectFieldErrors, expectNoChange, useProfileWorld } from './profile-world.js';
import { ADDRC, seedOld, startAccount } from './legacy-fields-world.js';

const world = useProfileWorld();

describe('the state confirmation of the address', () => {
  it('TC-R1-61-42 the confirmation must be the state, and it is not stored', async () => {
    const w = world();
    const { c, id, cookie } = await startAccount(w);
    await seedOld(w, id);

    await expectNoChange(w, id, async () => {
      expectFieldErrors(await w.put('address', cookie, { version: 5, ...ADDRC('IN-JH') }), [
        { path: 'confirmPermanentStateCode', code: 'confirm_mismatch' },
      ]);
      expectFieldErrors(await w.put('address', cookie, { version: 5, ...ADDRC(null) }), [
        { path: 'confirmPermanentStateCode', code: 'required' },
      ]);
    });

    await expectNoChange(w, id, async () => {
      const same = await w.put('address', cookie, { version: 5, ...ADDRC('IN-WB') });
      expect(same.status).toBe(200);
      expect((same.body as { version: number }).version).toBe(5);
    });
    const lines = eventsOf(c, 'profile_updated');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ section: 'address', result: 'unchanged' });
  });

  it('TC-R1-61-43 the master checks run with the confirmation', async () => {
    const w = world();
    const { id, cookie } = await startAccount(w);
    await seedOld(w, id);

    await expectNoChange(w, id, async () => {
      const res = await w.put('address', cookie, {
        version: 5,
        permanent: { ...ADDR3, stateCode: 'IN-ZZ' },
        confirmPermanentStateCode: 'IN-ZZ',
        communicationSameAsPermanent: true,
        communication: null,
      });
      expectFieldErrors(res, [{ path: 'permanent.stateCode', code: 'master_unknown' }]);
    });
  });
});
