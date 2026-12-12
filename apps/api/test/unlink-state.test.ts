// The state of the entry of an unlink (R1-50 P4): only an entry with an active link can be
// unlinked (else 404 or 409), a repeated unlink changes nothing, 2 unlinks at the same time give
// the result of 2 unlinks one after the other, and the unlink of the link and of the entry is 1
// change.
import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  R1,
  dd,
  loggedIn,
  useDuplicateWorld,
  type Candidate,
  type DuplicateWorld,
} from './duplicate-world.js';
import { expectError } from './staff-world.js';
import {
  U1,
  UL1,
  at50,
  entryRow,
  expectUnchanged,
  iso50,
  isoOf,
  linkOf,
  linkRows,
  linkedWorld,
  lk,
  one,
  session,
  ub,
  unlinkEvents,
} from './unlink-world.js';
import { expectNotInText } from './helpers.js';

const world = useDuplicateWorld();

const ROUNDS = 20;

// A new account that matches the other accounts of the round (no profile: no work item).
function person(w: DuplicateWorld, mobile: string): Promise<Candidate> {
  return w.register({ name: 'ANANYA MONDAL', dateOfBirth: '2003-08-14', mobile });
}

async function setReasonRight(w: DuplicateWorld, grant: boolean): Promise<void> {
  await w.central((c) =>
    grant
      ? c.query('grant update (unlink_reason) on public.candidate_link to prb_app')
      : c.query('revoke update (unlink_reason) on public.candidate_link from prb_app'),
  );
}

// The UPDATE right of prb_app on the decision reason of the entry (0010). Without it, the update of
// the entry (the step after the update of the link) fails.
async function setDecisionRight(w: DuplicateWorld, grant: boolean): Promise<void> {
  await w.central((c) =>
    grant
      ? c.query('grant update (decision_reason) on public.duplicate_entry to prb_app')
      : c.query('revoke update (decision_reason) on public.duplicate_entry from prb_app'),
  );
}

