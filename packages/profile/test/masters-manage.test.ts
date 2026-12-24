// The change functions of the master data (R1-107), as prb_admin on a real PostgreSQL server. Each
// error is a MasterChangeError with no write; the rules of the loader (L4) stay true.
import { MIGRATOR, withAdmin, withLogin } from '@prb/test-world';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MasterChangeError,
  addMasterRow,
  exportMastersText,
  listMasterRows,
  listPoliceStationsOfDistrict,
  readMasterDetail,
  renameMasterRow,
  setMasterActive,
  setPoliceStationUnit,
  type MasterChange,
  type MasterChangeErrorCode,
  type MasterList,
  type MasterRow,
} from '../src/index.js';
import { CENTRAL, STAFF_ACTOR, startMastersWorld, type MastersWorld } from './masters-world.js';

let w: MastersWorld;

beforeAll(async () => {
  w = await startMastersWorld();
});

afterAll(async () => {
  await w.stop();
});

beforeEach(async () => {
  await w.seed();
});

async function read(list: MasterList, code: string): Promise<MasterRow> {
  const detail = await w.adminDb
    .transaction()
    .setIsolationLevel('repeatable read')
    .execute((trx) => readMasterDetail(trx, list, code));
  if (detail === undefined) throw new Error(`no row ${code}`);
  return detail.row;
}

interface AddInput {
  code: string;
  parent?: string | null;
  commissionerate?: string | null;
  nameEn?: string;
  nameBn?: string;
}

function add(list: MasterList, input: AddInput): Promise<MasterChange> {
  return w.asAdmin((trx) =>
    addMasterRow(trx, list, {
      parent: null,
      commissionerate: null,
      nameEn: 'New Area',
      nameBn: 'নতুন এলাকা',
      ...input,
    }),
  );
}

function rename(
  list: MasterList,
  code: string,
  names: { nameEn: string; nameBn: string },
  version: string,
): Promise<MasterChange> {
  return w.asAdmin((trx) => renameMasterRow(trx, list, code, { ...names, version }));
}

async function setActive(list: MasterList, code: string, active: boolean): Promise<MasterChange> {
  const { version } = await read(list, code);
  return w.asAdmin((trx) => setMasterActive(trx, list, code, { active, version }));
}

async function setUnit(code: string, commissionerate: string | null): Promise<MasterChange> {
  const { version } = await read('police-stations', code);
  return w.asAdmin((trx) => setPoliceStationUnit(trx, code, { commissionerate, version }));
}

// Expects the error with the code and no write.
async function refused(code: MasterChangeErrorCode, fn: () => Promise<unknown>): Promise<void> {
  const before = await w.state();
  const error: unknown = await fn().catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(MasterChangeError);
  expect(error).toMatchObject({ code, message: code });
  expect((error as Error).cause).toBeUndefined();
  expect(await w.state()).toEqual(before);
}

