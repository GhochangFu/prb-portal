// The console functions and the loader together (R1-107): an export loads with no change, an old
// file is refused or overwrites, and a change and a load never mix.
import { readFile } from 'node:fs/promises';
import { MIGRATOR, withAdmin, withLogin } from '@prb/test-world';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MasterChangeError,
  addMasterRow,
  exportMastersText,
  readMasterDetail,
  renameMasterRow,
  setMasterActive,
  setPoliceStationUnit,
  type MasterList,
} from '../src/index.js';
import {
  CENTRAL,
  fileRows,
  startMastersWorld,
  type MasterFile,
  type MastersWorld,
} from './masters-world.js';

let w: MastersWorld;
let second: MastersWorld; // a second, empty database

beforeAll(async () => {
  [w, second] = await Promise.all([startMastersWorld(), startMastersWorld()]);
});

afterAll(async () => {
  await Promise.all([w.stop(), second.stop()]);
});

beforeEach(async () => {
  await w.seed();
});

const V1 = new URL('../../../masters/v1.json', import.meta.url);

function exported(world: MastersWorld): Promise<string> {
  return world.adminDb
    .transaction()
    .setIsolationLevel('repeatable read')
    .execute(exportMastersText);
}

function loaded(inserted: number, updated: number, unchanged: number) {
  return {
    code: 0,
    out: [JSON.stringify({ event: 'masters_loaded', inserted, updated, unchanged })],
    err: [],
  };
}

function failed(error: string, row: string | null) {
  return {
    code: 1,
    out: [],
    err: [JSON.stringify({ event: 'masters_load_failed', error, row })],
  };
}

// The last audit_event and audit_change rows of a master.load.
async function loadEvents(): Promise<number> {
  return withAdmin(w.world, CENTRAL, async (admin) => {
    const result = await admin.query<{ n: number }>(
      "select count(*)::int as n from audit_event where action = 'master.load'",
    );
    return result.rows[0]?.n ?? 0;
  });
}

async function versionOf(list: MasterList, code: string): Promise<string> {
  const detail = await w.asAdmin((trx) => readMasterDetail(trx, list, code));
  if (detail === undefined) throw new Error(`no row ${code}`);
  return detail.row.version;
}

const NAMES = { nameEn: 'New Area', nameBn: 'নতুন এলাকা', commissionerate: null };

function addTd3() {
  return w.asAdmin((trx) =>
    addMasterRow(trx, 'districts', { code: 'TD3', parent: null, ...NAMES }),
  );
}

function withTd2(nameEn: string): MasterFile {
  const file = w.m0();
  const td2 = file.districts.find((row) => row.code === 'TD2');
  if (td2 === undefined) throw new Error('M0 is not complete');
  td2.nameEn = nameEn;
  return file;
}

// Loads the text and expects no write of any kind.
async function expectUnchanged(text: string, rows: number): Promise<void> {
  const before = await w.state();
  const events = await loadEvents();
  expect(await w.load(text)).toEqual(loaded(0, 0, rows));
  expect(await w.state()).toEqual(before);
  expect(await loadEvents()).toBe(events);
}

