// The masters loader (R1-12, planner decisions P3, P4 and P11): the command
// `masters load --file <path> --reason <text>` of @prb/profile, on a real PostgreSQL server.
import { createHash } from 'node:crypto';
import { checkAuditChain } from '@prb/audit';
import { MIGRATOR, withAdmin, withLogin } from '@prb/test-world';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MasterLoadError, loadMasters, parseMastersFile } from '../src/index.js';
import {
  CENTRAL,
  fileRows,
  startMastersWorld,
  type MasterFile,
  type MastersWorld,
  type RunResult,
} from './masters-world.js';

let w: MastersWorld;

beforeAll(async () => {
  w = await startMastersWorld();
});

afterAll(async () => {
  await w.stop();
});

function loaded(inserted: number, updated: number, unchanged: number): string {
  return JSON.stringify({ event: 'masters_loaded', inserted, updated, unchanged });
}

function failed(error: string, row: string | null): string {
  return JSON.stringify({ event: 'masters_load_failed', error, row });
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function expectFailure(result: RunResult, error: string, row: string | null): void {
  expect(result).toEqual({ code: 1, out: [], err: [failed(error, row)] });
}

// M1 of TC-R1-12-15: TP112 with a new nameBn, TP121 inactive, a new row TP113.
function m1(): MasterFile {
  const file = w.m0();
  const tp112 = file.policeStations.find((row) => row.code === 'TP112');
  const tp121 = file.policeStations.find((row) => row.code === 'TP121');
  if (tp112 === undefined || tp121 === undefined) throw new Error('M0 is not complete');
  tp112.nameBn = 'আসানসোল দক্ষিণ';
  tp121.active = false;
  file.policeStations.push({
    code: 'TP113',
    subdivisionCode: 'TS11',
    nameEn: 'Asansol (Central)',
    nameBn: 'আসানসোল (মধ্য)',
    active: true,
  });
  return file;
}

// M3 of TC-R1-12-19: TD2 with the nameEn "Nadia District".
function m3(): MasterFile {
  const file = w.m0();
  const td2 = file.districts.find((row) => row.code === 'TD2');
  if (td2 === undefined) throw new Error('M0 is not complete');
  td2.nameEn = 'Nadia District';
  return file;
}

// M5 of TC-R1-12-86: IN-AS with the nameBn অসম, IN-DL inactive, a new state IN-TR.
function m5(): MasterFile {
  const file = w.m0();
  const as = file.states.find((row) => row.code === 'IN-AS');
  const dl = file.states.find((row) => row.code === 'IN-DL');
  if (as === undefined || dl === undefined) throw new Error('M0 is not complete');
  as.nameBn = 'অসম';
  dl.active = false;
  file.states.push({ code: 'IN-TR', nameEn: 'Tripura', nameBn: 'ত্রিপুরা', active: true });
  return file;
}

// The MasterLoadError of fn, or the value that it returns.
function thrown(fn: () => unknown): unknown {
  try {
    return fn();
  } catch (error) {
    return error;
  }
}

interface EventRow {
  id: string;
  txid: string;
  action: string;
  actor_role: string;
  actor_id: string | null;
  ip: string | null;
  reason: string | null;
  object_type: string | null;
  object_id: string | null;
  new_value: unknown;
  request_id: string | null;
}

interface ChangeRow {
  table_name: string;
  operation: string;
  db_user: string;
  request_id: string | null;
  row_key: { code: string };
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
}

// The master.load events after the id, and the audit_change rows of each by txid.
async function newLoads(afterId: string): Promise<{ event: EventRow; changes: ChangeRow[] }[]> {
  return withAdmin(w.world, CENTRAL, async (admin) => {
    const events = await admin.query<EventRow>(
      "select id::text, txid::text, action, actor_role, actor_id, host(ip) as ip, reason, object_type, object_id, new_value, request_id from audit_event where id > $1::bigint and action = 'master.load' order by id",
      [afterId],
    );
    const result: { event: EventRow; changes: ChangeRow[] }[] = [];
    for (const event of events.rows) {
      const changes = await admin.query<ChangeRow>(
        'select table_name, operation, db_user, request_id, row_key, old_row, new_row from audit_change where txid = $1::bigint order by id',
        [event.txid],
      );
      result.push({ event, changes: changes.rows });
    }
    return result;
  });
}

async function lastEventId(): Promise<string> {
  return withAdmin(w.world, CENTRAL, async (admin) => {
    const result = await admin.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from audit_event',
    );
    return result.rows[0]?.id ?? '0';
  });
}

// Runs fn and expects that the master rows and the audit counts stay the same.
async function expectNoChange(fn: () => Promise<void>): Promise<void> {
  const rows = await w.rows();
  const counts = await w.counts();
  await fn();
  expect(await w.rows()).toEqual(rows);
  expect(await w.counts()).toEqual(counts);
}

