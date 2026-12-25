// 2 zero-fee submits of 1 candidate at the same time (R1-69): 2 apps of the world (2 connection
// pools) send the requests; each run makes a new account. The row, the outbox row and the audit
// event are made 1 time, with the payment state 'not_required'.
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import { logTexts } from './files-world.js';
import {
  B0,
  T1,
  applicationOf,
  driveEvents,
  driveRows,
  setClock,
  submit,
  useSubmitWorld,
} from './submit-world.js';
import { Z0, draftOn, feeDrive } from './zero-fee-world.js';

const world = useSubmitWorld();

const RUNS = 20;

describe('2 zero-fee submits at the same time', () => {
  it('TC-R1-69-19 2 zero-fee submits at the same time', { timeout: 300_000 }, async () => {
    const w = world();
    setClock(w, T1);
    await feeDrive(w, Z0);
    const [a, b] = [await w.c(), await w.c()];
    for (let run = 0; run < RUNS; run += 1) {
      const p1 = await draftOn(w, a, Z0);
      const answers = await Promise.all([
        submit(a, p1.cookie, Z0, B0(p1.version)),
        submit(b, p1.cookie, Z0, B0(p1.version)),
      ]);
      for (const res of answers) expect(res.status, res.text).toBe(200);
      const [first, second] = answers.map((res) => res.body as Row);
      expect(first?.applicationNo).toMatch(/^TN24\d{6}$/);
      expect(second?.applicationNo).toBe(first?.applicationNo);
      expect(second?.submittedAt).toBe(first?.submittedAt);
      expect(first?.paymentState).toBe('not_required');
      expect(second?.paymentState).toBe('not_required');
      expect(await applicationOf(w, Z0, p1.id)).toMatchObject({ payment_state: 'not_required' });
      const rows = (await driveRows(w, Z0, 'application')).filter(
        (row) => row.candidate_id === p1.id,
      );
      expect(rows).toHaveLength(1);
      // R1-23 (drive 0014): the draft row of the draft key (negative id) is not counted here.
      const outbox = (await driveRows(w, Z0, 'summary_outbox')).filter(
        (row) => (row.payload as Row).candidate_id === p1.id && Number(row.application_id) > 0,
      );
      expect(outbox).toHaveLength(1);
      const events = (await driveEvents(w, Z0, 'application.submitted')).filter(
        (event) => event.actor_id === p1.id,
      );
      expect(events).toHaveLength(1);
    }
    for (const line of logTexts().lines) {
      // 23514 only as a whole word: a time stamp in ms or a trace ID (hex) can hold the same digits.
      expect(line).not.toMatch(/\b23514\b/);
      expect(line).not.toContain('40P01');
    }
  });
});
