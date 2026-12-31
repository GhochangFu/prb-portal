// R1-68: what the candidate sees. The summary copy of R1-04 brings the state held (and, after the
// decision, submitted or cancelled) to the candidate summary, and "My applications" of R1-23 gives
// no action for a held application ("In process") and no data of the linked account.
import { runSummaryCopy } from '@prb/summary';
import { describe, expect, it } from 'vitest';
import { apps } from './applications-world.js';
import { RD, Z0, hd, useHoldWorld, type HoldWorld, type Row } from './hold-world.js';

const world = useHoldWorld();
const SILENT = { info: () => undefined, error: () => undefined };

async function copy(w: HoldWorld): Promise<void> {
  await runSummaryCopy({ centralDatabaseUrl: w.pg.appUrl, logger: SILENT });
}

async function summaryOf(w: HoldWorld, applicationNo: string): Promise<Row | undefined> {
  return w.central(async (c) => {
    const result = await c.query<Row>(
      'select application_state, payment_state from public.candidate_summary where drive_code = $1 and application_no = $2',
      [Z0, applicationNo],
    );
    return result.rows[0];
  });
}

describe('what the candidate sees of a hold', () => {
  it('TC-R1-68-72 the summary row follows the hold and the release', async () => {
    const w = world();
    const { h2 } = await w.given();
    await copy(w);
    expect(await summaryOf(w, 'TN240000002')).toStrictEqual({
      application_state: 'held',
      payment_state: 'not_required',
    });
    expect((await summaryOf(w, 'TN240000001'))?.application_state).toBe('submitted');

    const { m, cookie } = await w.staff('PA1');
    const res = await hd(m, Z0, h2, { decision: 'release', reason: RD }, { cookie });
    expect(res.status, res.text).toBe(200);
    await copy(w);
    expect((await summaryOf(w, 'TN240000002'))?.application_state).toBe('submitted');
    expect((await summaryOf(w, 'TN240000001'))?.application_state).toBe('submitted');
  });

  it('TC-R1-68-73 My applications gives no action for a held application and no data of the other account', async () => {
    const w = world();
    const { a1, a2, h2 } = await w.given();
    await copy(w);
    const c = await w.capp();
    const cookie = await w.login(c, a2.mobile, a2.password);
    const res = await apps(c, cookie);
    expect(res.status, res.text).toBe(200);
    const entry = (
      res.body as {
        applications: { driveCode: string; applicationNo: string | null; nextAction: unknown }[];
      }
    ).applications.find((one) => one.driveCode === Z0);
    expect(entry?.applicationNo).toBe('TN240000002');
    expect(entry?.nextAction).toStrictEqual({ kind: 'none' });
    for (const word of ['TN240000001', await w.reg(a1), 'ANANYA MONDAL', a1.id, h2]) {
      expect(res.text).not.toContain(word);
    }
  });
});