describe('the state of the entry of an unlink', () => {
  it('TC-R1-50-22 the entry ID of the path of an unlink', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const e12 = await e('C1', 'C2');
    const cookie = session(sessions, 'PA1').cookie;
    const lid = String((await linkOf(w, e12))?.id);

    await expectUnchanged(w, async () => {
      // (a) to (c)
      for (const id of [randomUUID(), one(made, 'C1').account.id, lid]) {
        expectError(await ub(m, id, UL1, { cookie }), 404, 'duplicate_not_found');
      }
      // (d) to (f)
      for (const id of ['abc', encodeURIComponent("1' OR '1'='1"), 'a'.repeat(37)]) {
        const res = await ub(m, id, UL1, { cookie });
        expectError(res, 400, 'bad_request');
        expect(res.text).not.toContain("'1'='1");
      }
    });
    // (g)
    const res = await ub(m, e12.toUpperCase(), UL1, { cookie });

    expect(res.status).toBe(200);
    expect((res.body as { id: string }).id).toBe(e12);
    expect((await unlinkEvents(w)).map((row) => row.object_id)).toStrictEqual([e12]);
    const lines = m.logs.lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.event === 'duplicate_unlinked');
    expect(lines.map((line) => line.entryId)).toStrictEqual([e12]);
  });

  it('TC-R1-50-23 an open entry cannot be unlinked, and a PRB user can still decide it', async () => {
    const w = world();
    const { m, pu4, sessions, e } = await linkedWorld(w, ['C1', 'C2'], []);
    const e12 = await e('C1', 'C2');
    const pa1 = session(sessions, 'PA1');

    await expectUnchanged(w, async () => {
      expectError(await ub(m, e12, UL1, { cookie: pa1.cookie }), 409, 'duplicate_not_linked');
    });
    expect(await entryRow(w, e12)).toMatchObject({
      status: 'open',
      decided_at: null,
      decided_by: null,
      decision_reason: null,
    });
    expect(await linkRows(w)).toStrictEqual([]);
    const res = await dd(m, e12, { decision: 'duplicate', reason: R1 }, { cookie: pu4.cookie });
    expect(res.status).toBe(200);
  });

  it('TC-R1-50-24 a not_duplicate decision of R1-08 cannot be unlinked', async () => {
    const w = world();
    const { m, pu4, sessions, e } = await linkedWorld(w, ['C1', 'C2'], []);
    const e12 = await e('C1', 'C2');
    const pa1 = session(sessions, 'PA1');
    const decided = await dd(
      m,
      e12,
      { decision: 'not_duplicate', reason: R1 },
      { cookie: pu4.cookie },
    );
    expect(decided.status).toBe(200);

    await expectUnchanged(w, async () => {
      expectError(await ub(m, e12, UL1, { cookie: pa1.cookie }), 409, 'duplicate_not_linked');
    });
    expect(await entryRow(w, e12)).toMatchObject({
      status: 'not_duplicate',
      decided_by: pu4.seeded.account.id,
      decision_reason: R1,
    });
    expect(await linkRows(w)).toStrictEqual([]);
  });

  it('TC-R1-50-25 a repeated unlink gets 409 and changes nothing', async () => {
    const w = world();
    const { m, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']], []);
    const e12 = await e('C1', 'C2');
    at50(w, 900);
    const pa1 = await loggedIn(w, 'PA1', m);
    const sa1 = await loggedIn(w, 'SA1', m);

    // (a)
    expect((await ub(m, e12, UL1, { cookie: pa1.cookie })).status).toBe(200);
    expectError(await ub(m, e12, UL1, { cookie: pa1.cookie }), 409, 'duplicate_not_linked');
    // (b)
    at50(w, 960);
    expectError(
      await ub(m, e12, { reasonCode: 'other', reason: 'Second try' }, { cookie: sa1.cookie }),
      409,
      'duplicate_not_linked',
    );

    const link = await linkOf(w, e12);
    expect(isoOf(link?.unlinked_at)).toBe(iso50(900));
    expect(link).toMatchObject({
      unlinked_by: pa1.seeded.account.id,
      unlink_reason_code: 'different_person',
      unlink_reason: U1,
    });
    const entry = await entryRow(w, e12);
    expect(isoOf(entry?.decided_at)).toBe(iso50(900));
    expect(entry).toMatchObject({ decided_by: pa1.seeded.account.id, decision_reason: U1 });
    expect(await unlinkEvents(w)).toHaveLength(1);
  });

  it('TC-R1-50-26 2 unlinks of 1 entry at the same time: 1 wins', async () => {
    const w = world();
    at50(w, 0);
    const pu4 = await w.staff('PU4');
    const pa1 = await loggedIn(w, 'PA1');
    const m = pa1.m;
    const sa1 = await loggedIn(w, 'SA1', m);
    const second = { reasonCode: 'wrong_decision', reason: 'Wrong confirm' };
    const answers: string[] = [];

    for (let round = 0; round < ROUNDS; round += 1) {
      const n = String(round).padStart(2, '0');
      const x = await person(w, `98765410${n}`);
      const y = await person(w, `98765420${n}`);
      const id = await w.seedEntry(x, y, { status: 'duplicate', decidedBy: pu4 });

      const [first, other] = await Promise.all([
        ub(m, id, UL1, { cookie: pa1.cookie }),
        ub(m, id, second, { cookie: sa1.cookie }),
      ]);
      answers.push(first.text, other.text);
      const pairs = [
        { res: first, body: UL1, actor: pa1.seeded.account.id },
        { res: other, body: second, actor: sa1.seeded.account.id },
      ];
      expect(pairs.map((pair) => pair.res.status).sort()).toStrictEqual([200, 409]);
      const winner = pairs.find((pair) => pair.res.status === 200);
      const loser = pairs.find((pair) => pair.res.status === 409);
      if (winner === undefined || loser === undefined) throw new Error('no winner');
      expectError(loser.res, 409, 'duplicate_not_linked');
      expect(await linkOf(w, id)).toMatchObject({
        unlinked_by: winner.actor,
        unlink_reason_code: winner.body.reasonCode,
        unlink_reason: winner.body.reason,
      });
      expect(await entryRow(w, id)).toMatchObject({
        status: 'not_duplicate',
        decided_by: winner.actor,
        decision_reason: winner.body.reason,
      });
      const events = await unlinkEvents(w, id);
      expect(events).toHaveLength(1);
      expect(events[0]?.actor_id).toBe(winner.actor);
    }
    const text = `${answers.join('\n')}\n${m.logs.text}`;
    for (const word of ['23505', '23514', '40001', 'deadlock']) expectNotInText(text, word);
  });

  it('TC-R1-50-27 2 unlinks of 1 triangle at the same time give the result of 2 unlinks one after the other', async () => {
    const w = world();
    at50(w, 0);
    const pu4 = await w.staff('PU4');
    const pa1 = await loggedIn(w, 'PA1');
    const m = pa1.m;
    const sa1 = await loggedIn(w, 'SA1', m);
    const answers: request.Response[] = [];

    for (let round = 0; round < ROUNDS; round += 1) {
      const n = String(round).padStart(2, '0');
      const a = await person(w, `98765430${n}`);
      const b = await person(w, `98765440${n}`);
      const d = await person(w, `98765450${n}`);
      const options = { status: 'duplicate', decidedBy: pu4 } as const;
      const eAB = await w.seedEntry(a, b, options);
      const eBD = await w.seedEntry(b, d, options);
      await w.seedEntry(a, d, options);

      const both = await Promise.all([
        ub(m, eAB, UL1, { cookie: pa1.cookie }),
        ub(m, eBD, UL1, { cookie: sa1.cookie }),
      ]);
      answers.push(...both);

      expect(both.map((res) => res.status)).toStrictEqual([200, 200]);
      expect(
        both.map((res) => (res.body as { stillLinked: boolean }).stillLinked).sort(),
      ).toStrictEqual([false, true]);
      expect(await lk(w, a)).toStrictEqual([d.account.id]);
      expect(await lk(w, d)).toStrictEqual([a.account.id]);
      expect(await lk(w, b)).toStrictEqual([]);
    }
    const text = `${answers.map((res) => res.text).join('\n')}\n${m.logs.text}`;
    for (const word of ['40P01', 'deadlock']) expect(text).not.toContain(word);
  });

  it('TC-R1-50-28 the unlink of the link and of the entry is 1 change', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const e12 = await e('C1', 'C2');
    const pa1 = session(sessions, 'PA1');

    await setReasonRight(w, false);
    try {
      await expectUnchanged(w, async () => {
        expectError(await ub(m, e12, UL1, { cookie: pa1.cookie }), 500, 'internal_error');
      });
    } finally {
      await setReasonRight(w, true);
    }

    expect((await entryRow(w, e12))?.status).toBe('duplicate');
    expect(await linkOf(w, e12)).toMatchObject({
      unlinked_at: null,
      unlinked_by: null,
      unlink_reason_code: null,
      unlink_reason: null,
    });
    expect(await lk(w, one(made, 'C1'))).toStrictEqual([one(made, 'C2').account.id]);
    const errors = m.logs.lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.event === 'duplicate_admin_error');
    expect(errors).toHaveLength(1);
    expect(m.logs.text).not.toContain(U1);
    w.expectNoPersonalData(m.logs.text);
    expect((await ub(m, e12, UL1, { cookie: pa1.cookie })).status).toBe(200);
    expect(await unlinkEvents(w)).toHaveLength(1);
  });

  it('TC-R1-50-28 (later step) an error after the update of the link rolls the link back', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const e12 = await e('C1', 'C2');
    const pa1 = session(sessions, 'PA1');

    // The update of the link succeeds; the update of the entry fails (42501).
    await setDecisionRight(w, false);
    try {
      await expectUnchanged(w, async () => {
        expectError(await ub(m, e12, UL1, { cookie: pa1.cookie }), 500, 'internal_error');
      });
    } finally {
      await setDecisionRight(w, true);
    }

    expect((await entryRow(w, e12))?.status).toBe('duplicate');
    expect(await linkOf(w, e12)).toMatchObject({
      unlinked_at: null,
      unlinked_by: null,
      unlink_reason_code: null,
      unlink_reason: null,
    });
    expect(await lk(w, one(made, 'C1'))).toStrictEqual([one(made, 'C2').account.id]);
    const errors = m.logs.lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.event === 'duplicate_admin_error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.errorCode).toBe('42501');
    expect(await unlinkEvents(w)).toHaveLength(0);
    expect((await ub(m, e12, UL1, { cookie: pa1.cookie })).status).toBe(200);
    expect(await unlinkEvents(w)).toHaveLength(1);
  });

  it('TC-R1-50-38 a refused unlink writes no audit row and changes no row', async () => {
    const w = world();
    const { m, pu4, sessions, e } = await linkedWorld(w, ['C1', 'C2', 'C10'], [['C1', 'C2']]);
    const e12 = await e('C1', 'C2');
    const e110 = await e('C1', 'C10');
    const cookie = session(sessions, 'PA1').cookie;

    await expectUnchanged(w, async () => {
      expect((await ub(m, randomUUID(), UL1, { cookie })).status).toBe(404);
      expect((await ub(m, e110, UL1, { cookie })).status).toBe(409);
      expect((await ub(m, e12, { reasonCode: 'x', reason: U1 }, { cookie })).status).toBe(422);
      expect((await ub(m, e12, { reasonCode: 'other', reason: '' }, { cookie })).status).toBe(422);
      expect((await ub(m, e12, UL1, { cookie: pu4.cookie })).status).toBe(403);
      expect((await ub(m, e12, UL1)).status).toBe(401);
      expect((await ub(m, e12, { ...UL1, status: 'open' }, { cookie })).status).toBe(400);
    });
    expect(await unlinkEvents(w)).toHaveLength(0);
  });
});
