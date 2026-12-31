// The new personal values through the API (R1-61, Task 4): TC-R1-61-37 to -41, -46, -47, -49 and
// -51.
import { checkAuditChain } from '@prb/audit';
import { describe, expect, it } from 'vitest';
import { eventsOf, expectError } from './account-world.js';
import {
  baseFieldNames,
  expectFieldErrors,
  expectNoChange,
  useProfileWorld,
  type ProfileWorld,
} from './profile-world.js';
import { PP, X30, X31, seedFull, seedOld, startAccount } from './legacy-fields-world.js';

const world = useProfileWorld();

const CENTRAL = 'prb_central';
const ACTION = 'profile.personal_update';
// The unmarried state of PA, version 5 (no husband's name).
const UNMARRIED = { maritalStatus: 'unmarried', husbandName: null } as const;

async function chainsOk(w: ProfileWorld): Promise<void> {
  await w.pg.link();
  for (const table of ['audit_event', 'audit_change'] as const) {
    const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
    expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
  }
}

function viewOf(res: { body: unknown }): {
  version: number;
  personal: Record<string, unknown>;
  pendingSections: string[];
} {
  return res.body as ReturnType<typeof viewOf>;
}

describe('the new personal values through the API', () => {
  it('TC-R1-61-37 saves the new values with audit and no value in the log', async () => {
    const w = world();
    const { c, id } = await startAccount(w);
    await seedOld(w, id);

    const res = await PP(w, 5, {
      maritalStatus: 'married',
      husbandName: 'Rahul Das',
      religion: 'hinduism',
    });
    expect(res.status).toBe(200);
    const view = viewOf(res);
    expect(view.version).toBe(6);
    expect(view.personal).toMatchObject({
      maritalStatus: 'married',
      husbandName: 'RAHUL DAS',
      religion: 'hinduism',
    });
    // R1-153: the marks are optional, so the old education is not pending.
    expect(view.pendingSections).toEqual([]);
    const row = await w.profileRow(id);
    expect(row).toMatchObject({
      marital_status: 'married',
      husband_name: 'RAHUL DAS',
      religion: 'hinduism',
      version: 6,
    });

    const events = await w.auditEvents(ACTION);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_role: 'candidate',
      object_id: id,
    });
    expect(events[0]?.old_value).toEqual({
      maritalStatus: null,
      husbandName: null,
      religion: null,
    });
    expect(events[0]?.new_value).toEqual({
      maritalStatus: 'married',
      husbandName: 'RAHUL DAS',
      religion: 'hinduism',
    });
    const changes = await w.auditChanges('candidate_profile');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ operation: 'UPDATE', request_id: events[0]?.request_id });
    await chainsOk(w);

    const lines = eventsOf(c, 'profile_updated');
    expect(lines).toHaveLength(1);
    const keys = [
      ...new Set([...baseFieldNames(c), 'event', 'accountId', 'section', 'result', 'requestId']),
    ];
    expect(Object.keys(lines[0] ?? {}).sort()).toStrictEqual(keys.sort());
    expect(lines[0]).toMatchObject({
      accountId: id,
      section: 'personal',
      result: 'changed',
      requestId: res.headers['x-request-id'],
    });
  });

  it('TC-R1-61-38 Rajbansi with OBC is refused', async () => {
    const w = world();
    const { id } = await startAccount(w);
    await seedOld(w, id);
    await expectNoChange(w, id, async () => {
      const res = await PP(w, 5, { maritalStatus: 'unmarried', community: 'rajbansi' });
      expectFieldErrors(res, [{ path: 'community', code: 'community_category' }]);
    });
    expect((await w.profileRow(id))?.version).toBe(5);
  });

  it('TC-R1-61-39 a category change away from SC with Rajbansi', async () => {
    const w = world();
    const { id } = await startAccount(w);
    await seedFull(w, id, { ...UNMARRIED, category: 'SC', community: 'rajbansi', version: 7 });
    await expectNoChange(w, id, async () => {
      expectFieldErrors(await PP(w, 7, { category: 'UR', community: 'rajbansi' }), [
        { path: 'community', code: 'community_category' },
      ]);
    });
    const res = await PP(w, 7, { category: 'UR', community: null });
    expect(res.status).toBe(200);
    expect(viewOf(res).version).toBe(8);
    const events = await w.auditEvents(ACTION);
    expect(events).toHaveLength(1);
    expect(events[0]?.old_value).toEqual({ category: 'SC', community: 'rajbansi' });
    expect(events[0]?.new_value).toEqual({ category: 'UR', community: null });
  });

  it('TC-R1-142-40 the OBC community: needed for OBC, 1 of the list, and refused for another category', async () => {
    const w = world();
    const { id } = await startAccount(w);
    await seedFull(w, id, UNMARRIED);
    await expectNoChange(w, id, async () => {
      expectFieldErrors(await PP(w, 5, { obcCommunity: null }), [
        { path: 'obcCommunity', code: 'required' },
      ]);
      expectFieldErrors(await PP(w, 5, { obcCommunity: 'not_in_list' }), [
        { path: 'obcCommunity', code: 'value_not_allowed' },
      ]);
      expectFieldErrors(await PP(w, 5, { category: 'SC', obcCommunity: 'sutradhar' }), [
        { path: 'obcCommunity', code: 'not_allowed' },
      ]);
    });
    const other = await PP(w, 5, { obcCommunity: 'sutradhar' });
    expect(other.status).toBe(200);
    expect((await w.profileRow(id))?.obc_community).toBe('sutradhar');
    const events = await w.auditEvents(ACTION);
    expect(events[events.length - 1]?.new_value).toEqual({ obcCommunity: 'sutradhar' });
    // Another category clears it.
    expect((await PP(w, 6, { category: 'SC', obcCommunity: null })).status).toBe(200);
    expect((await w.profileRow(id))?.obc_community).toBeNull();
  });

  it('TC-R1-61-40 religion other and its text', async () => {
    const w = world();
    const { id } = await startAccount(w);
    await seedFull(w, id, UNMARRIED);

    const one = await PP(w, 5, { religion: 'other', religionOther: 'Sarna' });
    expect(one.status).toBe(200);
    expect((await w.profileRow(id))?.religion_other).toBe('Sarna');
    const two = await PP(w, 6, { religion: 'other', religionOther: X30 });
    expect(two.status).toBe(200);
    expect((await w.profileRow(id))?.religion_other).toBe(X30);

    await expectNoChange(w, id, async () => {
      expectFieldErrors(await PP(w, 7, { religion: 'other', religionOther: X31 }), [
        { path: 'religionOther', code: 'too_long' },
      ]);
      expectFieldErrors(await PP(w, 7, { religion: 'hinduism', religionOther: 'Sarna' }), [
        { path: 'religionOther', code: 'not_allowed' },
      ]);
      expectFieldErrors(await PP(w, 7, { religion: 'other', religionOther: null }), [
        { path: 'religionOther', code: 'required' },
      ]);
    });

    const six = await PP(w, 7, { religion: 'hinduism', religionOther: null });
    expect(six.status).toBe(200);
    const row = await w.profileRow(id);
    expect(row).toMatchObject({ religion: 'hinduism', religion_other: null });
  });

  it('TC-R1-61-41 the husband name in Bengali', async () => {
    const w = world();
    const { id } = await startAccount(w);
    await seedFull(w, id, UNMARRIED);
    const nfc = 'রাহুল দাস';

    await expectNoChange(w, id, async () => {
      expectFieldErrors(await PP(w, 5, { maritalStatus: 'unmarried', husbandName: 'Rahul Das' }), [
        { path: 'husbandName', code: 'not_allowed' },
      ]);
    });
    const two = await PP(w, 5, { maritalStatus: 'married', husbandName: nfc.normalize('NFD') });
    expect(two.status).toBe(200);
    const stored = (await w.profileRow(id))?.husband_name;
    expect(Buffer.from(String(stored), 'utf8')).toEqual(Buffer.from(nfc, 'utf8'));
    expect(viewOf(two).personal.husbandName).toBe(nfc);

    await expectNoChange(w, id, async () => {
      expectFieldErrors(await PP(w, 6, { maritalStatus: 'married', husbandName: 'রাহুল Das' }), [
        { path: 'husbandName', code: 'name_mixed_script' },
      ]);
    });
    const four = await PP(w, 6, { maritalStatus: 'unmarried', husbandName: null });
    expect(four.status).toBe(200);
    expect((await w.profileRow(id))?.husband_name).toBeNull();
  });

  it('TC-R1-61-46 a repeated save writes nothing', async () => {
    const w = world();
    const { c, id } = await startAccount(w);
    await seedOld(w, id);
    const changes = { maritalStatus: 'married', husbandName: 'Rahul Das', religion: 'hinduism' };
    const first = await PP(w, 5, changes);
    expect(first.status).toBe(200);

    await expectNoChange(w, id, async () => {
      const again = await PP(w, 5, changes);
      expect(again.status).toBe(200);
      expect(viewOf(again).version).toBe(6);
      expect(again.body).toEqual(first.body);
    });
    const lines = eventsOf(c, 'profile_updated');
    expect(lines.map((line) => line.result)).toEqual(['changed', 'unchanged']);
  });

  it('TC-R1-61-47 2 saves at the same time: 1 wins, 1 gets 409', async () => {
    const w = world();
    const { id } = await startAccount(w);
    for (let run = 0; run < 20; run += 1) {
      await seedFull(w, id, { ...UNMARRIED, version: 9 });
      const before = await w.auditCounts();
      const answers = await Promise.all([
        PP(w, 9, { religion: 'islam' }),
        PP(w, 9, { religion: 'christianity' }),
      ]);
      expect(answers.map((res) => res.status).sort(), `run ${String(run)}`).toStrictEqual([
        200, 409,
      ]);
      const won = answers.find((res) => res.status === 200);
      const lost = answers.find((res) => res.status === 409);
      if (won === undefined || lost === undefined) throw new Error('no 200 or no 409');
      expectError(lost, 409, 'profile_changed');
      expect(viewOf(won).version).toBe(10);
      expect((await w.profileRow(id))?.religion).toBe(viewOf(won).personal.religion);
      const after = await w.auditCounts();
      expect(after.event - before.event).toBe(1);
    }
    await chainsOk(w);
  });

  it('TC-R1-61-49 the text values are parameters', async () => {
    const w = world();
    const { id, cookie } = await startAccount(w);
    await seedFull(w, id, UNMARRIED);
    const tables = async (): Promise<number> =>
      w.central(async (client) => {
        const result = await client.query<{ n: number }>(
          "select count(*)::int as n from information_schema.tables where table_schema = 'public'",
        );
        return result.rows[0]?.n ?? 0;
      });
    const profiles = async (): Promise<number> =>
      w.central(async (client) => {
        const result = await client.query<{ n: number }>(
          'select count(*)::int as n from candidate_profile',
        );
        return result.rows[0]?.n ?? 0;
      });
    const tablesBefore = await tables();
    const profilesBefore = await profiles();
    const injection = "x');drop table t;--";

    const res = await PP(w, 5, {
      religion: 'other',
      religionOther: injection,
      maritalStatus: 'married',
      husbandName: "D'SOUZA",
    });
    expect(res.status).toBe(200);
    const row = await w.profileRow(id);
    expect(row).toMatchObject({ religion_other: injection, husband_name: "D'SOUZA" });

    const items = [
      {
        level: 'madhyamik',
        board: 'WBBSE',
        year: 2019,
        rollNumber: null,
        marks: null,
        grade: "A';--",
      },
      {
        level: 'higher_secondary',
        board: 'WBCHSE',
        year: 2021,
        rollNumber: null,
        marks: 60,
        grade: null,
      },
    ];
    const edu = await w.put('education', cookie, { version: 6, items });
    expect(edu.status).toBe(200);
    expect((await w.profileRow(id))?.education).toStrictEqual(items);
    expect(await tables()).toBe(tablesBefore);
    expect(await profiles()).toBe(profilesBefore);
  });

  it('TC-R1-61-51 an error shows no value and no technical detail', async () => {
    const w = world();
    const { id } = await startAccount(w);
    await seedFull(w, id, UNMARRIED);
    const res = await PP(w, 5, { religion: 'other', religionOther: X31 });
    expect(res.status).toBe(422);
    expect(Object.keys(res.body as object).sort()).toEqual(['error', 'fields', 'requestId']);
    for (const text of [X31, 'at ', 'select', 'religion_other']) {
      expect(res.text).not.toContain(text);
    }
  });
});