describe('add a row', () => {
  it('TC-R1-107-15 (store) a new row is active and has NFC names', async () => {
    const bengali = 'কোতোয়ালি নতুন ';
    const change = await add('police-stations', {
      code: 'TP113',
      parent: 'TS11',
      commissionerate: '17',
      nameBn: bengali.normalize('NFD'),
    });
    expect(change.before).toBeNull();
    expect(change.after).toEqual(await read('police-stations', 'TP113'));
    expect(change.after).toMatchObject({
      list: 'police-stations',
      code: 'TP113',
      nameEn: 'New Area',
      nameBn: bengali.normalize('NFC'),
      active: true,
      parent: { code: 'TS11' },
      district: { code: 'TD1' },
      commissionerate: { code: '17' },
    });
    for (const list of ['states', 'commissionerates', 'districts'] as const) {
      const code = list === 'states' ? 'IN-BR' : '21';
      expect((await add(list, { code })).after).toMatchObject({ list, code, active: true });
    }
  });

  it('TC-R1-107-16 (store) the code pattern', async () => {
    for (const code of ['A', 'A234567890123456']) {
      expect((await add('districts', { code })).after.code).toBe(code);
    }
    for (const code of ['', 'A2345678901234567', 'td3', 'T D', 'TD-3', '৩', 'TD3\u0000', 'TD3\n']) {
      await refused('master_code_invalid', () => add('districts', { code }));
    }
    for (const code of ['BR', 'IN-B', 'IN-br']) {
      await refused('master_code_invalid', () => add('states', { code }));
    }
  });

  it('TC-R1-107-24 (store) the name rule at an add and at a rename', async () => {
    const { version } = await read('districts', 'TD2');
    for (const bad of ['', '   ', 'N'.repeat(101), 'A\ud800']) {
      await refused('master_name_invalid', () => add('districts', { code: 'TD3', nameEn: bad }));
      await refused('master_name_invalid', () => add('districts', { code: 'TD3', nameBn: bad }));
      await refused('master_name_invalid', () =>
        rename('districts', 'TD2', { nameEn: bad, nameBn: 'নদিয়া' }, version),
      );
      await refused('master_name_invalid', () =>
        rename('districts', 'TD2', { nameEn: 'Nadia', nameBn: bad }, version),
      );
    }
  });

  it('TC-R1-107-19 (store) a code that is there', async () => {
    await refused('master_duplicate', () => add('districts', { code: 'TD1' }));
    await refused('master_duplicate', () => add('districts', { code: 'TD9' }));
    await add('districts', { code: 'TD3' });
    await refused('master_duplicate', () => add('districts', { code: 'TD3' }));
  });

  it('TC-R1-107-20 (store) the parent', async () => {
    for (const parent of ['TD8', 'TS11', '', null, 'TD1\u0000']) {
      await refused('master_parent_unknown', () => add('subdivisions', { code: 'TS31', parent }));
    }
    await refused('master_parent_unknown', () =>
      add('police-stations', { code: 'TP113', parent: 'TD1' }),
    );
    // A list with no parent, and a list with no commissionerate: an error of the caller.
    const before = await w.state();
    await expect(add('districts', { code: 'TD3', parent: 'TD1' })).rejects.toThrow(TypeError);
    await expect(
      add('subdivisions', { code: 'TS31', parent: 'TD1', commissionerate: '17' }),
    ).rejects.toThrow(TypeError);
    expect(await w.state()).toEqual(before);
  });

  it('TC-R1-107-21 (store) an active row below an inactive parent', async () => {
    const { after } = await add('police-stations', { code: 'TP912', parent: 'TS91' });
    expect(after.active).toBe(true);
    const detail = await w.asAdmin((trx) => readMasterDetail(trx, 'police-stations', 'TP912'));
    expect(detail?.parentInactive).toBe(true);
    expect(await listPoliceStationsOfDistrict(w.appDb, 'TD9')).toBeUndefined();
  });

  it('TC-R1-107-22 (store) the commissionerate of a new police station', async () => {
    const ps = (commissionerate: string | null) => () =>
      add('police-stations', { code: 'TP113', parent: 'TS11', commissionerate });
    await refused('master_commissionerate_unknown', ps('99'));
    await refused('master_commissionerate_unknown', ps(''));
    await refused('master_commissionerate_unknown', ps('17\u0000'));
    await refused('master_commissionerate_inactive', ps('19'));
    expect((await ps(null)()).after.commissionerate).toBeNull();
  });

  it('TC-R1-107-66 (store) empty tables take West Bengal first', async () => {
    await w.reset();
    const exported = () =>
      w.adminDb.transaction().setIsolationLevel('repeatable read').execute(exportMastersText);
    const states = await listMasterRows(w.adminDb, 'states', {
      q: null,
      parent: null,
      active: null,
      after: null,
      limit: 50,
    });
    expect(states).toEqual({ items: [], total: 0, more: false });
    await refused('master_wb_required', exported);
    await refused('master_wb_required', () => add('districts', { code: 'TD3' }));
    await add('states', { code: 'IN-WB' });
    expect(JSON.parse(await exported())).toMatchObject({ states: [{ code: 'IN-WB' }] });
  });
});

