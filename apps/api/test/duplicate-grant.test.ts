// A grant with no drive (R1-08): a super admin gives duplicate.check to a PRB user with no drive.
// The grant is active 1 time, a drive is refused for it, and the user sees it in me. The R1-07
// rule for the codes of a drive stays: helpdesk.search with no drive is refused.
import { describe, expect, it } from 'vitest';
import {
  D1,
  IPA,
  IPB,
  ME,
  STAFF,
  expectActor,
  expectError,
  grantRows,
  useStaffWorld,
} from './staff-world.js';

const world = useStaffWorld();

const REASON = 'Duplicate queue work';

describe('a grant with no drive', () => {
  it('TC-R1-08-41 a super admin gives duplicate.check with no drive, 1 time', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu6 = await w.seedAccount({
      email: 'pu6@prb.example.test',
      name: 'PU SIX',
      role: 'prb_user',
      enrolled: true,
    });
    const m = await w.m();
    const cookie = await w.login(m, sa1, { ip: IPA });
    const path = `${STAFF}/${pu6.account.id}/permissions`;

    // (a)
    const a = await m.send('post', path, {
      cookie,
      body: { code: 'duplicate.check', reason: REASON },
    });
    expect(a.status).toBe(201);
    expect(Object.keys(a.body as object)).toEqual(['grantId']);
    const rows = await grantRows(w, pu6.account.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: (a.body as { grantId: string }).grantId,
      code: 'duplicate.check',
      drive_code: null,
      board_code: null,
      venue_code: null,
      revoked_at: null,
    });
    const events = await w.auditEvents('staff.permission_grant');
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expectActor(event, sa1.account, IPA, a);
    expect((event.new_value as { driveCode: unknown }).driveCode).toBeNull();

    // (b)
    const b = await m.send('post', path, {
      cookie,
      body: { code: 'duplicate.check', reason: REASON },
    });
    expectError(b, 409, 'grant_exists');
    expect(await grantRows(w, pu6.account.id)).toHaveLength(1);

    // (c)
    const c = await m.send('post', path, {
      cookie,
      body: { code: 'duplicate.check', driveCode: D1, reason: REASON },
    });
    expectError(c, 422, 'scope_not_allowed');
    expect(await grantRows(w, pu6.account.id)).toHaveLength(1);

    // The R1-07 rule stays: a code of a drive with no drive.
    const helpdesk = await m.send('post', path, {
      cookie,
      body: { code: 'helpdesk.search', reason: REASON },
    });
    expectError(helpdesk, 422, 'scope_not_allowed');
    expect(await grantRows(w, pu6.account.id)).toHaveLength(1);

    // (d)
    const pu6Cookie = await w.login(m, pu6, { ip: IPB });
    const me = await m.send('get', ME, { cookie: pu6Cookie, ip: IPB });
    expect(me.status).toBe(200);
    expect((me.body as { permissions: unknown }).permissions).toStrictEqual([
      { code: 'duplicate.check', driveCode: null, boardCode: null, venueCode: null },
    ]);
  });
});
