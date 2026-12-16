// The body of an unlink (R1-50 P3): a reason code of a closed list and a free text of 1 to 1000
// code points. The global ValidationPipe refuses each other key and each value that is not a
// string (400). The accounts, the actor and the status come only from the server.
import { describe, expect, it } from 'vitest';
import { dg, useDuplicateWorld } from './duplicate-world.js';
import { expectError } from './staff-world.js';
import {
  U1,
  UL1,
  entryRow,
  expectUnchanged,
  linkOf,
  linkRows,
  linkedWorld,
  one,
  same,
  session,
  ub,
  unlinkEvents,
} from './unlink-world.js';

const world = useDuplicateWorld();

const SQL_TEXT = "x'); DROP TABLE candidate_link;--";
const BENGALI_REASON = 'ভিন্ন ব্যক্তি: ভিন্ন ছবি ও ভিন্ন ঠিকানা';

describe('the body of an unlink', () => {
  it('TC-R1-50-16 a reason code that is not in the list is refused', async () => {
    const w = world();
    const { m, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const e12 = await e('C1', 'C2');
    const cookie = session(sessions, 'PA1').cookie;

    await expectUnchanged(w, async () => {
      // (a) to (g)
      for (const body of [
        { reason: U1 },
        { reasonCode: null, reason: U1 },
        { reasonCode: '', reason: U1 },
        { reasonCode: 'DIFFERENT_PERSON', reason: U1 },
        { reasonCode: 'different_person ', reason: U1 },
        { reasonCode: 'merge', reason: U1 },
        { reasonCode: 'open', reason: U1 },
      ]) {
        expectError(await ub(m, e12, body, { cookie }), 422, 'reason_code_invalid');
      }
      // (h), (i)
      for (const body of [
        { reasonCode: 1, reason: U1 },
        { reasonCode: ['other'], reason: U1 },
      ]) {
        expectError(await ub(m, e12, body, { cookie }), 400, 'bad_request');
      }
      // (j) The code is checked first.
      expectError(await ub(m, e12, { reason: '' }, { cookie }), 422, 'reason_code_invalid');
    });
  });

  it('TC-R1-50-17 an unlink needs a reason text', async () => {
    const w = world();
    const { m, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const e12 = await e('C1', 'C2');
    const cookie = session(sessions, 'PA1').cookie;
    const reasonCode = 'different_person';

    await expectUnchanged(w, async () => {
      for (const body of [
        { reasonCode },
        { reasonCode, reason: null },
        { reasonCode, reason: '' },
        { reasonCode, reason: '   ' },
        { reasonCode, reason: '\t\n ' },
        { reasonCode, reason: ' ' },
      ]) {
        expectError(await ub(m, e12, body, { cookie }), 422, 'reason_required');
      }
    });
  });

  it('TC-R1-50-18 the reason has 1 to 1000 code points', async () => {
    const w = world();
    const { m, sessions, e } = await linkedWorld(
      w,
      ['C1', 'C2', 'C10', 'C11'],
      [
        ['C1', 'C2'],
        ['C1', 'C10'],
        ['C1', 'C11'],
        ['C2', 'C10'],
        ['C2', 'C11'],
      ],
    );
    const cookie = session(sessions, 'PA1').cookie;
    const accepted: [string, string][] = [
      [await e('C1', 'C2'), 'x'],
      [await e('C1', 'C10'), 'a'.repeat(1000)],
      [await e('C1', 'C11'), 'কি'.repeat(500)],
      [await e('C2', 'C10'), '😀'.repeat(1000)],
    ];
    const e211 = await e('C2', 'C11');

    // (a) to (d)
    for (const [id, reason] of accepted) {
      expect((await ub(m, id, { reasonCode: 'other', reason }, { cookie })).status).toBe(200);
      same((await linkOf(w, id))?.unlink_reason, reason);
      same((await entryRow(w, id))?.decision_reason, reason);
      same((await unlinkEvents(w, id))[0]?.reason, reason);
    }
    // (e) to (g)
    await expectUnchanged(w, async () => {
      for (const reason of ['a'.repeat(1001), 'কি'.repeat(501)]) {
        expectError(
          await ub(m, e211, { reasonCode: 'other', reason }, { cookie }),
          422,
          'reason_too_long',
        );
      }
      expectError(
        await ub(m, e211, { reasonCode: 'other', reason: 'a'.repeat(4001) }, { cookie }),
        400,
        'bad_request',
      );
    });
  });

  it('TC-R1-50-19 a reason with SQL text and a reason in Bengali are only data', async () => {
    const w = world();
    const { m, pu4, sessions, made, e } = await linkedWorld(
      w,
      ['C1', 'C2', 'C8', 'C9'],
      [
        ['C1', 'C2'],
        ['C8', 'C9'],
      ],
    );
    const cookie = session(sessions, 'PA1').cookie;
    const e12 = await e('C1', 'C2');
    const e89 = await e('C8', 'C9');
    const namesOf = async () =>
      ((await dg(m, e89, { cookie: pu4.cookie })).body as { accounts: { name: string }[] }).accounts
        .map((account) => account.name)
        .sort();
    const namesBefore = await namesOf();

    const a = await ub(m, e12, { reasonCode: 'other', reason: SQL_TEXT }, { cookie });
    const b = await ub(
      m,
      e89,
      { reasonCode: 'different_person', reason: BENGALI_REASON },
      { cookie },
    );

    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const table = await w.central(
      async (c) =>
        (
          await c.query<{ name: string | null }>(
            "select to_regclass('public.candidate_link')::text as name",
          )
        ).rows[0]?.name,
    );
    expect(table).toBe('candidate_link');
    expect(await linkRows(w)).toHaveLength(2);
    same((await linkOf(w, e12))?.unlink_reason, SQL_TEXT);
    same((await linkOf(w, e89))?.unlink_reason, BENGALI_REASON);
    same((await entryRow(w, e12))?.decision_reason, SQL_TEXT);
    same((await entryRow(w, e89))?.decision_reason, BENGALI_REASON);
    same((await unlinkEvents(w, e12))[0]?.reason, SQL_TEXT);
    same((await unlinkEvents(w, e89))[0]?.reason, BENGALI_REASON);
    const read = await dg(m, e89, { cookie: pu4.cookie });
    expect(read.status).toBe(200);
    // R1-26 (planner decision D10): the reason of the unlink is in unlink; decision is the confirm.
    same((read.body as { unlink: { reason: string } }).unlink.reason, BENGALI_REASON);
    const names = await namesOf();
    expect(names).toStrictEqual(namesBefore);
    expect(names).toStrictEqual(
      [one(made, 'C8').account.name, one(made, 'C9').account.name].sort(),
    );
    expect(names).toStrictEqual(
      ['অনন্যা মণ্ডল'.normalize('NFC'), 'অনন্যা মন্ডল'.normalize('NFC')].sort(),
    );
    for (const text of [a.text, b.text, m.logs.text]) expect(text).not.toContain('DROP TABLE');
  });

  it('TC-R1-50-21 the body cannot name the accounts, the actor or the status', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const c5 = await w.candidate('C5', { saved: false });
    const sa1 = await w.staff('SA1');
    const pa1 = session(sessions, 'PA1');
    const cookie = pa1.cookie;
    const e12 = await e('C1', 'C2');
    const u5 = c5.account.id;
    const linkId = (await linkOf(w, e12))?.id;

    await expectUnchanged(w, async () => {
      // (a) to (f)
      for (const more of [
        { accountA: u5 },
        { accounts: [one(made, 'C1').account.id, u5] },
        { unlinkedBy: sa1.account.id },
        { status: 'open' },
        { stillLinked: true },
        { linkId },
      ]) {
        expectError(await ub(m, e12, { ...UL1, ...more }, { cookie }), 400, 'bad_request');
      }
      // (g)
      const broken = await ub(m, e12, '{reasonCode:', {
        cookie,
        headers: { 'Content-Type': 'application/json' },
      });
      expectError(broken, 400, 'bad_request');
    });
    // (h)
    const res = await ub(m, e12, UL1, { cookie, headers: { 'X-Staff-Id': sa1.account.id } });

    expect(res.status).toBe(200);
    expect((await linkOf(w, e12))?.unlinked_by).toBe(pa1.seeded.account.id);
    expect((await entryRow(w, e12))?.decided_by).toBe(pa1.seeded.account.id);
    expect((await unlinkEvents(w, e12))[0]?.actor_id).toBe(pa1.seeded.account.id);
    expect(JSON.stringify([await linkRows(w), await w.entries()])).not.toContain(u5);
  });
});
