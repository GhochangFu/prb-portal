// R1-68 trigger 1: what the candidate and the log learn of a hold, 2 linked accounts that submit at
// the same time (A6), and an error of the read of the links (no write, no detail).
import { withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { baseFieldNames } from './profile-world.js';
import { records } from './account-world.js';
import { draftRow, driveEvents, readDraft } from './submit-world.js';
import { Z0, useHoldWorld, type HoldWorld, type Row } from './hold-world.js';

const world = useHoldWorld();
const CENTRAL = 'prb_central';
// TC-R1-68-31 (API): 5 rounds; the 20 rounds are in TC-R1-68-31 (rule) of packages/holds (E5).
const ROUNDS = 5;

function ok(res: request.Response): void {
  expect(res.status, res.text).toBe(200);
}

async function registrationNo(w: HoldWorld, accountId: string): Promise<string> {
  return w.central(async (c) => {
    const result = await c.query<{ no: string }>(
      'select registration_no as no from public.candidate_account where id = $1',
      [accountId],
    );
    return result.rows[0]?.no ?? '';
  });
}

describe('the hold at the submit: what is shown, concurrency and errors', () => {
  it('TC-R1-68-30 the candidate and the log do not learn of the other account', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    ok(await w.s(a1));
    w.t(60);
    const c = await w.capp();
    const from = c.logs.lines.length;
    const res = await w.s(a2);
    ok(res);
    expect((await w.app(a2))?.state).toBe('held');
    const cookie = await w.login(c, a2.mobile, a2.password);
    const view = await readDraft(c, cookie, Z0);
    ok(view);
    const reg1 = await registrationNo(w, a1.id);
    for (const text of [res.text, view.text]) {
      expect(text).not.toContain(a1.id);
      expect(text).not.toContain('TN240000001');
      expect(text).not.toContain(reg1);
      expect(text).not.toContain('ANANYA MONDAL');
    }
    const lines = records(c).slice(from);
    const held = lines.filter((line) => line.event === 'application_held');
    expect(held).toHaveLength(1);
    const line = held[0] as Row;
    expect(line).toMatchObject({
      driveCode: 't_nofee_2024',
      trigger: 'submit',
      requestId: res.headers['x-request-id'],
    });
    expect(line.holdId).toBe((await w.holdOf(a2))?.id);
    expect(Object.keys(line).sort()).toEqual(
      [...baseFieldNames(c), 'driveCode', 'holdId', 'trigger', 'requestId'].sort(),
    );
    const text = JSON.stringify(lines);
    for (const value of [
      a1.id,
      'TN240000001',
      'TN240000002',
      'ANANYA MONDAL',
      'ANANYA MANDAL',
      a1.mobile,
      a2.mobile,
    ]) {
      expect(text).not.toContain(value);
    }
  });

  it('TC-R1-68-31 2 linked accounts that submit at the same time give 1 valid and 1 held application', async () => {
    const w = world();
    const c = await w.capp();
    for (let round = 0; round < ROUNDS; round += 1) {
      const [x, y] = await w.pair();
      await w.link(x, y);
      const events = (await driveEvents(w, Z0, 'application.held')).length;
      const answers = await Promise.all([w.s(x), w.s(y)]);
      for (const res of answers) {
        ok(res);
        expect(res.text).not.toMatch(/\b(40P01|40001)\b/);
      }
      const rows = [await w.app(x), await w.app(y)] as Row[];
      const valid = rows.filter((row) => row.state === 'submitted');
      const held = rows.filter((row) => row.state === 'held');
      expect(valid, `round ${String(round)}`).toHaveLength(1);
      expect(held, `round ${String(round)}`).toHaveLength(1);
      const v = valid[0] as Row;
      const h = held[0] as Row;
      const holds = (await w.holds()).filter((row) => row.application_id === String(h.id));
      expect(holds).toHaveLength(1);
      expect(holds[0]?.valid_application_id).toBe(String(v.id));
      const vt = (v.submitted_at as Date).getTime();
      const ht = (h.submitted_at as Date).getTime();
      expect(ht).toBeGreaterThanOrEqual(vt);
      if (ht === vt) expect(BigInt(String(v.id))).toBeLessThan(BigInt(String(h.id)));
      expect((await driveEvents(w, Z0, 'application.held')).length).toBe(events + 1);
    }
    expect(JSON.stringify(records(c))).not.toMatch(/\b(40P01|40001)\b/);
  });

  it('TC-R1-68-32 an error of the link read gives 500 with no detail and writes nothing', async () => {
    const w = world();
    const a1 = await w.account('A1');
    const a2 = await w.account('A2');
    await w.link(a1, a2);
    ok(await w.s(a1));
    w.t(60);
    const before = await w.counts(Z0);
    const c = await w.capp();
    const from = c.logs.lines.length;
    await withAdmin(w.pg, CENTRAL, (admin) =>
      admin.query('revoke select on public.candidate_link from prb_app'),
    );
    try {
      const res = await w.s(a2);
      expect(res.status, res.text).toBe(500);
      expect(res.body).toStrictEqual({
        error: 'internal_error',
        requestId: res.headers['x-request-id'],
      });
      expect(await w.app(a2)).toBeUndefined();
      expect((await draftRow(w, Z0, a2.id))?.submitted_at).toBeNull();
      expect(await w.holds()).toEqual([]);
      expect(await w.counts(Z0)).toEqual(before);
      const failed = records(c)
        .slice(from)
        .filter((line) => line.event === 'application_draft_failed');
      expect(failed).toHaveLength(1);
      const text = JSON.stringify(failed);
      for (const value of ['ANANYA', 'Kolkata', a2.mobile]) expect(text).not.toContain(value);
    } finally {
      await withAdmin(w.pg, CENTRAL, (admin) =>
        admin.query('grant select on public.candidate_link to prb_app'),
      );
    }
    ok(await w.s(a2));
    expect((await w.app(a2))?.state).toBe('held');
  });
});
