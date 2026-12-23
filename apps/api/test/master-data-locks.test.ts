// R1-107 (planner decision P18): the lock of the masters, and changes at the same time.
import { openDatabase, parseConnectionUrl, withAuditContext } from '@prb/audit';
import { setMasterActive } from '@prb/profile';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  NAMES,
  changeEvents,
  goodCalls,
  masterTables,
  noWrite,
  reader,
  readerOf,
  refused,
  sa2,
  seedProfiles,
  useMasterWorld,
  type HoldWorld,
} from './master-data-world.js';
import { advisoryWaiters, untilAdvisoryWait, untilRowWait, withMigrator } from './profile-locks.js';
import { ADDR1, expectFieldErrors } from './profile-world.js';
import { both } from './race-helpers.js';
import { eventsOf } from './staff-world.js';

const world = useMasterWorld();

// The locks of the 2 application logins on the 5 tables (a row lock also has a table lock in a ROW mode).
function tableLocks(w: HoldWorld): Promise<number> {
  return w.central(async (c) => {
    const result = await c.query<{ n: number }>(
      "select count(*)::int as n from pg_locks l join pg_class t on t.oid = l.relation join pg_stat_activity a on a.pid = l.pid where a.usename in ('prb_app', 'prb_admin') and t.relname in ('state', 'commissionerate', 'district', 'subdivision', 'police_station')",
    );
    return result.rows[0]?.n ?? -1;
  });
}

// PUT of the address with the police station as the permanent address.
async function saveAddress(w: HoldWorld, cookie: string, code: string): Promise<request.Response> {
  const profile = await w.getProfile(cookie);
  return w.put('address', cookie, {
    version: (profile.body as { version: number }).version,
    permanent: { ...ADDR1, policeStationCode: code },
    confirmPermanentStateCode: ADDR1.stateCode,
    communicationSameAsPermanent: true,
    communication: null,
  });
}

