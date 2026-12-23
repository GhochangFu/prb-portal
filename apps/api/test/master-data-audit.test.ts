// R1-107 (design §14, §16): the reason, the audit rows and the log of a change of the master data.
import { describe, expect, it } from 'vitest';
import {
  NAMES,
  REASON,
  changeEvents,
  goodCalls,
  masterChanges,
  masterTables,
  noWrite,
  reader,
  refused,
  useMasterWorld,
  type HoldWorld,
} from './master-data-world.js';
import { withMigrator } from './profile-locks.js';
import { IPA, eventsOf, expectActor, withBlockedAudit } from './staff-world.js';

const world = useMasterWorld();

type Json = Record<string, unknown>;

// The full rows of the 5 tables by `<table>/<code>`.
async function fullRows(w: HoldWorld): Promise<Map<string, Json>> {
  const rows = await masterTables(w);
  return new Map(
    rows.map((row) => [
      `${String(row.list)}/${String(row.code)}`,
      JSON.parse(String(row.row)) as Json,
    ]),
  );
}

describe('the audit of a change of the master data', () => {
  it('TC-R1-107-39 each change needs a reason of 1 to 1000 code points', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const calls = await goodCalls(sa1);
    await noWrite(w, async () => {
      for (const { path, body } of calls) {
        for (const [reason, status, error] of [
          [undefined, 422, 'reason_required'],
          [null, 422, 'reason_required'],
          ['', 422, 'reason_required'],
          ['   ', 422, 'reason_required'],
          ['ক'.repeat(1001), 422, 'reason_too_long'],
          ['Order\u000012', 400, 'bad_request'],
          [12, 400, 'bad_request'],
        ] as const) {
          refused(await sa1.post(path, { ...body, reason }), status, error);
        }
      }
    });
    const reason = 'ক'.repeat(1000);
    for (const { path, body, status } of calls) {
      const res = await sa1.post(path, { ...body, reason });
      expect(res.status, `${path} ${res.text}`).toBe(status);
    }
    expect((await changeEvents(w)).map((row) => row.reason)).toEqual(Array(4).fill(reason));
  });

  it('TC-R1-107-40 each change writes 1 audit event with the old and the new value', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const { row: td2 } = await sa1.detail('districts/TD2');
    const start = Date.now() - 60_000;
    const answers = [];
    for (const { path, body, status } of await goodCalls(sa1)) {
      const res = await sa1.post(path, body);
      expect(res.status, `${path} ${res.text}`).toBe(status);
      answers.push(res);
    }
    const events = await changeEvents(w);
    expect(events.map((row) => [row.action, row.object_id, row.old_value, row.new_value])).toEqual([
      [
        'master.add',
        'districts/TD3',
        null,
        {
          list: 'districts',
          code: 'TD3',
          parent: null,
          commissionerate: null,
          ...NAMES,
          nameBn: NAMES.nameBn.normalize('NFC'),
          active: true,
        },
      ],
      [
        'master.rename',
        'districts/TD2',
        { nameEn: td2.nameEn, nameBn: td2.nameBn },
        { nameEn: 'Nadia District', nameBn: 'নদিয়া জেলা'.normalize('NFC') },
      ],
      ['master.set_active', 'subdivisions/TS12', { active: true }, { active: false }],
      [
        'master.set_unit',
        'police-stations/TP121',
        { commissionerate: null },
        { commissionerate: '17' },
      ],
    ]);
    for (const [index, event] of events.entries()) {
      const res = answers[index];
      if (res === undefined) throw new Error('no answer');
      expectActor(event, sa1.seeded.account, IPA, res);
      expect(event).toMatchObject({
        actor_role: 'super_admin',
        object_type: 'master',
        reason: REASON,
      });
      expect((event.recorded_at as Date).getTime()).toBeGreaterThan(start);
    }
  });

  it('TC-R1-107-40 (codes) the event of a new police station has the codes of its parents', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    await sa1.add('police-stations', { code: 'TP113', parent: 'TS11', commissionerate: '17' });
    const [event] = await changeEvents(w);
    expect(event?.new_value).toMatchObject({ parent: 'TS11', commissionerate: '17' });
  });

  it('TC-R1-107-41 the triggers write 1 audit_change row for each change', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const before = await fullRows(w);
    const requests = [];
    for (const { path, body } of await goodCalls(sa1)) {
      requests.push((await sa1.post(path, body)).headers['x-request-id']);
    }
    const after = await fullRows(w);
    const changes = await masterChanges(w);
    const keys = ['district/TD3', 'district/TD2', 'subdivision/TS12', 'police_station/TP121'];
    expect(changes).toHaveLength(4);
    for (const [index, key] of keys.entries()) {
      const change = changes[index];
      expect(change, key).toMatchObject({
        table_name: key.split('/')[0],
        operation: index === 0 ? 'INSERT' : 'UPDATE',
        actor_id: sa1.seeded.account.id,
        actor_role: 'super_admin',
        reason: REASON,
        request_id: requests[index],
        db_user: 'prb_admin',
      });
      expect(change?.old_row, key).toEqual(before.get(key) ?? null);
      expect(change?.new_row, key).toEqual(after.get(key));
    }

    // A change with SQL is there too.
    await withMigrator(w, async (client) => {
      await client.query("update district set name_en = 'Nadia SQL' where code = 'TD2'");
    });
    const all = await masterChanges(w);
    expect(all).toHaveLength(5);
    expect(all[4]).toMatchObject({
      table_name: 'district',
      operation: 'UPDATE',
      actor_id: null,
      db_user: 'prb_migrator',
      old_row: { code: 'TD2', name_en: 'Nadia District' },
      new_row: { code: 'TD2', name_en: 'Nadia SQL' },
    });
    expect(await changeEvents(w)).toHaveLength(4);
  });

  it('TC-R1-107-42 the log has no reason and no name; no change without its audit row', async () => {
    const w = world();
    const sa1 = await reader(w, 'SA1');
    const version = await sa1.version('districts/TD2');
    const good = await sa1.post('districts/TD2/names', {
      nameEn: 'NAME-MARK-7',
      nameBn: 'নদিয়া জেলা',
      version,
      reason: 'REASON-MARK-7',
    });
    expect(good.status, good.text).toBe(200);
    const lines = eventsOf(sa1.m, 'master_data_changed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      action: 'master.rename',
      list: 'districts',
      code: 'TD2',
      requestId: good.headers['x-request-id'],
    });

    const next = await sa1.version('districts/TD2');
    const bad = await withBlockedAudit(w, 'master.rename', () =>
      noWrite(w, () =>
        sa1.post('districts/TD2/names', {
          nameEn: 'NAME-MARK-8',
          nameBn: 'নদিয়া',
          version: next,
          reason: 'REASON-MARK-8',
        }),
      ),
    );
    refused(bad, 500, 'internal_error');
    expect(bad.text).not.toMatch(/audit|district|insert|test:/i);
    const errors = eventsOf(sa1.m, 'master_data_admin_error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ requestId: bad.headers['x-request-id'] });
    expect(eventsOf(sa1.m, 'master_data_changed')).toHaveLength(1);
    expect(sa1.m.logs.text).not.toMatch(/REASON-MARK|NAME-MARK/);
  });
});
