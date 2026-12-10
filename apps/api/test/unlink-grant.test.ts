// R1-50: the permission duplicate.unlink is built-in for prb_admin and super_admin. A super admin
// cannot give it to a staff account: a prb_user is not in its roles, and a prb_admin takes no
// grants. A refused grant writes no row and no audit event.
import { describe, expect, it } from 'vitest';
import { D1, IPA, STAFF, expectError, grantRows, useStaffWorld } from './staff-world.js';

const world = useStaffWorld();

const REASON = 'Unlink work';

describe('a grant of duplicate.unlink', () => {
  it('TC-R1-50-06 a super admin cannot give duplicate.unlink to a staff account', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pa1 = await w.seed('PA1');
    const pu6 = await w.seedAccount({
      email: 'pu6@prb.example.test',
      name: 'PU SIX',
      role: 'prb_user',
      enrolled: true,
    });
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });

    // (a)
    const a = await m.send('post', `${STAFF}/${pu6.account.id}/permissions`, {
      cookie,
      body: { code: 'duplicate.unlink', reason: REASON },
    });
    expectError(a, 422, 'permission_not_allowed');
    // (b)
    const b = await m.send('post', `${STAFF}/${pu6.account.id}/permissions`, {
      cookie,
      body: { code: 'duplicate.unlink', driveCode: D1, reason: REASON },
    });
    expectError(b, 422, 'permission_not_allowed');
    // (c)
    const c = await m.send('post', `${STAFF}/${pa1.account.id}/permissions`, {
      cookie,
      body: { code: 'duplicate.unlink', reason: REASON },
    });
    expectError(c, 422, 'role_takes_no_grants');

    expect(await grantRows(w, pu6.account.id)).toHaveLength(0);
    expect(await grantRows(w, pa1.account.id)).toHaveLength(0);
    expect(await w.auditEvents('staff.permission_grant')).toHaveLength(0);
  });
});