describe('the console and the loader', () => {
  it('TC-R1-107-52 an export loads with no change', async () => {
    await expectUnchanged(await exported(w), 21);

    await w.reset();
    expect(await w.load(await readFile(V1, 'utf8'))).toEqual(loaded(684, 0, 0));
    await expectUnchanged(await exported(w), 684);
  });

  it('TC-R1-107-53 the console makes no state that the loader refuses', async () => {
    const adds: [MasterList, string, string | null, string | null][] = [
      ['states', 'IN-BR', null, null],
      ['commissionerates', '21', null, null],
      ['districts', 'TD3', null, null],
      ['subdivisions', 'TS31', 'TD3', null],
      ['police-stations', 'TP311', 'TS31', '21'],
    ];
    for (const [list, code, parent, commissionerate] of adds) {
      await w.asAdmin((trx) =>
        addMasterRow(trx, list, { ...NAMES, code, parent, commissionerate }),
      );
    }
    const td1 = await versionOf('districts', 'TD1');
    await w.asAdmin((trx) =>
      renameMasterRow(trx, 'districts', 'TD1', {
        nameEn: 'Paschim Bardhaman',
        nameBn: 'পশ্চিম বর্ধমান জেলা',
        version: td1,
      }),
    );
    for (const [list, code] of [
      ['districts', 'TD2'],
      ['police-stations', 'TP112'],
    ] as const) {
      const version = await versionOf(list, code);
      await w.asAdmin((trx) => setMasterActive(trx, list, code, { active: false, version }));
    }
    const tp121 = await versionOf('police-stations', 'TP121');
    await w.asAdmin((trx) =>
      setPoliceStationUnit(trx, 'TP121', { commissionerate: '17', version: tp121 }),
    );

    const text = await exported(w);
    await expectUnchanged(text, 26);
    await second.reset();
    expect(await second.load(text)).toEqual(loaded(26, 0, 0));
    expect(await exported(second)).toBe(text);
    expect(await second.rows()).toEqual(await w.rows());
  });

  it('TC-R1-107-54 an old file is refused, or it puts an old name back', async () => {
    // (a) The old file does not have the new row.
    await addTd3();
    const before = await w.state();
    expect(await w.load(w.m0Text)).toEqual(failed('master_row_missing', 'TD3'));
    expect(await w.state()).toEqual(before);

    // (b) The old file has the old name: the load overwrites the work of the console.
    await w.seed();
    const version = await versionOf('districts', 'TD2');
    await w.asAdmin((trx) =>
      renameMasterRow(trx, 'districts', 'TD2', { nameEn: 'Nadia A', nameBn: 'নদিয়া', version }),
    );
    expect(await w.load(w.m0Text)).toEqual(loaded(0, 1, 20));
    expect(await w.rows()).toEqual(fileRows(JSON.parse(await exported(w)) as MasterFile));
    expect((await w.rows()).find((row) => row.code === 'TD2')?.nameEn).toBe('Nadia');
    const last = await withAdmin(w.world, CENTRAL, async (admin) => {
      const result = await admin.query<Record<string, unknown>>(
        'select table_name, operation, old_row, new_row from audit_change order by id desc limit 1',
      );
      return result.rows[0];
    });
    expect(last).toMatchObject({
      table_name: 'district',
      operation: 'UPDATE',
      old_row: { code: 'TD2', name_en: 'Nadia A' },
      new_row: { code: 'TD2', name_en: 'Nadia' },
    });
  });

  it('TC-R1-107-46 a change and a load wait for each other', async () => {
    // (a) A test connection holds the lock. The loader waits first, then the rename: PostgreSQL
    // gives the lock in this order, so the rename starts when the loader has ended.
    const version = await versionOf('districts', 'TD2');
    const [load, rename] = await withLogin(w.world, MIGRATOR, CENTRAL, async (client) => {
      await client.query('select pg_advisory_lock(7266, 1)');
      const first = w.load(withTd2('Nadia District'));
      first.catch(() => undefined);
      await w.untilLockWaiters(1);
      const next = w
        .asAdmin((trx) =>
          renameMasterRow(trx, 'districts', 'TD2', {
            nameEn: 'Nadia A',
            nameBn: 'নদিয়া',
            version,
          }),
        )
        .catch((caught: unknown) => caught);
      await w.untilLockWaiters(2);
      await client.query('select pg_advisory_unlock(7266, 1)');
      return Promise.all([first, next]);
    });
    expect(load).toEqual(loaded(0, 1, 20));
    expect(rename).toBeInstanceOf(MasterChangeError);
    expect(rename).toMatchObject({ code: 'master_changed' });
    expect(await w.rows()).toEqual(fileRows(withTd2('Nadia District')));

    // (b) An add in an open transaction holds the lock; the loader with the old file waits.
    await w.seed();
    const events = await loadEvents();
    const { result } = await w.asAdmin(async (trx) => {
      await addMasterRow(trx, 'districts', { code: 'TD3', parent: null, ...NAMES });
      // Not awaited here: the load ends only after this transaction.
      const waiting = w.load(w.m0Text);
      waiting.catch(() => undefined);
      await w.untilLockWaiters(1);
      return { result: waiting };
    });
    const added = await w.rows();
    expect(added.map((row) => row.code)).toContain('TD3');
    expect(await result).toEqual(failed('master_row_missing', 'TD3'));
    expect(await w.rows()).toEqual(added);
    expect(await loadEvents()).toBe(events);
  });
});