// True when a session waits for the advisory lock of the masters (7266, 1).
async function loaderWaits(): Promise<boolean> {
  return withAdmin(w.world, CENTRAL, async (admin) => {
    const result = await admin.query<{ n: number }>(
      "select count(*)::int as n from pg_locks where locktype = 'advisory' and classid = 7266 and objid = 1 and objsubid = 2 and not granted",
    );
    return (result.rows[0]?.n ?? 0) > 0;
  });
}

async function waitUntilLoaderWaits(): Promise<void> {
  const end = Date.now() + 10_000;
  while (!(await loaderWaits())) {
    if (Date.now() > end) throw new Error('the loader does not wait for the lock');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('masters loader', () => {
  it('TC-R1-12-13 loads the 21 rows with 1 audit event', async () => {
    await w.reset();
    const before = await lastEventId();
    const path = await w.file(w.m0Text);

    const result = await w.run(['masters', 'load', '--file', path, '--reason', 'R1-12 test seed']);

    expect(result).toEqual({ code: 0, out: [loaded(21, 0, 0)], err: [] });
    const rows = await w.rows();
    expect(rows).toEqual(fileRows(w.m0()));
    const codesOf = (table: string) =>
      rows
        .filter((row) => row.table === table)
        .map((row) => row.code)
        .sort();
    expect(codesOf('state')).toEqual(['IN-AS', 'IN-DL', 'IN-LD', 'IN-WB']);
    expect(codesOf('commissionerate')).toEqual(['17', '19']);
    expect(
      Object.fromEntries(
        rows
          .filter((row) => row.table === 'police_station')
          .map((row) => [row.code, row.commissionerate]),
      ),
    ).toEqual({
      TP111: '17',
      TP112: '17',
      TP119: null,
      TP121: null,
      TP191: null,
      TP211: null,
      TP911: null,
    });
    const loads = await newLoads(before);
    expect(loads).toHaveLength(1);
    const [load] = loads;
    if (load === undefined) throw new Error('no event');
    expect(load.event).toMatchObject({
      action: 'master.load',
      actor_role: 'system',
      actor_id: null,
      ip: null,
      reason: 'R1-12 test seed',
      object_type: 'master',
      object_id: null,
      new_value: { file: sha256(w.m0Text), inserted: 21, updated: 0 },
    });
    expect(load.event.request_id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    // The R1-03 rule: for a login that is not prb_app, the trigger records only the database user
    // and the transaction (txid), not the request ID.
    expect(load.changes).toHaveLength(21);
    for (const change of load.changes) {
      expect(change).toMatchObject({ operation: 'INSERT', db_user: 'prb_migrator' });
      expect(change.request_id).toBeNull();
    }
    expect(load.changes.map((change) => change.row_key.code).sort()).toEqual(
      fileRows(w.m0())
        .map((row) => row.code)
        .sort(),
    );
    for (const table of ['audit_event', 'audit_change'] as const) {
      const check = await checkAuditChain({ url: w.world.appUrl, database: CENTRAL, table });
      expect(check.status).toBe('ok');
    }
  });

  it('TC-R1-12-14 a second load of the same file writes nothing', async () => {
    await w.seed();
    const times = await w.updatedAt();
    const counts = await w.counts();

    const result = await w.load(w.m0Text, 'R1-12 test seed');

    expect(result).toEqual({ code: 0, out: [loaded(0, 0, 21)], err: [] });
    expect(await w.updatedAt()).toEqual(times);
    expect(await w.counts()).toEqual(counts);
    expect(await w.rows()).toEqual(fileRows(w.m0()));
  });

  it('TC-R1-12-15 changes a name, makes a row inactive and adds a row', async () => {
    await w.seed();
    const before = await lastEventId();
    const path = await w.file(m1());

    const result = await w.run([
      'masters',
      'load',
      '--file',
      path,
      '--reason',
      'R1-12 test change',
    ]);

    expect(result).toEqual({ code: 0, out: [loaded(1, 2, 19)], err: [] });
    expect(await w.rows()).toEqual(fileRows(m1()));
    const loads = await newLoads(before);
    expect(loads).toHaveLength(1);
    const changes = loads[0]?.changes ?? [];
    expect(changes).toHaveLength(3);
    const byCode = new Map(changes.map((change) => [change.row_key.code, change]));
    expect(byCode.get('TP112')).toMatchObject({
      table_name: 'police_station',
      operation: 'UPDATE',
      old_row: { name_bn: 'আসানসোল (দক্ষিণ)' },
      new_row: { name_bn: 'আসানসোল দক্ষিণ' },
    });
    expect(byCode.get('TP121')).toMatchObject({
      table_name: 'police_station',
      operation: 'UPDATE',
      old_row: { active: true },
      new_row: { active: false },
    });
    expect(byCode.get('TP113')).toMatchObject({
      table_name: 'police_station',
      operation: 'INSERT',
      old_row: null,
      new_row: {
        code: 'TP113',
        subdivision_code: 'TS11',
        commissionerate_code: null,
        active: true,
      },
    });
    const rows = await w.rows();
    expect(rows.filter((row) => row.table === 'state')).toHaveLength(4);
    expect(rows.filter((row) => row.table === 'commissionerate')).toHaveLength(2);
    expect(rows.filter((row) => row.table === 'district')).toHaveLength(3);
    expect(rows.filter((row) => row.table === 'subdivision')).toHaveLength(5);
    expect(rows.filter((row) => row.table === 'police_station')).toHaveLength(8);
  });

  it('TC-R1-12-16 refuses an unknown parent, a changed parent and a missing row', async () => {
    await w.seed();
    const a = w.m0();
    a.policeStations.push({
      code: 'TP131',
      subdivisionCode: 'TS13',
      nameEn: 'New PS',
      nameBn: 'নতুন থানা',
      active: true,
    });
    const b = w.m0();
    const tp111 = b.policeStations.find((row) => row.code === 'TP111');
    if (tp111 !== undefined) tp111.subdivisionCode = 'TS12';
    const c = w.m0();
    const ts12 = c.subdivisions.find((row) => row.code === 'TS12');
    if (ts12 !== undefined) ts12.districtCode = 'TD2';
    const d = w.m0();
    d.policeStations = d.policeStations.filter((row) => row.code !== 'TP112');

    const cases: [MasterFile, string, string][] = [
      [a, 'master_parent_unknown', 'TP131'],
      [b, 'master_parent_changed', 'TP111'],
      [c, 'master_parent_changed', 'TS12'],
      [d, 'master_row_missing', 'TP112'],
    ];
    for (const [file, error, row] of cases) {
      await expectNoChange(async () => {
        expectFailure(await w.load(file), error, row);
      });
    }
  });

  it('TC-R1-12-17 refuses a bad file and a missing reason', async () => {
    await w.seed();
    const withTd2 = (change: (row: MasterFile['districts'][number]) => void): MasterFile => {
      const file = w.m0();
      const td2 = file.districts.find((row) => row.code === 'TD2');
      if (td2 === undefined) throw new Error('M0 is not complete');
      change(td2);
      return file;
    };
    const newDistrict = (code: string): MasterFile => {
      const file = w.m0();
      file.districts.push({ code, nameEn: 'New District', nameBn: 'নতুন জেলা', active: true });
      return file;
    };

    const a = w.m0();
    a.districts.push({ code: 'TD1', nameEn: 'Again', nameBn: 'আবার', active: true });
    const b = w.m0();
    const td1 = b.districts.find((row) => row.code === 'TD1');
    if (td1 !== undefined) td1.code = 'td1';
    const h = w.m0() as unknown as { districts: Record<string, unknown>[] };
    const hRow = h.districts[0];
    if (hRow !== undefined) hRow.pinCode = '713303';
    const j = w.m0() as unknown as { districts: Record<string, unknown>[] };
    const jRow = j.districts[1];
    if (jRow !== undefined) delete jRow.active;

    const refused: [MasterFile | string, string, string | null][] = [
      [a, 'master_duplicate', 'TD1'],
      [b, 'master_code_invalid', 'td1'],
      [newDistrict('ABCDEFGHIJKLMNOPQ'), 'master_code_invalid', null],
      [
        withTd2((row) => {
          row.nameEn = '';
        }),
        'master_name_invalid',
        'TD2',
      ],
      [
        withTd2((row) => {
          row.nameBn = 'ক'.repeat(101);
        }),
        'master_name_invalid',
        'TD2',
      ],
      [JSON.stringify(h), 'master_file_invalid', null],
      ['this is not JSON', 'master_file_invalid', null],
      [JSON.stringify(j), 'master_file_invalid', null],
    ];
    for (const [file, error, row] of refused) {
      await expectNoChange(async () => {
        expectFailure(await w.load(file), error, row);
      });
    }
    // (k) M0 with no --reason, and with a reason of only spaces.
    const path = await w.file(w.m0Text);
    await expectNoChange(async () => {
      expectFailure(await w.run(['masters', 'load', '--file', path]), 'reason_required', null);
      expectFailure(
        await w.run(['masters', 'load', '--file', path, '--reason', '   ']),
        'reason_required',
        null,
      );
    });

    // (d) a code of 16 characters: 1 row inserted.
    await w.seed();
    expect(await w.load(newDistrict('ABCDEFGHIJKLMNOP'))).toEqual({
      code: 0,
      out: [loaded(1, 0, 21)],
      err: [],
    });
    // (f) a nameEn of 100 code points: 1 row updated.
    await w.seed();
    const long = withTd2((row) => {
      row.nameEn = 'N'.repeat(100);
    });
    expect(await w.load(long)).toEqual({ code: 0, out: [loaded(0, 1, 20)], err: [] });
    expect(await w.rows()).toEqual(fileRows(long));
  });

  it('TC-R1-12-19 (a) the login prb_app cannot load', async () => {
    await w.seed();
    const text = JSON.stringify(m1());
    await expectNoChange(async () => {
      const error: unknown = await loadMasters(w.appDb, {
        fileText: text,
        reason: 'R1-12 test change',
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(MasterLoadError);
      expect(error).toMatchObject({ code: 'master_load_failed', row: null });
      expect((error as Error).cause).toBeUndefined();

      const path = await w.file(text);
      const result = await w.run(
        ['masters', 'load', '--file', path, '--reason', 'R1-12 test change'],
        w.world.appUrl,
      );
      expectFailure(result, 'master_load_failed', null);
    });
  });

  it('TC-R1-12-19 (lock) the loader waits for the advisory lock of the masters', async () => {
    const text = JSON.stringify(m1());
    for (const lock of ['exclusive', 'shared'] as const) {
      await w.seed();
      const rows = await w.rows();
      const counts = await w.counts();
      const result = await withLogin(w.world, MIGRATOR, CENTRAL, async (client) => {
        // The session form: the lock stays until the unlock. The shared form is the lock of an
        // address save (Task 11).
        if (lock === 'exclusive') await client.query('select pg_advisory_lock(7266, 1)');
        else await client.query('select pg_advisory_lock_shared(7266, 1)');
        const load = loadMasters(w.migratorDb, { fileText: text, reason: 'R1-12 test lock' });
        // No unhandled rejection while the test waits; the result is read below.
        load.catch(() => undefined);
        await waitUntilLoaderWaits();
        expect(await w.rows()).toEqual(rows);
        expect(await w.counts()).toEqual(counts);
        if (lock === 'exclusive') await client.query('select pg_advisory_unlock(7266, 1)');
        else await client.query('select pg_advisory_unlock_shared(7266, 1)');
        return load;
      });
      expect(result).toEqual({ inserted: 1, updated: 2, unchanged: 19 });
      expect(await w.rows()).toEqual(fileRows(m1()));
    }
  });

  it('TC-R1-12-19 (b) 2 loads at the same time never mix', async () => {
    const m1Rows = fileRows(m1());
    const m3Rows = fileRows(m3());
    for (let round = 0; round < 10; round += 1) {
      await w.seed();
      const before = await lastEventId();
      const [p1, p3] = await Promise.all([w.file(m1()), w.file(m3())]);

      const results = await Promise.allSettled([
        w.run(['masters', 'load', '--file', p1, '--reason', 'R1-12 test change']),
        w.run(['masters', 'load', '--file', p3, '--reason', 'R1-12 test change']),
      ]);

      let changed = 0;
      for (const [index, settled] of results.entries()) {
        expect(settled.status).toBe('fulfilled');
        if (settled.status !== 'fulfilled') continue;
        const result = settled.value;
        if (result.code === 0) {
          expect(result.err).toEqual([]);
          expect(result.out).toHaveLength(1);
          const line = JSON.parse(result.out[0] ?? '{}') as { inserted: number; updated: number };
          if (line.inserted + line.updated > 0) changed += 1;
        } else {
          expect(index).toBe(1);
          expectFailure(result, 'master_row_missing', 'TP113');
        }
      }
      const rows = await w.rows();
      expect([m1Rows, m3Rows]).toContainEqual(rows);
      expect(await newLoads(before)).toHaveLength(changed);
    }
  });

  it('TC-R1-12-86 loads a change of the states and refuses a bad state list', async () => {
    await w.seed();
    const before = await lastEventId();

    // (a) M5.
    expect(await w.load(m5(), 'R1-12 test change')).toEqual({
      code: 0,
      out: [loaded(1, 2, 19)],
      err: [],
    });
    expect(await w.rows()).toEqual(fileRows(m5()));
    const loads = await newLoads(before);
    expect(loads).toHaveLength(1);
    const changes = loads[0]?.changes ?? [];
    expect(changes).toHaveLength(3);
    const byCode = new Map(changes.map((change) => [change.row_key.code, change]));
    expect(byCode.get('IN-AS')).toMatchObject({
      table_name: 'state',
      operation: 'UPDATE',
      old_row: { name_bn: 'আসাম'.normalize('NFC') },
      new_row: { name_bn: 'অসম'.normalize('NFC') },
    });
    expect(byCode.get('IN-DL')).toMatchObject({
      table_name: 'state',
      operation: 'UPDATE',
      old_row: { active: true },
      new_row: { active: false },
    });
    expect(byCode.get('IN-TR')).toMatchObject({
      table_name: 'state',
      operation: 'INSERT',
      old_row: null,
      new_row: { code: 'IN-TR', name_en: 'Tripura', active: true },
    });

    // (b) to (j): each from the state after (a), M5 with 1 change.
    const change = (fn: (file: MasterFile) => void): MasterFile => {
      const file = m5();
      fn(file);
      return file;
    };
    const tr = (file: MasterFile) => {
      const row = file.states.find((item) => item.code === 'IN-TR');
      if (row === undefined) throw new Error('M5 is not complete');
      return row;
    };
    const noStates = m5() as unknown as Record<string, unknown>;
    delete noStates.states;
    const withKey = m5() as unknown as { states: Record<string, unknown>[] };
    const firstState = withKey.states[0];
    if (firstState !== undefined) firstState.districtCode = 'TD1';
    // (j): the file text has the 6 characters \ud800 (a JSON escape of a lone surrogate).
    const lone = JSON.stringify(
      change((file) => {
        tr(file).nameBn = 'ত্রিপুরা LONE';
      }),
    ).replace('LONE', '\\ud800');
    expect(lone).toContain('\\ud800');
    expect(lone).not.toContain('\ud800');

    const refused: [MasterFile | string, string, string | null][] = [
      [JSON.stringify(noStates), 'master_file_invalid', null],
      [
        change((file) => {
          file.states = file.states.filter((row) => row.code !== 'IN-WB');
        }),
        'master_wb_required',
        'IN-WB',
      ],
      [
        change((file) => {
          for (const row of file.states) if (row.code === 'IN-WB') row.active = false;
        }),
        'master_wb_required',
        'IN-WB',
      ],
      ...(
        [
          ['WB', 'WB'],
          ['in-wb', 'in-wb'],
          ['IN-wb', 'IN-wb'],
          ['IN_WB', null],
          ['IN-W', 'IN-W'],
          ['IN-WBX', 'IN-WBX'],
          ['IN-', 'IN-'],
          ['17', '17'],
        ] as const
      ).map(([code, row]): [MasterFile, string, string | null] => [
        change((file) => {
          file.states.push({ code, nameEn: 'Bad State', nameBn: 'ভুল রাজ্য', active: true });
        }),
        'master_code_invalid',
        row,
      ]),
      [
        change((file) => {
          file.states.push({ ...tr(file) });
        }),
        'master_duplicate',
        'IN-TR',
      ],
      [
        change((file) => {
          file.states = file.states.filter((row) => row.code !== 'IN-AS');
        }),
        'master_row_missing',
        'IN-AS',
      ],
      [JSON.stringify(withKey), 'master_file_invalid', null],
      [
        change((file) => {
          tr(file).nameEn = 'T'.repeat(101);
        }),
        'master_name_invalid',
        'IN-TR',
      ],
      [lone, 'master_name_invalid', 'IN-TR'],
    ];
    for (const [file, error, row] of refused) {
      await expectNoChange(async () => {
        expectFailure(await w.load(file), error, row);
      });
    }

    // (k) the file of (a) again.
    await expectNoChange(async () => {
      expect(await w.load(m5(), 'R1-12 test change')).toEqual({
        code: 0,
        out: [loaded(0, 0, 22)],
        err: [],
      });
    });
  });

  it('TC-R1-12-88 (file check) parseMastersFile checks a file with no database', () => {
    const lists = parseMastersFile(w.m0Text);
    expect(lists.state).toHaveLength(4);
    expect(lists.commissionerate).toHaveLength(2);
    expect(lists.district).toHaveLength(3);
    expect(lists.subdivision).toHaveLength(5);
    expect(lists.police_station).toHaveLength(7);
    expect(lists.police_station.find((row) => row.code === 'TP111')?.commissionerate).toBe('17');
    expect(lists.police_station.find((row) => row.code === 'TP121')?.commissionerate).toBeNull();

    const notJson = thrown(() => parseMastersFile('this is not JSON'));
    expect(notJson).toBeInstanceOf(MasterLoadError);
    expect(notJson).toMatchObject({ code: 'master_file_invalid', row: null });

    const noWb = w.m0();
    noWb.states = noWb.states.filter((row) => row.code !== 'IN-WB');
    const wb = thrown(() => parseMastersFile(JSON.stringify(noWb)));
    expect(wb).toBeInstanceOf(MasterLoadError);
    expect(wb).toMatchObject({ code: 'master_wb_required', row: 'IN-WB' });
  });

  it('TC-R1-12-104 (file check) the 2 code rules of the file', () => {
    expect(() => parseMastersFile(w.m0Text)).not.toThrow();

    const stateCode = w.m0();
    for (const row of stateCode.states) if (row.code === 'IN-AS') row.code = '17';
    const state = thrown(() => parseMastersFile(JSON.stringify(stateCode)));
    expect(state).toBeInstanceOf(MasterLoadError);
    expect(state).toMatchObject({ code: 'master_code_invalid' });

    const districtCode = w.m0();
    districtCode.districts.push({
      code: 'IN-WB',
      nameEn: 'New District',
      nameBn: 'নতুন জেলা',
      active: true,
    });
    const district = thrown(() => parseMastersFile(JSON.stringify(districtCode)));
    expect(district).toBeInstanceOf(MasterLoadError);
    expect(district).toMatchObject({ code: 'master_code_invalid' });
  });

  it('TC-R1-12-100 loads the commissionerate of a police station and refuses a bad one', async () => {
    const tableCounts = async (): Promise<Record<string, number>> => {
      const counts: Record<string, number> = {};
      for (const row of await w.rows()) counts[row.table] = (counts[row.table] ?? 0) + 1;
      return counts;
    };
    // No run deletes a row: after each run, each count is at or above the count after the seed.
    let seeded: Record<string, number> = {};
    const seed = async (): Promise<void> => {
      await w.seed();
      seeded = await tableCounts();
    };
    const noRowDeleted = async (): Promise<void> => {
      const counts = await tableCounts();
      for (const [table, count] of Object.entries(seeded)) {
        expect(counts[table] ?? 0, table).toBeGreaterThanOrEqual(count);
      }
    };
    const change = (fn: (file: MasterFile) => void): MasterFile => {
      const file = w.m0();
      fn(file);
      return file;
    };
    const station = (file: MasterFile, code: string) => {
      const row = file.policeStations.find((item) => item.code === code);
      if (row === undefined) throw new Error(`M0 has no ${code}`);
      return row;
    };
    const commissionerate = (file: MasterFile, code: string) => {
      const row = file.commissionerates.find((item) => item.code === code);
      if (row === undefined) throw new Error(`M0 has no ${code}`);
      return row;
    };
    const commissionerateOf = async (code: string): Promise<string | null | undefined> =>
      (await w.rows()).find((row) => row.table === 'police_station' && row.code === code)
        ?.commissionerate;

    // (a) M8.
    await seed();
    let before = await lastEventId();
    const m8 = change((file) => {
      station(file, 'TP121').commissionerateCode = '17';
      station(file, 'TP111').commissionerateCode = null;
    });
    expect(await w.load(m8)).toEqual({ code: 0, out: [loaded(0, 2, 19)], err: [] });
    expect(await w.rows()).toEqual(fileRows(m8));
    let loads = await newLoads(before);
    expect(loads).toHaveLength(1);
    let changes = loads[0]?.changes ?? [];
    expect(changes).toHaveLength(2);
    const byCode = new Map(changes.map((item) => [item.row_key.code, item]));
    expect(byCode.get('TP121')).toMatchObject({
      table_name: 'police_station',
      operation: 'UPDATE',
      old_row: { commissionerate_code: null },
      new_row: { commissionerate_code: '17' },
    });
    expect(byCode.get('TP111')).toMatchObject({
      table_name: 'police_station',
      operation: 'UPDATE',
      old_row: { commissionerate_code: '17' },
      new_row: { commissionerate_code: null },
    });
    await noRowDeleted();

    // (b) no key commissionerateCode in TP121.
    await seed();
    await expectNoChange(async () => {
      const file = change((item) => {
        delete station(item, 'TP121').commissionerateCode;
      });
      expect(JSON.stringify(station(file, 'TP121'))).not.toContain('commissionerateCode');
      expect(await w.load(file)).toEqual({ code: 0, out: [loaded(0, 0, 21)], err: [] });
    });
    await noRowDeleted();

    // (c) a new commissionerate 18, and TP211 names it.
    await seed();
    before = await lastEventId();
    const c = change((file) => {
      file.commissionerates.push({
        code: '18',
        nameEn: 'Test Commissionerate Eighteen',
        nameBn: 'পরীক্ষা কমিশনারেট আঠারো',
        active: true,
      });
      station(file, 'TP211').commissionerateCode = '18';
    });
    expect(await w.load(c)).toEqual({ code: 0, out: [loaded(1, 1, 20)], err: [] });
    expect(await w.rows()).toEqual(fileRows(c));
    const ids = await withAdmin(w.world, CENTRAL, async (admin) => {
      const result = await admin.query<{ id: string; table_name: string; operation: string }>(
        "select id::text, table_name, operation from audit_change where txid = (select txid from audit_event where id > $1::bigint and action = 'master.load' order by id limit 1) order by id",
        [before],
      );
      return result.rows;
    });
    expect(ids.map((row) => [row.table_name, row.operation])).toEqual([
      ['commissionerate', 'INSERT'],
      ['police_station', 'UPDATE'],
    ]);
    expect(BigInt(ids[0]?.id ?? '0')).toBeLessThan(BigInt(ids[1]?.id ?? '0'));
    await noRowDeleted();

    // (d) to (m): each from a new seed.
    const withCommissionerates = (fn: (rows: Record<string, unknown>[]) => void): string => {
      const file = w.m0() as unknown as Record<string, unknown> & {
        commissionerates: Record<string, unknown>[];
      };
      fn(file.commissionerates);
      return JSON.stringify(file);
    };
    const noCommissionerates = w.m0() as unknown as Record<string, unknown>;
    delete noCommissionerates.commissionerates;
    const numberCode = w.m0() as unknown as { policeStations: Record<string, unknown>[] };
    for (const row of numberCode.policeStations) {
      if (row.code === 'TP111') row.commissionerateCode = 17;
    }
    const refused: [string, MasterFile | string, string, string | null][] = [
      [
        '(d)',
        change((file) => {
          station(file, 'TP111').commissionerateCode = '18';
        }),
        'master_commissionerate_unknown',
        'TP111',
      ],
      [
        '(e)',
        change((file) => {
          station(file, 'TP121').commissionerateCode = '19';
        }),
        'master_commissionerate_inactive',
        'TP121',
      ],
      [
        '(f)',
        change((file) => {
          station(file, 'TP119').commissionerateCode = '19';
        }),
        'master_commissionerate_inactive',
        'TP119',
      ],
      [
        '(g)',
        change((file) => {
          commissionerate(file, '17').active = false;
        }),
        'master_commissionerate_inactive',
        'TP111',
      ],
      ['(h)', JSON.stringify(noCommissionerates), 'master_file_invalid', null],
      [
        '(i)',
        withCommissionerates((rows) => {
          const first = rows[0];
          if (first !== undefined) first.districtCode = 'TD1';
        }),
        'master_file_invalid',
        null,
      ],
      [
        '(j)',
        change((file) => {
          file.commissionerates.push({ ...commissionerate(file, '17') });
        }),
        'master_duplicate',
        '17',
      ],
      [
        '(k)',
        change((file) => {
          file.commissionerates = file.commissionerates.filter((row) => row.code !== '19');
        }),
        'master_row_missing',
        '19',
      ],
      ['(l)', JSON.stringify(numberCode), 'master_file_invalid', null],
      [
        '(m)',
        change((file) => {
          station(file, 'TP111').commissionerateCode = '';
        }),
        'master_commissionerate_unknown',
        'TP111',
      ],
    ];
    for (const [label, file, error, row] of refused) {
      await seed();
      await expectNoChange(async () => {
        const result = await w.load(file);
        expect(result.err, label).toHaveLength(1);
        expectFailure(result, error, row);
      });
      await noRowDeleted();
    }

    // (n) M9: 17 inactive, and no police station names it.
    await seed();
    before = await lastEventId();
    const m9 = change((file) => {
      commissionerate(file, '17').active = false;
      station(file, 'TP111').commissionerateCode = null;
      station(file, 'TP112').commissionerateCode = null;
    });
    expect(await w.load(m9)).toEqual({ code: 0, out: [loaded(0, 3, 18)], err: [] });
    const rows = await w.rows();
    expect(rows).toEqual(fileRows(m9));
    expect(rows.find((row) => row.table === 'commissionerate' && row.code === '17')?.active).toBe(
      false,
    );
    expect(rows.filter((row) => row.commissionerate === '17')).toEqual([]);
    expect(await commissionerateOf('TP111')).toBeNull();
    loads = await newLoads(before);
    changes = loads[0]?.changes ?? [];
    expect(changes).toHaveLength(3);
    await noRowDeleted();

    for (const table of ['audit_event', 'audit_change'] as const) {
      const check = await checkAuditChain({ url: w.world.appUrl, database: CENTRAL, table });
      expect(check.status).toBe('ok');
    }
  });

  it('TC-R1-12-105 nameBn is required and is not empty', async () => {
    const withRow = (
      list: 'states' | 'commissionerates' | 'districts' | 'policeStations',
      code: string,
      fn: (row: Record<string, unknown>) => void,
    ): string => {
      const file = w.m0() as unknown as Record<typeof list, Record<string, unknown>[]>;
      const row = file[list].find((item) => item.code === code);
      if (row === undefined) throw new Error(`M0 has no ${code}`);
      fn(row);
      return JSON.stringify(file);
    };
    const nameBn = (value: unknown) => (row: Record<string, unknown>) => {
      row.nameBn = value;
    };
    const refused: [string, string, string, string | null][] = [
      [
        '(a)',
        withRow('districts', 'TD2', (row) => {
          delete row.nameBn;
        }),
        'master_file_invalid',
        null,
      ],
      ['(b)', withRow('districts', 'TD2', nameBn(null)), 'master_file_invalid', null],
      ['(c)', withRow('districts', 'TD2', nameBn('')), 'master_name_invalid', 'TD2'],
      ['(d)', withRow('districts', 'TD2', nameBn('   ')), 'master_name_invalid', 'TD2'],
      ['(e)', withRow('states', 'IN-AS', nameBn('')), 'master_name_invalid', 'IN-AS'],
      ['(f)', withRow('commissionerates', '17', nameBn('')), 'master_name_invalid', '17'],
      ['(g)', withRow('policeStations', 'TP211', nameBn('\t')), 'master_name_invalid', 'TP211'],
      [
        'nameEn',
        withRow('districts', 'TD2', (row) => {
          row.nameEn = '  ';
        }),
        'master_name_invalid',
        'TD2',
      ],
    ];
    for (const [label, file, error, row] of refused) {
      await w.seed();
      await expectNoChange(async () => {
        const result = await w.load(file);
        expect(result.err, label).toHaveLength(1);
        expectFailure(result, error, row);
      });
    }

    // (h) the English name in nameBn.
    await w.seed();
    const before = await lastEventId();
    expect(await w.load(withRow('districts', 'TD2', nameBn('Nadia')))).toEqual({
      code: 0,
      out: [loaded(0, 1, 20)],
      err: [],
    });
    const loads = await newLoads(before);
    expect(loads).toHaveLength(1);
    const changes = loads[0]?.changes ?? [];
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      table_name: 'district',
      operation: 'UPDATE',
      row_key: { code: 'TD2' },
      old_row: { name_bn: 'নদিয়া'.normalize('NFC') },
      new_row: { name_bn: 'Nadia' },
    });

    // (j) after (h), M0 again.
    expect(await w.load(w.m0Text)).toEqual({ code: 0, out: [loaded(0, 1, 20)], err: [] });
    const stored = await withAdmin(w.world, CENTRAL, async (admin) => {
      const result = await admin.query<{ name_bn: string }>(
        "select name_bn from district where code = 'TD2'",
      );
      return result.rows[0]?.name_bn ?? '';
    });
    expect(Buffer.from(stored, 'utf8')).toEqual(Buffer.from('নদিয়া'.normalize('NFC'), 'utf8'));

    // (i) a nameBn of 1 code point.
    await w.seed();
    expect(await w.load(withRow('districts', 'TD2', nameBn('ন')))).toEqual({
      code: 0,
      out: [loaded(0, 1, 20)],
      err: [],
    });
  });

  it('TC-R1-12-103 (loader) codes are text: numeric IDs load, other forms do not', async () => {
    const m10 = (): MasterFile => {
      const file = w.m0();
      file.districts.push(
        {
          code: '17',
          nameEn: 'Test District Seventeen',
          nameBn: 'পরীক্ষা জেলা সতেরো',
          active: true,
        },
        {
          code: '017',
          nameEn: 'Test District Zero One Seven',
          nameBn: 'পরীক্ষা জেলা শূন্য এক সাত',
          active: true,
        },
      );
      file.subdivisions.push({
        code: '1701',
        districtCode: '17',
        nameEn: 'Test Subdivision',
        nameBn: 'পরীক্ষা মহকুমা',
        active: true,
      });
      file.policeStations.push({
        code: '170101',
        subdivisionCode: '1701',
        commissionerateCode: '17',
        nameEn: 'Test PS',
        nameBn: 'পরীক্ষা থানা',
        active: true,
      });
      return file;
    };

    // (a) M10.
    await w.seed();
    expect(await w.load(m10())).toEqual({ code: 0, out: [loaded(4, 0, 21)], err: [] });
    const rows = await w.rows();
    expect(rows).toEqual(fileRows(m10()));
    expect(
      rows
        .filter((row) => row.table === 'district' && (row.code === '17' || row.code === '017'))
        .map((row) => row.code)
        .sort(),
    ).toEqual(['017', '17']);

    // (k) to (o): M10 with 1 new district, each from the database after (a).
    const newDistrict = (code: unknown): string => {
      const file = m10() as unknown as { districts: Record<string, unknown>[] };
      file.districts.push({ code, nameEn: 'New District', nameBn: 'নতুন জেলা', active: true });
      return JSON.stringify(file);
    };
    const refused: [string, string, string | null][] = [
      [newDistrict(18), 'master_file_invalid', null],
      [newDistrict('1.7'), 'master_code_invalid', null],
      [newDistrict('-17'), 'master_code_invalid', '-17'],
      [newDistrict('১৭'), 'master_code_invalid', null],
      [newDistrict('17 '), 'master_code_invalid', null],
    ];
    for (const [file, error, row] of refused) {
      await expectNoChange(async () => {
        expectFailure(await w.load(file), error, row);
      });
    }

    // (p) a code of 16 digits.
    expect(await w.load(newDistrict('1234567890123456'))).toEqual({
      code: 0,
      out: [loaded(1, 0, 25)],
      err: [],
    });
  });
});