describe('correct a name', () => {
  it('TC-R1-107-23 (store) only the names change', async () => {
    const before = await read('police-stations', 'TP111');
    const names = { nameEn: 'Asansol North', nameBn: 'আসানসোল উত্তর' };
    const change = await rename('police-stations', 'TP111', names, before.version);
    expect(change.before).toEqual(before);
    expect(change.after).toEqual({
      ...before,
      nameEn: names.nameEn,
      nameBn: names.nameBn.normalize('NFC'),
      version: change.after.version,
    });
    expect(change.after.version).not.toBe(before.version);
    expect(await read('police-stations', 'TP111')).toEqual(change.after);
  });

  it('TC-R1-107-25 (store) the present names in any Unicode form change nothing', async () => {
    const row = await read('districts', 'TD2');
    for (const form of ['NFC', 'NFD'] as const) {
      await refused('no_change', () =>
        rename('districts', 'TD2', { ...row, nameBn: row.nameBn.normalize(form) }, row.version),
      );
    }
    const police = await read('police-stations', 'TP211');
    expect(police.nameBn.normalize('NFD')).not.toBe(police.nameBn);
    await refused('no_change', () =>
      rename(
        'police-stations',
        'TP211',
        { ...police, nameBn: police.nameBn.normalize('NFD') },
        police.version,
      ),
    );
  });

  it('TC-R1-107-26 (store) a stale version does not overwrite', async () => {
    const { version, nameBn } = await read('districts', 'TD2');
    await rename('districts', 'TD2', { nameEn: 'Nadia A', nameBn }, version);
    await refused('master_changed', () =>
      rename('districts', 'TD2', { nameEn: 'Nadia B', nameBn }, version),
    );
    // Stale comes before "no change".
    await refused('master_changed', () =>
      rename('districts', 'TD2', { nameEn: 'Nadia A', nameBn }, version),
    );
    expect((await read('districts', 'TD2')).nameEn).toBe('Nadia A');
    await refused('master_not_found', () =>
      rename('districts', 'TD8', { nameEn: 'Nadia B', nameBn }, version),
    );
    await refused('master_not_found', () =>
      rename('districts', 'TD\u00002', { nameEn: 'Nadia B', nameBn }, version),
    );
  });

  it('TC-R1-107-27 (store) the version has microseconds', async () => {
    const setTime = () =>
      withLogin(w.world, MIGRATOR, CENTRAL, async (client) => {
        await client.query(
          "update district set updated_at = '2026-12-23 10:00:00.123456+00' where code = 'TD2'",
        );
      });
    await setTime();
    const names = { nameEn: 'Nadia A', nameBn: 'নদিয়া' };
    const { version } = await read('districts', 'TD2');
    expect(version).toBe('2026-12-23T10:00:00.123456Z');
    await refused('master_changed', () =>
      rename('districts', 'TD2', names, '2026-12-23T10:00:00.123457Z'),
    );
    await refused('master_changed', () =>
      rename('districts', 'TD2', names, '2026-12-23T10:00:00.123Z'),
    );
    expect((await rename('districts', 'TD2', names, version)).after.nameEn).toBe('Nadia A');
  });
});

describe('the rules of the loader', () => {
  it('TC-R1-107-33 (store) West Bengal stays active', async () => {
    await refused('master_wb_required', () => setActive('states', 'IN-WB', false));
    const { before, after } = await setActive('states', 'IN-AS', false);
    expect(after).toEqual({ ...before, active: false, version: after.version });
    expect((await setActive('states', 'IN-AS', true)).after.active).toBe(true);
  });

  it('TC-R1-107-34 (store) a commissionerate that a police station names stays active', async () => {
    await setActive('police-stations', 'TP112', false);
    await refused('master_in_use', () => setActive('commissionerates', '17', false));
    await setUnit('TP111', null);
    // The inactive police station TP112 also counts.
    await refused('master_in_use', () => setActive('commissionerates', '17', false));
    await setUnit('TP112', null);
    expect((await setActive('commissionerates', '17', false)).after.active).toBe(false);
  });

  it('TC-R1-107-35 (store) a repeated change of the state of a row', async () => {
    const { version } = await read('districts', 'TD2');
    const inactive = () =>
      w.asAdmin((trx) => setMasterActive(trx, 'districts', 'TD2', { active: false, version }));
    expect((await inactive()).after.active).toBe(false);
    await refused('master_changed', inactive);
    await refused('no_change', () => setActive('districts', 'TD9', false));
    await refused('master_not_found', () =>
      w.asAdmin((trx) => setMasterActive(trx, 'districts', 'TD8', { active: false, version })),
    );
  });

  it('TC-R1-107-37 (store) the commissionerate of a police station', async () => {
    await refused('master_commissionerate_inactive', () => setUnit('TP121', '19'));
    await refused('master_commissionerate_unknown', () => setUnit('TP121', '99'));
    await refused('master_commissionerate_unknown', () => setUnit('TP121', '17\u0000'));
    await refused('no_change', () => setUnit('TP121', null));
    await refused('master_commissionerate_inactive', () => setUnit('TP119', '19'));
    const { version } = await read('subdivisions', 'TS11');
    await refused('master_not_found', () =>
      w.asAdmin((trx) => setPoliceStationUnit(trx, 'TS11', { commissionerate: '17', version })),
    );
    const stale = await read('police-stations', 'TP121');
    const { before, after } = await setUnit('TP121', '17');
    expect(after).toEqual({
      ...before,
      commissionerate: { code: '17', nameEn: 'Test Commissionerate Seventeen' },
      version: after.version,
    });
    await refused('master_changed', () =>
      w.asAdmin((trx) =>
        setPoliceStationUnit(trx, 'TP121', { commissionerate: null, version: stale.version }),
      ),
    );
    expect((await setUnit('TP121', null)).after.commissionerate).toBeNull();
  });
});