describe('the lock of the masters', () => {
  it('TC-R1-107-44 a change waits for the lock with no other lock; a read does not wait', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const calls = await goodCalls(sa1);
    const answers = await withMigrator(w, async (holder) => {
      await holder.query('begin');
      await holder.query('select pg_catalog.pg_advisory_xact_lock_shared(7266, 1)');
      const sent = Promise.all(calls.map(({ path, body }) => sa1.post(path, body)));
      await untilAdvisoryWait(w, 'ExclusiveLock', 4);
      expect(await tableLocks(w)).toBe(0);
      expect((await sa1.page('districts')).total).toBe(3);
      expect((await sa1.detail('districts/TD2')).row.nameEn).toBe('Nadia');
      expect(await advisoryWaiters(w, 'ExclusiveLock')).toBe(4);
      await holder.query('commit');
      return sent;
    });
    expect(answers.map((res) => res.status)).toEqual(calls.map((call) => call.status));
    expect(await changeEvents(w)).toHaveLength(4);
  });

  it('TC-R1-107-44 (limit) after 5 seconds a change gives 503 and leaves the queue', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const res = await noWrite(w, () =>
      withMigrator(w, async (holder) => {
        await holder.query('begin');
        await holder.query('select pg_catalog.pg_advisory_xact_lock_shared(7266, 1)');
        const start = performance.now();
        const answer = await sa1.post('districts', { code: 'TD3', ...NAMES });
        const time = performance.now() - start;
        expect(time).toBeGreaterThan(4_500);
        expect(time).toBeLessThan(9_000);
        expect(await advisoryWaiters(w, 'ExclusiveLock')).toBe(0);
        await holder.query('rollback');
        return answer;
      }),
    );
    refused(res, 503, 'masters_busy');
    const lines = eventsOf(sa1.m, 'master_data_busy');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      action: 'master.add',
      requestId: res.headers['x-request-id'],
    });
    expect(eventsOf(sa1.m, 'master_data_admin_error')).toEqual([]);
    // The same call is good when the lock is free.
    expect((await sa1.post('districts', { code: 'TD3', ...NAMES })).status).toBe(201);
  });

  it('TC-R1-107-45 (a) an address save waits for the change, then refuses the inactive row', async () => {
    const w = world();
    const { c1 } = await seedProfiles(w);
    const sa1 = await reader(w, 'SA1');
    const version = await sa1.version('police-stations/TP121');
    const before = await w.profileRow(c1.id);
    // The change of the admin group, with its login (R1-117).
    const adminDb = openDatabase<unknown>(parseConnectionUrl(w.pg.adminGroupUrl), 1);
    const { saving } = await withAuditContext(
      adminDb,
      { actorId: sa1.seeded.account.id, actorRole: 'super_admin', ip: '203.0.113.7' },
      async (trx) => {
        await setMasterActive(trx, 'police-stations', 'TP121', { active: false, version });
        const sent = saveAddress(w, c1.cookie, 'TP121');
        await untilAdvisoryWait(w, 'ShareLock');
        return { saving: sent };
      },
    ).finally(() => adminDb.destroy());
    expectFieldErrors(await saving, [
      { path: 'permanent.policeStationCode', code: 'master_inactive' },
    ]);
    expect(await w.profileRow(c1.id)).toEqual(before);
  });

  it('TC-R1-107-45 (b) the change waits for the address save, and both are stored', async () => {
    const w = world();
    const { c1 } = await seedProfiles(w);
    const sa1 = await reader(w, 'SA1');
    const version = await sa1.version('police-stations/TP121');
    const [saved, changed] = await withMigrator(w, async (holder) => {
      // The save takes the shared lock of the masters, then waits for the row of the profile.
      await holder.query('begin');
      await holder.query('select 1 from candidate_profile where account_id = $1 for update', [
        c1.id,
      ]);
      const saving = saveAddress(w, c1.cookie, 'TP121');
      await untilRowWait(w);
      const changing = sa1.post('police-stations/TP121/active', { active: false, version });
      await untilAdvisoryWait(w, 'ExclusiveLock');
      await holder.query('commit');
      return Promise.all([saving, changing]);
    });
    expect(saved.status, saved.text).toBe(200);
    expect(changed.status, changed.text).toBe(200);
    expect((await w.profileRow(c1.id))?.perm_police_station_code).toBe('TP121');
    expect((await sa1.detail('police-stations/TP121')).row.active).toBe(false);
  });

  it('TC-R1-107-47 of 2 changes at the same time 1 is stored', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const second = readerOf(await sa2(w));
    const version = await sa1.version('districts/TD2');
    const rename = (nameEn: string) => ({ nameEn, nameBn: 'নদিয়া', version });
    const renames = await both(
      () => sa1.post('districts/TD2/names', rename('Nadia A')),
      () => second.post('districts/TD2/names', rename('Nadia B')),
    );
    expect(renames.map((res) => res.status).sort()).toEqual([200, 409]);
    const lostRename = renames.find((res) => res.status === 409);
    if (lostRename === undefined) throw new Error('no 409');
    refused(lostRename, 409, 'master_changed');

    const adds = await both(
      () => sa1.post('districts', { code: 'TD3', ...NAMES }),
      () => second.post('districts', { code: 'TD3', ...NAMES }),
    );
    expect(adds.map((res) => res.status).sort()).toEqual([201, 409]);
    const lostAdd = adds.find((res) => res.status === 409);
    if (lostAdd === undefined) throw new Error('no 409');
    refused(lostAdd, 409, 'master_duplicate');
    expect((await changeEvents(w)).map((row) => row.action)).toEqual([
      'master.rename',
      'master.add',
    ]);
  });

  it('TC-R1-107-48 no race gives a police station with an inactive commissionerate', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    await sa1.add('commissionerates', { code: '21' });
    const unit = await sa1.version('commissionerates/21');
    const station = await sa1.version('police-stations/TP121');
    const [closed, set] = await both(
      () => sa1.post('commissionerates/21/active', { active: false, version: unit }),
      () => sa1.post('police-stations/TP121/unit', { commissionerate: '21', version: station }),
    );
    if (closed.status === 200) refused(set, 422, 'master_commissionerate_inactive');
    else {
      refused(closed, 409, 'master_in_use');
      expect(set.status, set.text).toBe(200);
    }
    const rows = (await masterTables(w)).map((row) => ({
      list: row.list,
      ...(JSON.parse(String(row.row)) as {
        code: string;
        active: boolean;
        commissionerate_code?: string | null;
      }),
    }));
    const inactive = rows
      .filter((row) => row.list === 'commissionerate' && !row.active)
      .map((row) => row.code);
    for (const row of rows) expect(inactive, row.code).not.toContain(row.commissionerate_code);
  });
});
