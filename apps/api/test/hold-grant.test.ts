// R1-68: the permission hold.decide is built-in for prb_admin and super_admin. A super admin
// cannot give it to a staff account: a prb_user is not in its roles, and a prb_admin takes no
// grants. A refused grant writes no row and no audit event (the pattern of unlink-grant.test.ts).
import { checkGrant } from '@prb/staff';
import { describe, expect, it } from 'vitest';
import { IPA, STAFF, expectError, grantRows, useStaffWorld } from './staff-world.js';

const world = useStaffWorld();

const REASON = 'Hold work';
const DRIVE = 't_nofee_2024';

describe('a grant of hold.decide', () => {
  it('TC-R1-68-11 a super admin cannot give hold.decide to a staff account', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    // PU4 of the test-case file: an enrolled prb_user with no grant.
    const pu4 = await w.seedAccount({
      email: 'pu4@prb.example.test',
      name: 'PU FOUR',
      role: 'prb_user',
      enrolled: true,
    });
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });

    // (a)
    const a = await m.send('post', `${STAFF}/${pu4.account.id}/permissions`, {
      cookie,
      body: { code: 'hold.decide', driveCode: DRIVE, reason: REASON },
    });
    expectError(a, 422, 'permission_not_allowed');
    // (b)
    const b = await m.send('post', `${STAFF}/${pu4.account.id}/permissions`, {
      cookie,
      body: { code: 'hold.decide', reason: REASON },
    });
    expectError(b, 422, 'permission_not_allowed');
    // (c)
    const c = await m.send('post', `${STAFF}/${pa1.account.id}/permissions`, {
      cookie,
      body: { code: 'hold.decide', driveCode: DRIVE, reason: REASON },
    });
    expectError(c, 422, 'role_takes_no_grants');

    expect(
      checkGrant('prb_user', 'hold.decide', { driveCode: DRIVE, boardCode: null, venueCode: null }),
    ).toBe('permission_not_allowed');
    expect(await grantRows(w, pu4.account.id)).toHaveLength(0);
    expect(await grantRows(w, pa1.account.id)).toHaveLength(0);
    expect(await w.auditEvents('staff.permission_grant')).toHaveLength(0);
  });
});