describe('the lock and the audit log', () => {
  it('TC-R1-107-41 (store) each write has 1 audit_change row with the actor', async () => {
    const lastId = () =>
      withAdmin(w.world, CENTRAL, async (admin) => {
        const result = await admin.query<{ id: string }>(
          'select coalesce(max(id), 0)::text as id from audit_change',
        );
        return result.rows[0]?.id ?? '0';
      });
    const start = await lastId();
    const { event } = await w.counts();
    await add('districts', { code: 'TD3' });
    const { version, nameBn } = await read('districts', 'TD2');
    await rename('districts', 'TD2', { nameEn: 'Nadia A', nameBn }, version);
    await setActive('subdivisions', 'TS12', false);
    await setUnit('TP121', '17');
    const changes = await withAdmin(w.world, CENTRAL, async (admin) => {
      const result = await admin.query<Record<string, unknown>>(
        "select table_name, operation, row_key ->> 'code' as code, actor_id::text, actor_role, reason, request_id::text, db_user, old_row, new_row from audit_change where id > $1::bigint order by id",
        [start],
      );
      return result.rows;
    });
    const actor = {
      actor_id: STAFF_ACTOR.actorId,
      actor_role: STAFF_ACTOR.actorRole,
      reason: STAFF_ACTOR.reason,
      request_id: STAFF_ACTOR.requestId,
      db_user: 'prb_admin',
    };
    expect(changes).toMatchObject([
      { ...actor, table_name: 'district', operation: 'INSERT', code: 'TD3', old_row: null },
      {
        ...actor,
        table_name: 'district',
        operation: 'UPDATE',
        code: 'TD2',
        old_row: { name_en: 'Nadia', active: true },
        new_row: { name_en: 'Nadia A', active: true },
      },
      {
        ...actor,
        table_name: 'subdivision',
        operation: 'UPDATE',
        code: 'TS12',
        old_row: { active: true, district_code: 'TD1' },
        new_row: { active: false, district_code: 'TD1' },
      },
      {
        ...actor,
        table_name: 'police_station',
        operation: 'UPDATE',
        code: 'TP121',
        old_row: { commissionerate_code: null },
        new_row: { commissionerate_code: '17' },
      },
    ]);
    // The functions write no audit_event row: the caller does.
    expect((await w.counts()).event).toBe(event);
  });

  it('TC-R1-107-44 (store) a change waits for the lock for 5 seconds at most', async () => {
    const { version, nameBn } = await read('districts', 'TD2');
    const names = { nameEn: 'Nadia A', nameBn };
    await withLogin(w.world, MIGRATOR, CENTRAL, async (client) => {
      // The shared form is the lock of an address save.
      await client.query('select pg_advisory_lock_shared(7266, 1)');
      const start = Date.now();
      await refused('masters_busy', () => rename('districts', 'TD2', names, version));
      expect(Date.now() - start).toBeGreaterThanOrEqual(4_900);
      expect(Date.now() - start).toBeLessThan(9_000);

      const change = rename('districts', 'TD2', names, version);
      change.catch(() => undefined);
      await w.untilLockWaiters(1);
      await client.query('select pg_advisory_unlock_shared(7266, 1)');
      expect((await change).after.nameEn).toBe('Nadia A');
    });
  });
});
